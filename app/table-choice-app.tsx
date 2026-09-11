"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { BookOpen, CalendarDays, Check, ChefHat, ChevronLeft, ChevronRight, CircleSlash2, ClipboardCheck, Copy, Download, ExternalLink, FileText, Link2, LoaderCircle, Mail, MapPin, Plus, Printer, Search, Share2, Upload, UserRound, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import type { EventMenu, MealType, MenuCourseKey, MenuEvent, MenuKind } from "@/lib/events";
import { createPasswordSalt, derivePasswordProof, PASSWORD_PROOF_ITERATIONS, PASSWORD_PROOF_VERSION } from "@/lib/password-proof";

type GuestOrder = { id: string; guestName: string; guestEmail: string | null; starter: string; main: string; dessert: string; hotDrink: string; dietaryNotes: string; updatedAt: number };
type VenueResult = { placeId: string; provider: "google" | "openstreetmap"; name: string; address: string; website: string | null; menuUrl: string | null; mapsUrl: string | null; type: string };
type OrganizerUser = { displayName: string; email: string } | null;
type Message = { type: "success" | "error"; text: string } | null;

const ALL_COURSES: MenuCourseKey[] = ["starter", "main", "dessert", "hotDrink"];
const COURSE_DETAILS: Record<MenuCourseKey, { label: string; shortLabel: string; prompt: string; placeholder: string; orderField: keyof Pick<GuestOrder, "starter" | "main" | "dessert" | "hotDrink"> }> = {
  starter: { label: "Starter", shortLabel: "Starter", prompt: "Choose your starter", placeholder: "Type the exact starter name from the menu", orderField: "starter" },
  main: { label: "Main course", shortLabel: "Main", prompt: "Choose your main course", placeholder: "Type the exact main course name from the menu", orderField: "main" },
  dessert: { label: "Dessert", shortLabel: "Dessert", prompt: "Choose your dessert", placeholder: "Type the exact dessert name from the menu", orderField: "dessert" },
  hotDrink: { label: "Drink", shortLabel: "Drink", prompt: "Choose your drink", placeholder: "Type the exact drink name from the menu", orderField: "hotDrink" },
};
const MEAL_TYPE_LABELS: Record<MealType, string> = { breakfast: "Breakfast", brunch: "Brunch", lunch: "Lunch", dinner: "Dinner", supper: "Supper", afternoonTea: "Afternoon tea", highTea: "High tea", drinksOnly: "Drinks only", other: "Other meal" };
const MENU_KIND_LABELS: Record<MenuKind, string> = { food: "Food menu", breakfast: "Breakfast menu", brunch: "Brunch menu", lunch: "Lunch menu", dinner: "Dinner menu", dessert: "Dessert menu", drinks: "Drinks menu", other: "Other menu" };
const defaultCreate: { venueName: string; venueAddress: string; osmPlaceId: string; partyName: string; eventDate: string; responseDeadline: string; menuUrl: string; menus: EventMenu[]; mealType: "" | MealType; accessCode: string; brandColor: string; logoUrl: string; enabledCourses: MenuCourseKey[] } = { venueName: "", venueAddress: "", osmPlaceId: "", partyName: "", eventDate: "", responseDeadline: "", menuUrl: "", menus: [], mealType: "", accessCode: "", brandColor: "#173f32", logoUrl: "", enabledCourses: [...ALL_COURSES] };

function inferredMenuKind(label: string): MenuKind {
  const text = label.toLowerCase();
  if (/drink|beverage|wine|cocktail|bar/.test(text)) return "drinks";
  if (/dessert|sweet/.test(text)) return "dessert";
  if (/breakfast/.test(text)) return "breakfast";
  if (/brunch/.test(text)) return "brunch";
  if (/lunch/.test(text)) return "lunch";
  if (/dinner/.test(text)) return "dinner";
  return "food";
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date(`${value}T12:00:00`));
}

function isClosed(event: MenuEvent) {
  return Boolean(event.responseDeadline && Date.now() > Date.parse(`${event.responseDeadline}T23:59:59Z`));
}

function shareUrl(event: MenuEvent) {
  return typeof window === "undefined" ? "" : `${window.location.origin}/?event=${encodeURIComponent(event.id)}`;
}

function eventCourses(event: MenuEvent) {
  return event.enabledCourses?.length ? event.enabledCourses : ALL_COURSES;
}

async function readJson(response: Response | Promise<Response>) {
  const resolved = await response;
  const data = (await resolved.json()) as Record<string, unknown>;
  if (!resolved.ok) throw new Error(typeof data.error === "string" ? data.error : "Something went wrong.");
  return data;
}

function StatusMessage({ message }: { message: Message }) {
  if (!message) return null;
  return <div className={`status-message ${message.type}`} role="status">{message.type === "success" ? <Check size={18} /> : <span aria-hidden>!</span>}<p>{message.text}</p></div>;
}

