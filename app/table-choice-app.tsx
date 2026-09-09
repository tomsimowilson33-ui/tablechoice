"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { CalendarDays, Check, ChefHat, ClipboardCheck, Copy, Download, ExternalLink, FileText, Link2, LoaderCircle, Mail, MapPin, Plus, Printer, Search, Share2, Sparkles, Upload, UserRound, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import type { MenuEvent } from "@/lib/events";
import { menuItemToEditorLine, menuItemValue, menuOptionCount, parseMenuEditor, type MenuItem, type MenuOptions } from "@/lib/menu";
import { parseMenuText, readMenuFile } from "@/lib/menu-reader-client";
import { createPasswordSalt, derivePasswordProof, PASSWORD_PROOF_ITERATIONS, PASSWORD_PROOF_VERSION } from "@/lib/password-proof";

type GuestOrder = { id: string; guestName: string; guestEmail: string | null; starter: string; main: string; dessert: string; hotDrink: string; dietaryNotes: string; updatedAt: number };
type VenueResult = { placeId: string; provider: "google" | "openstreetmap"; name: string; address: string; website: string | null; menuUrl: string | null; mapsUrl: string | null; type: string };
type OrganizerUser = { displayName: string; email: string } | null;
type Message = { type: "success" | "error"; text: string } | null;

const defaultCreate = { venueName: "", venueAddress: "", osmPlaceId: "", partyName: "", eventDate: "", responseDeadline: "", menuUrl: "", accessCode: "", brandColor: "#173f32", logoUrl: "", starters: "No starter", mains: "", desserts: "No dessert", hotDrinks: "None\nTea\nCoffee" };

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date(`${value}T12:00:00`));
}

function isClosed(event: MenuEvent) {
  return Boolean(event.responseDeadline && Date.now() > Date.parse(`${event.responseDeadline}T23:59:59Z`));
}

function shareUrl(event: MenuEvent) {
  return typeof window === "undefined" ? "" : `${window.location.origin}/?event=${encodeURIComponent(event.id)}`;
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

function MenuCourse({ label, options, value, onChange }: { label: string; options: MenuItem[]; value: string; onChange: (value: string) => void }) {
  return <fieldset className="menu-course full-span"><legend>{label}</legend><div className="menu-card-grid" role="radiogroup" aria-label={label}>{options.map((item) => { const itemValue = menuItemValue(item); const selected = itemValue === value; return <button type="button" role="radio" aria-checked={selected} key={itemValue} className={`menu-card ${selected ? "selected" : ""}`} onClick={() => onChange(itemValue)}><span className="menu-card-copy"><strong>{item.name}</strong>{item.description && <span>{item.description}</span>}{item.dietary?.length ? <small>{item.dietary.map((label) => <em key={label}>{label}</em>)}</small> : null}</span>{item.price && <span className="menu-price">{item.price}</span>}<span className="menu-check" aria-hidden>{selected ? <Check size={15} /> : null}</span></button>; })}</div></fieldset>;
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
        setEvent(linked); setPartyName(linked.partyName); setEventDate(linked.eventDate);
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
      setEvent(data.event as MenuEvent); setStarter(""); setMain(""); setDessert(""); setHotDrink("");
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
        {event.menuUrl && <a className="menu-link" href={event.menuUrl} target="_blank" rel="noreferrer">View original venue menu <ExternalLink size={15} /></a>}
      </div>
      {closed && <div className="closed-banner">The response deadline has passed. Contact your organiser if you need to make a change.</div>}
      <form className="choice-form" onSubmit={submitChoice}>
        <div className="field-stack"><Label htmlFor="guest-name">Your full name</Label><Input id="guest-name" value={guestName} onChange={(e) => setGuestName(e.target.value)} placeholder="Enter your name" autoComplete="name" required /></div>
        <div className="field-stack"><Label htmlFor="guest-email">Email <span>— optional</span></Label><Input id="guest-email" type="email" value={guestEmail} onChange={(e) => setGuestEmail(e.target.value)} placeholder="For an organiser reminder only" autoComplete="email" /><p className="field-help">Only the organiser can see it.</p></div>
        <div className="full-span menu-introduction"><p className="eyebrow">Restaurant menu</p><h3>Choose one item from each section</h3><p>Descriptions, prices and dietary labels are shown exactly as imported. Confirm allergies directly with the venue.</p></div>
        <MenuCourse label="Starters" options={event.starters} value={starter} onChange={setStarter} />
        <MenuCourse label="Mains" options={event.mains} value={main} onChange={setMain} />
        <MenuCourse label="Desserts" options={event.desserts} value={dessert} onChange={setDessert} />
        <MenuCourse label="Tea or coffee" options={event.hotDrinks} value={hotDrink} onChange={setHotDrink} />
        <div className="field-stack full-span"><Label htmlFor="dietary">Allergies or dietary requirements</Label><Textarea id="dietary" value={dietaryNotes} onChange={(e) => setDietaryNotes(e.target.value)} placeholder="Tell the venue about allergies or dietary needs. Write ‘None’ if there aren't any." rows={3} /><p className="field-help">The venue should confirm serious allergies directly with each guest.</p></div>
        <div className="full-span"><StatusMessage message={message} /></div>
        <Button className="primary-button full-span" type="submit" disabled={closed || loading || !guestName.trim() || !starter || !main || !dessert || !hotDrink}>{loading ? <LoaderCircle className="spin" /> : <ClipboardCheck />}Save my choices</Button>
      </form>
    </section>
  );
}