function AccountAccess({ onBack }: { onBack: () => void }) {
  const [formMode, setFormMode] = useState<"login" | "signup">("login");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<Message>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault(); setLoading(true); setMessage(null);
    try {
      const normalizedEmail = email.trim().toLowerCase();
      let passwordSalt = createPasswordSalt();
      let passwordIterations = PASSWORD_PROOF_ITERATIONS;
      let passwordVersion = PASSWORD_PROOF_VERSION;

      if (formMode === "login") {
        const data = await readJson(fetch(`/api/auth?email=${encodeURIComponent(normalizedEmail)}`));
        const challenge = data.challenge as { salt?: unknown; iterations?: unknown; version?: unknown } | undefined;
        if (!challenge || typeof challenge.salt !== "string" || typeof challenge.iterations !== "number" || typeof challenge.version !== "string") {
          throw new Error("Sign-in setup is temporarily unavailable. Please try again.");
        }
        passwordSalt = challenge.salt;
        passwordIterations = challenge.iterations;
        passwordVersion = challenge.version;
      }

      const passwordProof = await derivePasswordProof(password, passwordSalt, passwordIterations);
      await readJson(fetch("/api/auth", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: formMode,
          displayName,
          email: normalizedEmail,
          passwordProof,
          passwordSalt: formMode === "signup" ? passwordSalt : undefined,
          passwordVersion,
        }),
      }));
      setPassword("");
      window.location.assign("/?view=organizer&create=1");
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Account access failed." });
      setLoading(false);
    }
  }

  return <section className="panel organizer-panel account-gate"><div className="icon-tile"><UserRound size={22} /></div><p className="eyebrow">Organiser account</p><h2>{formMode === "login" ? "Sign in to create events" : "Create your organiser account"}</h2><p className="supporting">Your events are kept together in your private organiser area. Guests do not need an account.</p><div className="auth-toggle" role="group" aria-label="Account option"><button type="button" className={formMode === "login" ? "active" : ""} onClick={() => { setFormMode("login"); setMessage(null); }}>Sign in</button><button type="button" className={formMode === "signup" ? "active" : ""} onClick={() => { setFormMode("signup"); setMessage(null); }}>Create account</button></div><form className="auth-form" onSubmit={submit}>{formMode === "signup" && <div className="field-stack"><Label htmlFor="account-name">Your name</Label><Input id="account-name" value={displayName} onChange={(event) => setDisplayName(event.target.value)} autoComplete="name" required /></div>}<div className="field-stack"><Label htmlFor="account-email">Email</Label><Input id="account-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required /></div><div className="field-stack"><Label htmlFor="account-password">Password</Label><Input id="account-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={formMode === "login" ? "current-password" : "new-password"} minLength={10} required /><p className="field-help">At least 10 characters.</p></div><StatusMessage message={message} /><Button className="primary-button" type="submit" disabled={loading || !email.trim() || password.length < 10 || (formMode === "signup" && displayName.trim().length < 2)}>{loading ? <LoaderCircle className="spin" /> : <UserRound />}{formMode === "login" ? "Sign in" : "Create account"}</Button></form><Button variant="outline" onClick={onBack}>Use an organiser code instead</Button></section>;
}

function menuPreviewUrl(menuUrl: string) {
  try {
    const parsed = new URL(menuUrl, window.location.origin);
    if (parsed.origin === window.location.origin && parsed.pathname === "/api/menu-document") return parsed.toString();
    if (/\.(?:pdf|png|jpe?g|webp)(?:$|\?)/i.test(parsed.toString())) return `/api/menu-document?url=${encodeURIComponent(parsed.toString())}`;
    return parsed.toString();
  } catch {
    return menuUrl;
  }
}

function preferredMenuIndex(menus: EventMenu[], course: MenuCourseKey | null, mealType: MealType) {
  const preferredKinds: MenuKind[] = course === "hotDrink"
    ? ["drinks", "food"]
    : course === "dessert"
      ? ["dessert", "drinks", mealType === "dinner" ? "dinner" : "food", "food"]
      : [mealType === "breakfast" ? "breakfast" : mealType === "brunch" ? "brunch" : mealType === "lunch" ? "lunch" : mealType === "dinner" || mealType === "supper" ? "dinner" : "food", "food"];
  for (const kind of preferredKinds) {
    const index = menus.findIndex((menu) => menu.kind === kind);
    if (index >= 0) return index;
  }
  return 0;
}

function MenuViewer({ event, currentCourse }: { event: MenuEvent; currentCourse: MenuCourseKey | null }) {
  const menus = event.menus?.length ? event.menus : event.menuUrl ? [{ label: "Restaurant menu", kind: "food" as const, url: event.menuUrl }] : [];
  const [selectedMenuIndex, setSelectedMenuIndex] = useState(() => preferredMenuIndex(menus, currentCourse, event.mealType));
  const menuSignature = menus.map((menu) => `${menu.kind}:${menu.url}`).join("|");

  useEffect(() => {
    if (currentCourse) setSelectedMenuIndex(preferredMenuIndex(menus, currentCourse, event.mealType));
  }, [currentCourse, event.id, event.mealType, menuSignature]);

  if (!menus.length) return <aside className="menu-viewer-card menu-viewer-empty"><BookOpen size={30} /><h3>Menu not attached</h3><p>Ask your organiser for the restaurant menu before choosing.</p></aside>;
  const selectedMenu = menus[Math.min(selectedMenuIndex, menus.length - 1)] ?? menus[0];
  const previewUrl = menuPreviewUrl(selectedMenu.url);
  return <aside className="menu-viewer-card">
    <div className="reservation-context"><CalendarDays size={17} /><span>Keep in mind: this is a <strong>{MEAL_TYPE_LABELS[event.mealType].toLowerCase()} reservation</strong>.</span></div>
    <div className="menu-viewer-heading"><div><p className="eyebrow">Original restaurant menus</p><h3>Look at the menu while you choose</h3></div><a href={selectedMenu.url} target="_blank" rel="noreferrer">Open full screen <ExternalLink size={15} /></a></div>
    {menus.length > 1 && <div className="menu-picker"><Label htmlFor="guest-menu-picker">Menu shown</Label><select id="guest-menu-picker" value={selectedMenuIndex} onChange={(eventChange) => setSelectedMenuIndex(Number(eventChange.target.value))}>{menus.map((menu, index) => <option value={index} key={`${menu.url}-${index}`}>{menu.label}</option>)}</select><small>TableChoice switches menus for each step, but you can choose any menu.</small></div>}
    <iframe src={previewUrl} title={`${event.venueName} — ${selectedMenu.label}`} loading="eager" />
    <p className="menu-viewer-help">If the restaurant blocks the preview, use <strong>Open full screen</strong>. You can change the menu above at any time.</p>
  </aside>;
}

function EventBrand({ event }: { event: MenuEvent }) {
  // External venue logos are displayed directly so organisers can use their existing image URL.
  // eslint-disable-next-line @next/next/no-img-element
  return <div className="event-brand" style={{ "--event-brand": event.brandColor } as CSSProperties}>{event.logoUrl ? <img src={event.logoUrl} alt={`${event.venueName} logo`} /> : <div className="event-brand-mark"><ChefHat size={20} /></div>}<div><strong>{event.venueName}</strong><span>{event.partyName}</span></div></div>;
}

function GuestFlow() {
  const [partyName, setPartyName] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [event, setEvent] = useState<MenuEvent | null>(null);
  const [guestName, setGuestName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [starter, setStarter] = useState("");
  const [main, setMain] = useState("");
  const [dessert, setDessert] = useState("");
  const [hotDrink, setHotDrink] = useState("");
  const [dietaryNotes, setDietaryNotes] = useState("");
  const [stepIndex, setStepIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<Message>(null);

  useEffect(() => {
    const eventId = new URLSearchParams(window.location.search).get("event");
    if (!eventId) return;
    let cancelled = false;
    async function loadLinkedEvent() {
      await Promise.resolve();
      if (cancelled) return;
      setLoading(true);
      try {
        const data = await readJson(fetch(`/api/events?id=${encodeURIComponent(eventId!)}`));
        if (cancelled) return;
        const linked = data.event as MenuEvent;
        setEvent(linked); setPartyName(linked.partyName); setEventDate(linked.eventDate); setStepIndex(0);
      } catch (error) {
        if (!cancelled) setMessage({ type: "error", text: error instanceof Error ? error.message : "That event link is unavailable." });
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void loadLinkedEvent();
    return () => { cancelled = true; };
  }, []);

  async function findParty() {
    setLoading(true); setMessage(null);
    try {
      const data = await readJson(fetch(`/api/events?party=${encodeURIComponent(partyName)}&date=${encodeURIComponent(eventDate)}`));
      setEvent(data.event as MenuEvent); setStarter(""); setMain(""); setDessert(""); setHotDrink(""); setStepIndex(0);
    } catch (error) {
      setEvent(null); setMessage({ type: "error", text: error instanceof Error ? error.message : "Party not found." });
    } finally { setLoading(false); }
  }

  async function submitChoice(eventSubmit: React.FormEvent) {
    eventSubmit.preventDefault();
    if (!event) return;
    setLoading(true); setMessage(null);
    try {
      await readJson(fetch("/api/orders", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ eventId: event.id, guestName, guestEmail, starter, main, dessert, hotDrink, dietaryNotes }) }));
      setMessage({ type: "success", text: "Your choices are saved. Submit again with the same name if you need to change them." });
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Could not save choices." });
    } finally { setLoading(false); }
  }

  if (!event) {
    return <section className="panel join-panel"><div className="panel-heading"><div className="icon-tile"><Users size={22} /></div><div><p className="eyebrow">Guest meal choice</p><h2>Find your party</h2></div></div><p className="supporting">Open the private event link from your organiser, or enter the exact party name and meal date.</p><div className="join-grid"><div className="field-stack"><Label htmlFor="party-name">Party name</Label><Input id="party-name" value={partyName} onChange={(e) => setPartyName(e.target.value)} placeholder="e.g. Smith Party" autoComplete="off" /></div><div className="field-stack"><Label htmlFor="event-date">Meal date</Label><Input id="event-date" type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} /></div></div><StatusMessage message={message} /><Button className="primary-button" onClick={findParty} disabled={loading || !partyName.trim() || !eventDate}>{loading ? <LoaderCircle className="spin" /> : <ChefHat />}Find my menu</Button><p className="privacy-note">Don’t have the details? Ask the person organising your meal.</p></section>;
  }

  const closed = isClosed(event);
  const activeCourses = event.enabledCourses.length ? event.enabledCourses : ALL_COURSES;
  const totalSteps = activeCourses.length + 1;
  const currentCourse = stepIndex < activeCourses.length ? activeCourses[stepIndex] : null;
  const progress = ((stepIndex + 1) / totalSteps) * 100;

  function courseValue(course: MenuCourseKey) {
    if (course === "starter") return starter;
    if (course === "main") return main;
    if (course === "dessert") return dessert;
    return hotDrink;
  }

  function setCourseValue(course: MenuCourseKey, value: string) {
    if (course === "starter") setStarter(value);
    else if (course === "main") setMain(value);
    else if (course === "dessert") setDessert(value);
    else setHotDrink(value);
  }

  const allChoicesComplete = activeCourses.every((course) => courseValue(course).trim());
  return (
    <section className="panel order-panel event-themed" style={{ "--event-brand": event.brandColor } as CSSProperties}>
      <EventBrand event={event} />
      <div className="event-strip">
        <div>
          <button className="text-button" onClick={() => { setEvent(null); setMessage(null); window.history.replaceState({}, "", window.location.pathname); }}>← Change party</button>
          <p className="event-date"><CalendarDays size={17} /> {formatDate(event.eventDate)}</p>
          {event.venueAddress && <p className="venue-address"><MapPin size={16} /> {event.venueAddress}</p>}
          {event.responseDeadline && <p className={`deadline ${closed ? "closed" : ""}`}><CalendarDays size={16} /> Choices {closed ? "closed" : "due"} {formatDate(event.responseDeadline)}</p>}
        </div>
        {event.menuUrl && <a className="menu-link" href={event.menuUrl} target="_blank" rel="noreferrer">Open original menu <ExternalLink size={15} /></a>}
      </div>
      {closed && <div className="closed-banner">The response deadline has passed. Contact your organiser if you need to make a change.</div>}
      <div className="guest-order-workspace">
        <MenuViewer event={event} currentCourse={currentCourse} />
        <form className="choice-wizard" onSubmit={submitChoice}>
          <div className="guest-identity-grid">
            <div className="field-stack"><Label htmlFor="guest-name">Your full name</Label><Input id="guest-name" value={guestName} onChange={(e) => setGuestName(e.target.value)} placeholder="Enter your name" autoComplete="name" required /></div>
            <div className="field-stack"><Label htmlFor="guest-email">Email <span>— optional</span></Label><Input id="guest-email" type="email" value={guestEmail} onChange={(e) => setGuestEmail(e.target.value)} placeholder="For an organiser reminder only" autoComplete="email" /><p className="field-help">Only the organiser can see it.</p></div>
          </div>
          <div className="wizard-progress" aria-label={`Step ${stepIndex + 1} of ${totalSteps}`}><div><span>Step {stepIndex + 1} of {totalSteps}</span><strong>{Math.round(progress)}%</strong></div><span className="wizard-progress-track"><span style={{ width: `${progress}%` }} /></span></div>
          <nav className="course-step-tabs" aria-label="Meal choice sections">
            {activeCourses.map((course, index) => <button type="button" key={course} className={stepIndex === index ? "active" : courseValue(course) ? "complete" : ""} onClick={() => setStepIndex(index)}><span>{courseValue(course) ? <Check size={13} /> : index + 1}</span>{COURSE_DETAILS[course].shortLabel}</button>)}
            <button type="button" className={stepIndex === activeCourses.length ? "active" : ""} onClick={() => setStepIndex(activeCourses.length)}><span>{activeCourses.length + 1}</span>Review</button>
          </nav>
          {currentCourse ? <div className="course-choice-step" key={currentCourse}>
            <p className="eyebrow">{COURSE_DETAILS[currentCourse].label}</p>
            <h3>{COURSE_DETAILS[currentCourse].prompt}</h3>
            <p>Look at the original menu beside this form. Type the item exactly as it appears, or select <strong>None</strong> if you do not want one.</p>
            <div className="field-stack"><Label htmlFor={`choice-${currentCourse}`}>Your {COURSE_DETAILS[currentCourse].label.toLowerCase()}</Label><Textarea id={`choice-${currentCourse}`} value={courseValue(currentCourse) === "None" ? "" : courseValue(currentCourse)} onChange={(e) => setCourseValue(currentCourse, e.target.value)} placeholder={COURSE_DETAILS[currentCourse].placeholder} rows={3} maxLength={180} /></div>
            <button type="button" className={`none-choice ${courseValue(currentCourse) === "None" ? "selected" : ""}`} aria-pressed={courseValue(currentCourse) === "None"} onClick={() => setCourseValue(currentCourse, "None")}><CircleSlash2 size={19} /><span><strong>None for this section</strong><small>Select this if you do not want a {COURSE_DETAILS[currentCourse].label.toLowerCase()}.</small></span>{courseValue(currentCourse) === "None" && <Check size={18} />}</button>
            <div className="wizard-actions">{stepIndex > 0 ? <Button type="button" variant="outline" onClick={() => setStepIndex((current) => current - 1)}><ChevronLeft />Back</Button> : <span />}<Button type="button" className="primary-button" onClick={() => setStepIndex((current) => Math.min(current + 1, activeCourses.length))} disabled={!courseValue(currentCourse).trim()}>Next <ChevronRight /></Button></div>
          </div> : <div className="course-choice-step review-step">
            <p className="eyebrow">Review</p><h3>Check your meal choices</h3><p>Make sure each item matches the original restaurant menu before saving.</p>
            <div className="choice-review-list">{activeCourses.map((course, index) => <button type="button" key={course} onClick={() => setStepIndex(index)}><span><small>{COURSE_DETAILS[course].label}</small><strong>{courseValue(course) || "Not entered"}</strong></span><span>Edit</span></button>)}</div>
            <div className="field-stack"><Label htmlFor="dietary">Allergies or dietary requirements</Label><Textarea id="dietary" value={dietaryNotes} onChange={(e) => setDietaryNotes(e.target.value)} placeholder="Tell the venue about allergies or dietary needs. Write ‘None’ if there aren't any." rows={3} /><p className="field-help">The venue should confirm serious allergies directly with each guest.</p></div>
            <StatusMessage message={message} />
            <div className="wizard-actions"><Button type="button" variant="outline" onClick={() => setStepIndex(Math.max(0, activeCourses.length - 1))}><ChevronLeft />Back</Button><Button className="primary-button" type="submit" disabled={closed || loading || !guestName.trim() || !allChoicesComplete}>{loading ? <LoaderCircle className="spin" /> : <ClipboardCheck />}Save all choices</Button></div>
          </div>}
        </form>
      </div>
    </section>
  );
}