function editorText(options: MenuItem[]) { return options.map(menuItemToEditorLine).join("\n"); }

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
  const [extractedText, setExtractedText] = useState("");
  const [menuProgress, setMenuProgress] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<Message>(null);

  useEffect(() => {
    if (!organizerUser) return;
    readJson(fetch("/api/events?mine=1")).then((data) => setOwnedEvents(data.events as MenuEvent[])).catch(() => undefined);
  }, [organizerUser]);

  const courseTotals = useMemo(() => {
    const totals = new Map<string, number>();
    for (const order of orders) for (const value of [order.starter, order.main, order.dessert, order.hotDrink]) totals.set(value, (totals.get(value) ?? 0) + 1);
    return [...totals.entries()].sort((a, b) => b[1] - a[1]);
  }, [orders]);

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
    for (const [course, field] of [["Starter", "starter"], ["Main", "main"], ["Dessert", "dessert"], ["Tea / coffee", "hotDrink"]] as const) {
      const counts = new Map<string, number>();
      for (const order of orders) counts.set(order[field], (counts.get(order[field]) ?? 0) + 1);
      for (const [choice, quantity] of counts) totals.push([course, choice, quantity]);
    }
    const rows: Array<Array<string | number>> = [["TABLECHOICE VENUE PRE-ORDER"], ["Venue", event.venueName], ["Address", event.venueAddress ?? ""], ["Party", event.partyName], ["Meal date", formatDate(event.eventDate)], ["Guests", orders.length], [], ...totals, [], ["GUEST ORDERS"], ["Guest", "Email", "Starter", "Main", "Dessert", "Tea / coffee", "Dietary requirements"], ...orders.map((order) => [order.guestName, order.guestEmail ?? "", order.starter, order.main, order.dessert, order.hotDrink, order.dietaryNotes || "None"])];
    const blob = new Blob([rows.map((row) => row.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a"); link.href = URL.createObjectURL(blob); link.download = `${event.partyName.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-${event.eventDate}-venue-order.csv`; link.click(); URL.revokeObjectURL(link.href);
  }

  async function copySummary() {
    const text = orders.map((order, index) => `${index + 1}. ${order.guestName}\nStarter: ${order.starter}\nMain: ${order.main}\nDessert: ${order.dessert}\nTea/coffee: ${order.hotDrink}\nDietary: ${order.dietaryNotes || "None"}`).join("\n\n");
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

  function applyMenuOptions(options: MenuOptions, sourceUrl?: string) {
    const count = menuOptionCount(options);
    if (count < 3 || !options.mains.length) throw new Error("The menu was found, but its course headings were unclear. Try the direct menu link or upload the menu file.");
    setCreate((current) => ({
      ...current,
      menuUrl: sourceUrl || current.menuUrl,
      starters: options.starters.length ? editorText(options.starters) : current.starters,
      mains: options.mains.length ? editorText(options.mains) : current.mains,
      desserts: options.desserts.length ? editorText(options.desserts) : current.desserts,
      hotDrinks: options.hotDrinks.length ? editorText(options.hotDrinks) : current.hotDrinks,
    }));
    return count;
  }

  async function importMenu() {
    setLoading(true); setMessage(null); setMenuProgress("Checking the restaurant website for its menu…");
    try {
      const data = await readJson(fetch("/api/menu-import", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: create.menuUrl }) }));
      const sourceUrl = typeof data.sourceUrl === "string" ? data.sourceUrl : create.menuUrl;
      if (typeof data.documentUrl === "string") {
        setMenuProgress("Menu file found. Reading its full item details…");
        const response = await fetch(`/api/menu-document?url=${encodeURIComponent(data.documentUrl)}`);
        if (!response.ok) {
          const details = await response.json().catch(() => ({})) as { error?: string };
          throw new Error(details.error || "The menu file could not be downloaded.");
        }
        const blob = await response.blob();
        const pathname = new URL(data.documentUrl).pathname;
        const filename = pathname.split("/").pop() || "restaurant-menu.pdf";
        const text = await readMenuFile(new File([blob], filename, { type: blob.type }), setMenuProgress);
        setExtractedText(text);
        const count = applyMenuOptions(parseMenuText(text), sourceUrl);
        setMessage({ type: "success", text: `${count} complete menu items imported from the restaurant’s menu file. Review them below before creating the event.` });
      } else {
        const options = data.options as MenuOptions;
        const count = applyMenuOptions(options, sourceUrl);
        setMessage({ type: "success", text: `${count} complete menu items imported from the restaurant website. Review them below before creating the event.` });
      }
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Menu import failed." });
    } finally { setLoading(false); setMenuProgress(""); }
  }

  function applyExtractedText(text = extractedText) {
    const options = parseMenuText(text);
    try {
      const count = applyMenuOptions(options);
      setMessage({ type: "success", text: `${count} complete menu items detected. Names, descriptions, prices and dietary labels will be shown to guests.` });
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "The menu text could not be separated into courses." });
    }
  }

  async function readUploadedMenu(file: File | undefined) {
    if (!file) return;
    setLoading(true); setMessage(null); setMenuProgress("Preparing the menu reader…");
    try {
      const text = await readMenuFile(file, setMenuProgress);
      setExtractedText(text); applyExtractedText(text);
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "The file could not be read." });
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
    setCreate((current) => ({ ...current, venueName: venue.name, venueAddress: venue.address, osmPlaceId: venue.placeId, menuUrl: venue.menuUrl || website || current.menuUrl }));
    setVenues([]); setVenueSearched(false); setVenueProvider(null);
    setMessage(detailError
      ? { type: "error", text: `${venue.name} was selected. ${detailError}` }
      : { type: "success", text: website || venue.menuUrl ? `${venue.name} selected. Its website is ready for menu reading.` : `${venue.name} selected. Paste its official menu link below if needed.` });
    setLoading(false);
  }

  async function createEvent(eventSubmit: React.FormEvent) {
    eventSubmit.preventDefault(); setLoading(true); setMessage(null);
    try {
      const data = await readJson(fetch("/api/events", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...create, starters: parseMenuEditor(create.starters), mains: parseMenuEditor(create.mains), desserts: parseMenuEditor(create.desserts), hotDrinks: parseMenuEditor(create.hotDrinks) }) }));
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
        <form className="create-form" onSubmit={createEvent}>
          <div className="field-stack full-span venue-search-block">
            <Label htmlFor="venue-search">Find a restaurant</Label>
            <div className="inline-action"><Input id="venue-search" value={venueQuery} onChange={(e) => setVenueQuery(e.target.value)} placeholder="Restaurant name, town or postcode" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); searchVenues(); } }} /><Button type="button" variant="outline" onClick={searchVenues} disabled={loading || venueQuery.trim().length < 3}>{loading ? <LoaderCircle className="spin" /> : <Search />} Search</Button></div>
            <p className="field-help">Search runs only when you press Search. Google Places is used when connected, with OpenStreetMap as an automatic fallback.</p>
            {venues.length > 0 && <div className="venue-results" role="list" aria-label="Restaurant search results">{venues.map((venue) => <button type="button" role="listitem" key={venue.placeId} className="venue-result" onClick={() => selectVenue(venue)} disabled={loading}><span className="venue-result-icon"><MapPin size={18} /></span><span><strong>{venue.name}</strong><small>{venue.address}</small></span><span className="choose-label">Choose</span></button>)}</div>}
            {venueSearched && venueProvider && <p className="provider-attribution">{venueProvider === "google" ? <>Powered by <a href="https://maps.google.com/" target="_blank" rel="noreferrer">Google Maps</a>. The restaurant website is retrieved only after you choose a result.</> : <>Results © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>.</>}</p>}
            {venueSearched && venues.length === 0 && <p className="no-results">You can continue by entering the venue manually.</p>}
          </div>
          <div className="field-stack"><Label htmlFor="venue">Venue name</Label><Input id="venue" value={create.venueName} onChange={(e) => setCreate({ ...create, venueName: e.target.value })} placeholder="e.g. Riverside Bistro" required /></div>
          <div className="field-stack"><Label htmlFor="create-party">Party name</Label><Input id="create-party" value={create.partyName} onChange={(e) => setCreate({ ...create, partyName: e.target.value })} placeholder="e.g. Smith Party" required /></div>
          <div className="field-stack full-span"><Label htmlFor="venue-address">Venue address</Label><Input id="venue-address" value={create.venueAddress} onChange={(e) => setCreate({ ...create, venueAddress: e.target.value, osmPlaceId: "" })} placeholder="Filled after restaurant search, or enter it manually" /></div>
          <div className="field-stack"><Label htmlFor="create-date">Meal date</Label><Input id="create-date" type="date" min={today} value={create.eventDate} onChange={(e) => setCreate({ ...create, eventDate: e.target.value })} required /></div>
          <div className="field-stack"><Label htmlFor="create-deadline">Choice deadline</Label><Input id="create-deadline" type="date" min={today} value={create.responseDeadline} max={create.eventDate || undefined} onChange={(e) => setCreate({ ...create, responseDeadline: e.target.value })} /><p className="field-help">After this date, guests are asked to contact you.</p></div>
          <div className="field-stack"><Label htmlFor="create-code">Backup organiser code</Label><Input id="create-code" type="password" value={create.accessCode} onChange={(e) => setCreate({ ...create, accessCode: e.target.value })} placeholder="At least 6 characters" required /></div>
          <div className="field-stack"><Label htmlFor="brand-colour">Restaurant colour</Label><div className="colour-field"><Input id="brand-colour" type="color" value={create.brandColor} onChange={(e) => setCreate({ ...create, brandColor: e.target.value })} /><span>{create.brandColor}</span></div></div>
          <div className="field-stack full-span"><Label htmlFor="logo-url">Restaurant logo link <span>— optional</span></Label><Input id="logo-url" type="url" value={create.logoUrl} onChange={(e) => setCreate({ ...create, logoUrl: e.target.value })} placeholder="https://restaurant.co.uk/logo.png" /></div>
          <div className="field-stack full-span"><Label htmlFor="menu-url">Restaurant website or menu link</Label><div className="inline-action"><Input id="menu-url" type="url" value={create.menuUrl} onChange={(e) => setCreate({ ...create, menuUrl: e.target.value })} placeholder="https://restaurant.com" /><Button type="button" variant="outline" onClick={importMenu} disabled={loading || !create.menuUrl}><Link2 /> Find and read full menu</Button></div><p className="field-help">TableChoice checks the page, follows its real Menu link and can read linked PDFs and images.</p></div>
          <div className="menu-upload full-span">
            <div className="upload-copy"><Upload size={20} /><div><strong>Or read a PDF or image menu</strong><span>The file is read in your browser and is not stored by TableChoice.</span></div></div>
            <Input id="menu-file" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => readUploadedMenu(e.target.files?.[0])} disabled={loading} />
            <Label htmlFor="menu-file" className="upload-button"><FileText size={17} />Choose menu file</Label>
            {menuProgress && <p className="menu-progress"><LoaderCircle className="spin" size={16} />{menuProgress}</p>}
          </div>
          {extractedText && <div className="field-stack full-span extracted-text"><Label htmlFor="extracted-menu">Extracted menu text</Label><Textarea id="extracted-menu" value={extractedText} onChange={(e) => setExtractedText(e.target.value)} rows={7} /><Button type="button" variant="outline" onClick={() => applyExtractedText()}><Sparkles />Detect course choices again</Button></div>}
          {(["starters", "mains", "desserts", "hotDrinks"] as const).map((key) => <div className="field-stack" key={key}><Label htmlFor={key}>{key === "hotDrinks" ? "Tea / coffee" : key[0].toUpperCase() + key.slice(1)} <span>— name | description | price</span></Label><Textarea id={key} value={create[key]} onChange={(e) => setCreate({ ...create, [key]: e.target.value })} rows={7} placeholder={key === "mains" ? "Grilled salmon | Lemon butter, greens and potatoes | $34" : "One complete menu item per line"} /><p className="field-help">Imported details stay together and appear as a proper menu card for guests.</p></div>)}
          <div className="full-span"><StatusMessage message={message} /></div>
          <Button className="primary-button full-span" type="submit" disabled={loading}>{loading ? <LoaderCircle className="spin" /> : <Plus />}Create event and guest link</Button>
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
      <div className="organizer-lookup">
        <div className="field-stack"><Label htmlFor="org-party">Party name</Label><Input id="org-party" value={partyName} onChange={(e) => setPartyName(e.target.value)} /></div>
        <div className="field-stack"><Label htmlFor="org-date">Meal date</Label><Input id="org-date" type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} /></div>
        <div className="field-stack"><Label htmlFor="org-code">Organiser code</Label><Input id="org-code" type="password" value={accessCode} onChange={(e) => setAccessCode(e.target.value)} /></div>
        <Button className="primary-button" onClick={() => loadResponses()} disabled={loading}>{loading ? <LoaderCircle className="spin" /> : <Users />}Load responses</Button>
      </div>
      <StatusMessage message={message} />
      {event && <div className="responses-area event-themed" style={{ "--event-brand": event.brandColor } as CSSProperties}>
        <EventBrand event={event} />
        <div className="share-card no-print"><div><Share2 size={19} /><span><strong>Guest link ready</strong><small>Guests open the correct event without searching.</small></span></div><Button variant="outline" onClick={copyShareLink}><Copy />Copy link</Button></div>
        <div className="response-toolbar"><div><p className="eyebrow">{event.venueName} · {formatDate(event.eventDate)}</p><h3>{orders.length} {orders.length === 1 ? "response" : "responses"}</h3>{event.responseDeadline && <p className="deadline-note">Choice deadline: {formatDate(event.responseDeadline)}</p>}</div><div className="toolbar-actions no-print"><Button variant="outline" onClick={copySummary} disabled={!orders.length}><Copy />Copy list</Button><Button variant="outline" onClick={emailReminder} disabled={!orders.length}><Mail />Email reminder ({emailCount})</Button><Button variant="outline" onClick={() => window.print()} disabled={!orders.length}><Printer />Print / PDF</Button><Button onClick={downloadVenueCsv} disabled={!orders.length}><Download />Venue CSV</Button></div></div>
        {orders.length ? <><div className="summary-chips">{courseTotals.slice(0, 10).map(([choice, count]) => <span key={choice}><strong>{count}×</strong> {choice}</span>)}</div><div className="orders-table-wrap"><table className="orders-table"><thead><tr><th>Guest</th><th>Email</th><th>Starter</th><th>Main</th><th>Dessert</th><th>Tea / coffee</th><th>Dietary requirements</th></tr></thead><tbody>{orders.map((order) => <tr key={order.id}><td><strong>{order.guestName}</strong></td><td>{order.guestEmail ?? "—"}</td><td>{order.starter}</td><td>{order.main}</td><td>{order.dessert}</td><td>{order.hotDrink}</td><td>{order.dietaryNotes || "None"}</td></tr>)}</tbody></table></div></> : <div className="empty-state"><Users size={28} /><h3>No responses yet</h3><p>Copy the guest link above. Choices will appear here as people submit them.</p></div>}
      </div>}
    </section>
  );
}