function OrganizerFlow({ organizerUser, today, startInCreate }: { organizerUser: OrganizerUser; today: string; startInCreate: boolean }) {
  const [mode, setMode] = useState<"responses" | "create">(startInCreate ? "create" : "responses");
  const [partyName, setPartyName] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [accessCode, setAccessCode] = useState("");
  const [event, setEvent] = useState<MenuEvent | null>(null);
  const [orders, setOrders] = useState<GuestOrder[]>([]);
  const [ownedEvents, setOwnedEvents] = useState<MenuEvent[]>([]);
  const [create, setCreate] = useState(defaultCreate);
  const [venueQuery, setVenueQuery] = useState("");
  const [venues, setVenues] = useState<VenueResult[]>([]);
  const [venueSearched, setVenueSearched] = useState(false);
  const [venueProvider, setVenueProvider] = useState<"google" | "openstreetmap" | null>(null);
  const [menuProgress, setMenuProgress] = useState("");
  const [lookupUnlocked, setLookupUnlocked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<Message>(null);

  useEffect(() => {
    if (!organizerUser) return;
    readJson(fetch("/api/events?mine=1")).then((data) => setOwnedEvents(data.events as MenuEvent[])).catch(() => undefined);
  }, [organizerUser]);

  const courseTotals = useMemo(() => {
    const totals = new Map<string, number>();
    const courses = event ? eventCourses(event) : ALL_COURSES;
    for (const order of orders) for (const course of courses) { const value = order[COURSE_DETAILS[course].orderField]; totals.set(value, (totals.get(value) ?? 0) + 1); }
    return [...totals.entries()].sort((a, b) => b[1] - a[1]);
  }, [event, orders]);

  async function loadResponses(selectedEventId = "") {
    setLoading(true); setMessage(null);
    try {
      const query = selectedEventId ? `eventId=${encodeURIComponent(selectedEventId)}` : `party=${encodeURIComponent(partyName)}&date=${encodeURIComponent(eventDate)}&code=${encodeURIComponent(accessCode)}`;
      const data = await readJson(fetch(`/api/orders?${query}`));
      const loadedEvent = data.event as MenuEvent;
      setEvent(loadedEvent); setPartyName(loadedEvent.partyName); setEventDate(loadedEvent.eventDate); setOrders(data.orders as GuestOrder[]);
    } catch (error) {
      setEvent(null); setOrders([]); setMessage({ type: "error", text: error instanceof Error ? error.message : "Could not load responses." });
    } finally { setLoading(false); }
  }

  function csvCell(value: string | number) {
    let text = String(value ?? "");
    if (/^[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  }

  function downloadVenueCsv() {
    if (!event) return;
    const totals: Array<Array<string | number>> = [["COURSE TOTALS"], ["Course", "Choice", "Quantity"]];
    const courses = eventCourses(event);
    for (const course of courses) {
      const details = COURSE_DETAILS[course];
      const counts = new Map<string, number>();
      for (const order of orders) { const value = order[details.orderField]; counts.set(value, (counts.get(value) ?? 0) + 1); }
      for (const [choice, quantity] of counts) totals.push([details.label, choice, quantity]);
    }
    const rows: Array<Array<string | number>> = [["TABLECHOICE VENUE PRE-ORDER"], ["Venue", event.venueName], ["Address", event.venueAddress ?? ""], ["Party", event.partyName], ["Reservation meal", MEAL_TYPE_LABELS[event.mealType]], ["Meal date", formatDate(event.eventDate)], ["Guests", orders.length], [], ...totals, [], ["GUEST ORDERS"], ["Guest", "Email", ...courses.map((course) => COURSE_DETAILS[course].label), "Dietary requirements"], ...orders.map((order) => [order.guestName, order.guestEmail ?? "", ...courses.map((course) => order[COURSE_DETAILS[course].orderField]), order.dietaryNotes || "None"])];
    const blob = new Blob([rows.map((row) => row.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a"); link.href = URL.createObjectURL(blob); link.download = `${event.partyName.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-${event.eventDate}-venue-order.csv`; link.click(); URL.revokeObjectURL(link.href);
  }

  async function copySummary() {
    const courses = event ? eventCourses(event) : ALL_COURSES;
    const text = orders.map((order, index) => `${index + 1}. ${order.guestName}\n${courses.map((course) => `${COURSE_DETAILS[course].label}: ${order[COURSE_DETAILS[course].orderField]}`).join("\n")}\nDietary: ${order.dietaryNotes || "None"}`).join("\n\n");
    await navigator.clipboard.writeText(text); setMessage({ type: "success", text: "The full order list has been copied." });
  }

  async function copyShareLink() {
    if (!event) return;
    await navigator.clipboard.writeText(shareUrl(event));
    setMessage({ type: "success", text: "Guest link copied. Anyone with access to the site can open it directly." });
  }

  function emailReminder() {
    if (!event) return;
    const emails = [...new Set(orders.map((order) => order.guestEmail).filter((email): email is string => Boolean(email)))].slice(0, 40);
    if (!emails.length) { setMessage({ type: "error", text: "No guests have added an email address yet. Copy the guest link instead." }); return; }
    const due = event.responseDeadline ? ` Please reply by ${formatDate(event.responseDeadline)}.` : "";
    const body = `Hello,\n\nPlease check or update your meal choice for ${event.partyName} at ${event.venueName}.${due}\n\n${shareUrl(event)}\n\nThank you.`;
    window.location.href = `mailto:?bcc=${encodeURIComponent(emails.join(","))}&subject=${encodeURIComponent(`Meal choice reminder — ${event.partyName}`)}&body=${encodeURIComponent(body)}`;
  }

  async function importMenu() {
    setLoading(true); setMessage(null); setMenuProgress("Finding the restaurant’s original menu…");
    try {
      const data = await readJson(fetch("/api/menu-import", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: create.menuUrl, venueHint: `${create.venueName} ${create.venueAddress}` }) }));
      const discovered = Array.isArray(data.menus) ? data.menus.filter((menu): menu is EventMenu => Boolean(menu && typeof menu === "object" && typeof (menu as EventMenu).url === "string")) : [];
      const actualMenuUrl = discovered[0]?.url ?? (typeof data.documentUrl === "string" ? data.documentUrl : typeof data.sourceUrl === "string" ? data.sourceUrl : create.menuUrl);
      const discoveredMenus = discovered.length ? discovered : [{ label: "Restaurant menu", kind: inferredMenuKind(actualMenuUrl), url: actualMenuUrl } as EventMenu];
      setCreate((current) => ({ ...current, menuUrl: actualMenuUrl, menus: [...new Map(discoveredMenus.map((menu) => [menu.url, menu])).values()] }));
      setMessage({ type: "success", text: `${discoveredMenus.length} ${discoveredMenus.length === 1 ? "menu was" : "menus were"} found. Guests can switch between every attached menu.` });
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "The menu link could not be found." });
    } finally { setLoading(false); setMenuProgress(""); }
  }

  async function readUploadedMenu(file: File | undefined) {
    if (!file) return;
    setLoading(true); setMessage(null); setMenuProgress("Saving the original menu for your guests…");
    try {
      const data = await readJson(fetch(`/api/menu-document?fileName=${encodeURIComponent(file.name)}`, { method: "POST", headers: { "content-type": file.type }, body: file }));
      if (typeof data.documentUrl !== "string") throw new Error("The uploaded menu link was not returned.");
      const documentUrl = new URL(data.documentUrl, window.location.origin).toString();
      const kind = inferredMenuKind(file.name);
      const attached: EventMenu = { label: file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim() || MENU_KIND_LABELS[kind], kind, url: documentUrl };
      setCreate((current) => ({ ...current, menuUrl: current.menus.length ? current.menuUrl : documentUrl, menus: [...new Map([...current.menus, attached].map((menu) => [menu.url, menu])).values()] }));
      setMessage({ type: "success", text: `${file.name} is attached. You can add more menu files before creating the event.` });
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "The file could not be saved." });
    } finally { setLoading(false); setMenuProgress(""); }
  }

  async function searchVenues() {
    setLoading(true); setMessage(null); setVenueSearched(false);
    try {
      const data = await readJson(fetch(`/api/venues/search?q=${encodeURIComponent(venueQuery)}`));
      const found = data.venues as VenueResult[]; setVenues(found); setVenueSearched(true); setVenueProvider(data.provider === "google" ? "google" : "openstreetmap");
      if (!found.length) setMessage({ type: "error", text: "No matching restaurants were found. Try adding a town or postcode, or enter the venue manually." });
    } catch (error) {
      setVenues([]); setVenueSearched(true); setVenueProvider(null); setMessage({ type: "error", text: error instanceof Error ? error.message : "Restaurant search failed." });
    } finally { setLoading(false); }
  }

  async function selectVenue(venue: VenueResult) {
    setLoading(true); setMessage(null);
    let website = venue.website;
    let detailError = "";
    if (venue.provider === "google") {
      try {
        const details = await readJson(fetch(`/api/venues/details?placeId=${encodeURIComponent(venue.placeId)}`));
        website = typeof details.website === "string" ? details.website : null;
      } catch (error) {
        detailError = error instanceof Error ? error.message : "Its website could not be loaded automatically.";
      }
    }
    setCreate((current) => ({ ...current, venueName: venue.name, venueAddress: venue.address, osmPlaceId: venue.placeId, menuUrl: venue.menuUrl || website || "", menus: [] }));
    setVenues([]); setVenueSearched(false); setVenueProvider(null);
    setMessage(detailError
      ? { type: "error", text: `${venue.name} was selected. ${detailError}` }
      : { type: "success", text: website || venue.menuUrl ? `${venue.name} selected. Its website is ready for menu reading.` : `${venue.name} selected. Paste its official menu link below if needed.` });
    setLoading(false);
  }

  async function createEvent(eventSubmit: React.FormEvent) {
    eventSubmit.preventDefault(); setLoading(true); setMessage(null);
    try {
      const data = await readJson(fetch("/api/events", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(create) }));
      const createdEvent = data.event as MenuEvent;
      setPartyName(createdEvent.partyName); setEventDate(createdEvent.eventDate); setAccessCode(create.accessCode); setCreate(defaultCreate); setMode("responses"); setEvent(createdEvent); setOrders([]); setOwnedEvents((current) => [createdEvent, ...current]);
      setMessage({ type: "success", text: "Event created. Copy the guest link below; keep the organiser code private as a backup." });
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Could not create event." });
    } finally { setLoading(false); }
  }

  async function signOut() {
    setLoading(true);
    try { await readJson(fetch("/api/auth", { method: "DELETE" })); } catch { /* The page reload still clears stale UI state. */ }
    window.location.assign("/?view=organizer");
  }

  if (mode === "create" && !organizerUser) {
    return <AccountAccess onBack={() => setMode("responses")} />;
  }

  if (mode === "create") {
    return (
      <section className="panel organizer-panel">
        <div className="panel-heading between">
          <div className="heading-cluster"><div className="icon-tile"><Plus size={22} /></div><div><p className="eyebrow">Organiser setup</p><h2>Create an event</h2></div></div>
          <Button variant="outline" onClick={() => { setMode("responses"); setMessage(null); }}>View responses</Button>
        </div>
        <div className="account-strip"><UserRound size={17} /><span>Creating as <strong>{organizerUser?.displayName}</strong></span></div>
        <form className="create-form" onSubmit={createEvent} autoComplete="off" data-form-type="other">
          <div className="field-stack full-span venue-search-block">
            <Label htmlFor="venue-search">Find a restaurant</Label>
            <div className="inline-action"><Input id="venue-search" name="restaurantSearch" value={venueQuery} onChange={(e) => setVenueQuery(e.target.value)} placeholder="Restaurant name, town or postcode" autoComplete="off" data-form-type="other" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); searchVenues(); } }} /><Button type="button" variant="outline" onClick={searchVenues} disabled={loading || venueQuery.trim().length < 3}>{loading ? <LoaderCircle className="spin" /> : <Search />} Search</Button></div>
            <p className="field-help">Search runs only when you press Search. Google Places is used when connected, with OpenStreetMap as an automatic fallback.</p>
            {venues.length > 0 && <div className="venue-results" role="list" aria-label="Restaurant search results">{venues.map((venue) => <button type="button" role="listitem" key={venue.placeId} className="venue-result" onClick={() => selectVenue(venue)} disabled={loading}><span className="venue-result-icon"><MapPin size={18} /></span><span><strong>{venue.name}</strong><small>{venue.address}</small></span><span className="choose-label">Choose</span></button>)}</div>}
            {venueSearched && venueProvider && <p className="provider-attribution">{venueProvider === "google" ? <>Powered by <a href="https://maps.google.com/" target="_blank" rel="noreferrer">Google Maps</a>. The restaurant website is retrieved only after you choose a result.</> : <>Results © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>.</>}</p>}
            {venueSearched && venues.length === 0 && <p className="no-results">You can continue by entering the venue manually.</p>}
          </div>
          <div className="field-stack"><Label htmlFor="venue">Venue name</Label><Input id="venue" name="eventVenueName" value={create.venueName} onChange={(e) => setCreate({ ...create, venueName: e.target.value })} placeholder="e.g. Riverside Bistro" autoComplete="organization" required /></div>
          <div className="field-stack"><Label htmlFor="create-party">Party name</Label><Input id="create-party" name="eventPartyName" value={create.partyName} onChange={(e) => setCreate({ ...create, partyName: e.target.value })} placeholder="e.g. Smith Party" autoComplete="off" data-form-type="other" required /></div>
          <div className="field-stack"><Label htmlFor="meal-type">Reservation meal</Label><select id="meal-type" className="native-select" value={create.mealType} onChange={(e) => setCreate({ ...create, mealType: e.target.value as MealType })} required><option value="" disabled>Choose meal type</option>{(Object.keys(MEAL_TYPE_LABELS) as MealType[]).map((type) => <option value={type} key={type}>{MEAL_TYPE_LABELS[type]}</option>)}</select><p className="field-help">Guests will be reminded which meal this booking is for.</p></div>
          <div className="field-stack full-span"><Label htmlFor="venue-address">Venue address</Label><Input id="venue-address" name="eventVenueAddress" value={create.venueAddress} onChange={(e) => setCreate({ ...create, venueAddress: e.target.value, osmPlaceId: "" })} placeholder="Filled after restaurant search, or enter it manually" autoComplete="street-address" data-form-type="other" data-1p-ignore="true" data-lpignore="true" /></div>
          <div className="field-stack"><Label htmlFor="create-date">Meal date</Label><Input id="create-date" type="date" min={today} value={create.eventDate} onChange={(e) => setCreate({ ...create, eventDate: e.target.value })} required /></div>
          <div className="field-stack"><Label htmlFor="create-deadline">Choice deadline</Label><Input id="create-deadline" type="date" min={today} value={create.responseDeadline} max={create.eventDate || undefined} onChange={(e) => setCreate({ ...create, responseDeadline: e.target.value })} /><p className="field-help">After this date, guests are asked to contact you.</p></div>
          <div className="field-stack"><Label htmlFor="create-code">Backup organiser code</Label><Input id="create-code" name="eventBackupAccessCode" type="text" className="code-input" value={create.accessCode} onChange={(e) => setCreate({ ...create, accessCode: e.target.value })} placeholder="At least 6 characters" autoComplete="off" data-form-type="other" data-1p-ignore="true" data-lpignore="true" required /><p className="field-help">Keep this private. It is only a backup for opening responses.</p></div>
          <div className="field-stack"><Label htmlFor="brand-colour">Restaurant colour</Label><div className="colour-field"><Input id="brand-colour" type="color" value={create.brandColor} onChange={(e) => setCreate({ ...create, brandColor: e.target.value })} /><span>{create.brandColor}</span></div></div>
          <div className="field-stack full-span"><Label htmlFor="logo-url">Restaurant logo link <span>— optional</span></Label><Input id="logo-url" type="url" value={create.logoUrl} onChange={(e) => setCreate({ ...create, logoUrl: e.target.value })} placeholder="https://restaurant.co.uk/logo.png" /></div>
          <div className="field-stack full-span"><Label htmlFor="menu-url">Restaurant website or menu link</Label><div className="inline-action"><Input id="menu-url" name="eventMenuUrl" type="url" value={create.menuUrl} onChange={(e) => setCreate({ ...create, menuUrl: e.target.value, menus: [] })} placeholder="https://restaurant.com/menu" autoComplete="url" required /><Button type="button" variant="outline" onClick={importMenu} disabled={loading || !create.menuUrl}><Link2 /> Find all menus</Button></div><p className="field-help">TableChoice checks the restaurant website for food, drinks, dessert, breakfast, lunch and dinner menus.</p></div>
          {create.menus.length > 0 && <div className="attached-menus full-span"><div className="attached-menus-heading"><div><strong>{create.menus.length} {create.menus.length === 1 ? "menu" : "menus"} attached</strong><span>Check each label and type. Guests can still switch menus themselves.</span></div></div>{create.menus.map((menu, index) => <div className="attached-menu-row" key={`${menu.url}-${index}`}><FileText size={18} /><div><Input aria-label={`Menu ${index + 1} label`} value={menu.label} onChange={(e) => setCreate((current) => ({ ...current, menus: current.menus.map((item, itemIndex) => itemIndex === index ? { ...item, label: e.target.value } : item) }))} maxLength={80} /><a href={menu.url} target="_blank" rel="noreferrer">Preview <ExternalLink size={13} /></a></div><select aria-label={`Menu ${index + 1} type`} className="native-select compact" value={menu.kind} onChange={(e) => setCreate((current) => ({ ...current, menus: current.menus.map((item, itemIndex) => itemIndex === index ? { ...item, kind: e.target.value as MenuKind } : item) }))}>{(Object.keys(MENU_KIND_LABELS) as MenuKind[]).map((kind) => <option value={kind} key={kind}>{MENU_KIND_LABELS[kind]}</option>)}</select><button type="button" className="remove-menu" onClick={() => setCreate((current) => { const menus = current.menus.filter((_, itemIndex) => itemIndex !== index); return { ...current, menus, menuUrl: menus[0]?.url ?? "" }; })}>Remove</button></div>)}</div>}
          <div className="menu-upload full-span">
            <div className="upload-copy"><Upload size={20} /><div><strong>Or attach a PDF or image menu</strong><span>Guests will see the exact uploaded file. Maximum size: 6 MB.</span></div></div>
            <Input id="menu-file" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => readUploadedMenu(e.target.files?.[0])} disabled={loading} />
            <Label htmlFor="menu-file" className="upload-button"><FileText size={17} />Choose menu file</Label>
            {menuProgress && <p className="menu-progress"><LoaderCircle className="spin" size={16} />{menuProgress}</p>}
          </div>
          <fieldset className="course-selector full-span"><legend>Choice sections</legend><p>All sections are included by default. Untick anything the restaurant or event does not need.</p><div>{ALL_COURSES.map((course) => { const inputId = `course-${course}`; const checked = create.enabledCourses.includes(course); return <label htmlFor={inputId} key={course} className={checked ? "selected" : ""}><Checkbox id={inputId} type="button" checked={checked} onCheckedChange={(next) => setCreate((current) => ({ ...current, enabledCourses: next === true ? [...current.enabledCourses, course].filter((value, index, values) => values.indexOf(value) === index) : current.enabledCourses.filter((value) => value !== course) }))} /><span><strong>{COURSE_DETAILS[course].label}</strong><small>{checked ? "Guests will be asked for this choice" : "Removed from the guest form"}</small></span></label>; })}</div></fieldset>
          <div className="full-span"><StatusMessage message={message} /></div>
          <Button className="primary-button full-span" type="submit" disabled={loading || !create.mealType || create.menus.length === 0 || create.enabledCourses.length === 0}>{loading ? <LoaderCircle className="spin" /> : <Plus />}Create event and guest link</Button>
        </form>
      </section>
    );
  }

  const emailCount = new Set(orders.map((order) => order.guestEmail).filter(Boolean)).size;
  return (
    <section className="panel organizer-panel">
      <div className="panel-heading between">
        <div className="heading-cluster"><div className="icon-tile"><ClipboardCheck size={22} /></div><div><p className="eyebrow">Organiser area</p><h2>Party responses</h2></div></div>
        <Button variant="outline" onClick={() => { setMode("create"); setMessage(null); }}><Plus /> Create event</Button>
      </div>
      {organizerUser ? <div className="account-strip"><UserRound size={17} /><span>Signed in as <strong>{organizerUser.displayName}</strong></span><button type="button" onClick={signOut}>Sign out</button></div> : <div className="account-strip"><UserRound size={17} /><span>Sign in to keep all your events together.</span><button type="button" onClick={() => setMode("create")}>Sign in</button></div>}
      {ownedEvents.length > 0 && <div className="owned-events"><p className="eyebrow">Your events</p><div>{ownedEvents.slice(0, 6).map((item) => <button key={item.id} onClick={() => loadResponses(item.id)}><strong>{item.partyName}</strong><span>{item.venueName} · {formatDate(item.eventDate)}</span></button>)}</div></div>}
      <div className="lookup-divider"><span>or search for a party</span></div>
      <div className="organizer-lookup" data-form-type="other">
        <div className="field-stack"><Label htmlFor="org-party-reference">Party name</Label><Input id="org-party-reference" name="tableChoicePartyReference" value={partyName} onChange={(e) => setPartyName(e.target.value)} autoComplete="off" readOnly={!lookupUnlocked} onPointerDown={() => setLookupUnlocked(true)} onFocus={() => setLookupUnlocked(true)} data-form-type="other" data-1p-ignore="true" data-lpignore="true" /></div>
        <div className="field-stack"><Label htmlFor="org-date">Meal date</Label><Input id="org-date" type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} /></div>
        <div className="field-stack"><Label htmlFor="org-event-reference">Organiser code</Label><Input id="org-event-reference" name="tableChoicePrivateEventReference" type="text" className="code-input" value={accessCode} onChange={(e) => setAccessCode(e.target.value)} autoComplete="off" readOnly={!lookupUnlocked} onPointerDown={() => setLookupUnlocked(true)} onFocus={() => setLookupUnlocked(true)} data-form-type="other" data-1p-ignore="true" data-lpignore="true" /></div>
        <Button className="primary-button" onClick={() => loadResponses()} disabled={loading}>{loading ? <LoaderCircle className="spin" /> : <Users />}Load responses</Button>
      </div>
      <StatusMessage message={message} />
      {event && <div className="responses-area event-themed" style={{ "--event-brand": event.brandColor } as CSSProperties}>
        <EventBrand event={event} />
        <div className="share-card no-print"><div><Share2 size={19} /><span><strong>Guest link ready</strong><small>Guests open the correct event without searching.</small></span></div><Button variant="outline" onClick={copyShareLink}><Copy />Copy link</Button></div>
        <div className="response-toolbar"><div><p className="eyebrow">{event.venueName} · {formatDate(event.eventDate)}</p><h3>{orders.length} {orders.length === 1 ? "response" : "responses"}</h3>{event.responseDeadline && <p className="deadline-note">Choice deadline: {formatDate(event.responseDeadline)}</p>}</div><div className="toolbar-actions no-print"><Button variant="outline" onClick={copySummary} disabled={!orders.length}><Copy />Copy list</Button><Button variant="outline" onClick={emailReminder} disabled={!orders.length}><Mail />Email reminder ({emailCount})</Button><Button variant="outline" onClick={() => window.print()} disabled={!orders.length}><Printer />Print / PDF</Button><Button onClick={downloadVenueCsv} disabled={!orders.length}><Download />Venue CSV</Button></div></div>
        {orders.length ? <><div className="summary-chips">{courseTotals.slice(0, 10).map(([choice, count]) => <span key={choice}><strong>{count}×</strong> {choice}</span>)}</div><div className="orders-table-wrap"><table className="orders-table"><thead><tr><th>Guest</th><th>Email</th>{eventCourses(event).map((course) => <th key={course}>{COURSE_DETAILS[course].label}</th>)}<th>Dietary requirements</th></tr></thead><tbody>{orders.map((order) => <tr key={order.id}><td><strong>{order.guestName}</strong></td><td>{order.guestEmail ?? "—"}</td>{eventCourses(event).map((course) => <td key={course}>{order[COURSE_DETAILS[course].orderField]}</td>)}<td>{order.dietaryNotes || "None"}</td></tr>)}</tbody></table></div></> : <div className="empty-state"><Users size={28} /><h3>No responses yet</h3><p>Copy the guest link above. Choices will appear here as people submit them.</p></div>}
      </div>}
    </section>
  );
}

export function TableChoiceApp({ organizerUser, defaultTab, today, startInCreate }: { organizerUser: OrganizerUser; defaultTab: "guest" | "organizer"; today: string; startInCreate: boolean }) {
  return <main className="app-shell"><header className="topbar"><div className="brand-mark"><ChefHat size={21} /></div><span>TableChoice</span><p>Group meal pre-orders, sorted.</p></header><div className="page-grid"><aside className="story-panel"><div className="story-image" role="img" aria-label="An inviting historic pub dining room" /><div className="story-overlay" /><div className="story-copy"><p className="eyebrow light">One link. Every choice.</p><h1>No more chasing everyone’s dinner order.</h1><p>Guests choose for themselves. Organisers get one clean list ready to send to the venue.</p><div className="story-points"><span><Check /> Direct guest links and deadlines</span><span><Check /> Every restaurant menu stays visible while choosing</span><span><Check /> Venue-ready CSV and PDF exports</span></div></div></aside><div className="workspace"><Tabs defaultValue={defaultTab} className="app-tabs"><TabsList className="tab-list"><TabsTrigger value="guest">Choose my meal</TabsTrigger><TabsTrigger value="organizer">I’m the organiser</TabsTrigger></TabsList><TabsContent value="guest"><GuestFlow /></TabsContent><TabsContent value="organizer"><OrganizerFlow organizerUser={organizerUser} today={today} startInCreate={startInCreate} /></TabsContent></Tabs><footer><span>Version 6.1 · Built for group bookings</span><span>Restaurant search uses Google Places when connected, with <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> fallback · Confirm menu details with the venue</span></footer></div></div></main>;
}