export function TableChoiceApp({ organizerUser, defaultTab, today, startInCreate }: { organizerUser: OrganizerUser; defaultTab: "guest" | "organizer"; today: string; startInCreate: boolean }) {
  return <main className="app-shell"><header className="topbar"><div className="brand-mark"><ChefHat size={21} /></div><span>TableChoice</span><p>Group meal pre-orders, sorted.</p></header><div className="page-grid"><aside className="story-panel"><div className="story-image" role="img" aria-label="An inviting historic pub dining room" /><div className="story-overlay" /><div className="story-copy"><p className="eyebrow light">One link. Every choice.</p><h1>No more chasing everyone’s dinner order.</h1><p>Guests choose for themselves. Organisers get one clean list ready to send to the venue.</p><div className="story-points"><span><Check /> Direct guest links and deadlines</span><span><Check /> Full website, PDF and image menu reading</span><span><Check /> Venue-ready CSV and PDF exports</span></div></div></aside><div className="workspace"><Tabs defaultValue={defaultTab} className="app-tabs"><TabsList className="tab-list"><TabsTrigger value="guest">Choose my meal</TabsTrigger><TabsTrigger value="organizer">I’m the organiser</TabsTrigger></TabsList><TabsContent value="guest"><GuestFlow /></TabsContent><TabsContent value="organizer"><OrganizerFlow organizerUser={organizerUser} today={today} startInCreate={startInCreate} /></TabsContent></Tabs><footer><span>Version 5.3 · Built for group bookings</span><span>Restaurant search uses Google Places when connected, with <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> fallback · Confirm menu details with the venue</span></footer></div></div></main>;
}
