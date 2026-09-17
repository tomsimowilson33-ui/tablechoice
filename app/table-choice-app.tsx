"use client";
/* eslint-disable @next/next/no-html-link-for-pages */

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { BookOpen, CalendarDays, Check, ChefHat, ChevronLeft, ChevronRight, CircleSlash2, ClipboardCheck, Copy, Download, ExternalLink, FileText, Home, Link2, LoaderCircle, Mail, MapPin, Mic, Pencil, Plus, Printer, QrCode, Search, Send, Share2, Smartphone, Trash2, Upload, UserRound, Users, Volume2, X } from "lucide-react";
import QRCode from "qrcode";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { MENU_COURSE_FIELDS, type EventMenu, type MealType, type MenuCourseKey, type MenuEvent, type MenuKind } from "@/lib/events";
import { bulletChoiceDraft, choiceTotal, isNoChoice, splitChoiceItems } from "@/lib/choices";
import { menuItemValue, normalizeMenuItem, type MenuItem, type MenuOptions } from "@/lib/menu";
import { createPasswordSalt, derivePasswordProof, PASSWORD_PROOF_ITERATIONS, PASSWORD_PROOF_VERSION } from "@/lib/password-proof";
import { isAgeRestrictedDrinkChoice, resolveSpeechAlternatives, type VoiceMenuCandidate } from "@/lib/voice-menu";
import { EVENT_RETENTION_DAYS } from "@/lib/site";

type GuestOrder = { id: string; guestName: string; guestEmail: string | null; starter: string; main: string; dessert: string; hotDrink: string; dietaryNotes: string; updatedAt: number };
type VenueResult = { placeId: string; provider: "google" | "openstreetmap"; name: string; address: string; website: string | null; menuUrl: string | null; mapsUrl: string | null; type: string };
type OrganizerUser = { displayName: string; email: string } | null;
type Message = { type: "success" | "error"; text: string } | null;
type SavedGuestEvent = { event: MenuEvent; guestName: string; guestEmail: string; starter: string; main: string; dessert: string; hotDrink: string; dietaryNotes: string; savedAt: number };
type CreateState = { venueName: string; venueAddress: string; osmPlaceId: string; partyName: string; eventDate: string; responseDeadline: string; menuUrl: string; menus: EventMenu[]; mealType: "" | MealType; accessCode: string; brandColor: string; logoUrl: string; enabledCourses: MenuCourseKey[]; invitedGuestsText: string; restaurantEmail: string; starters: MenuItem[]; mains: MenuItem[]; desserts: MenuItem[]; hotDrinks: MenuItem[] };

type SpeechAlternativeLike = { transcript?: string; confidence?: number };
type SpeechResultLike = { isFinal?: boolean; length?: number; [index: number]: SpeechAlternativeLike | undefined };
type RecognitionLike = { lang: string; interimResults: boolean; continuous: boolean; maxAlternatives?: number; start: () => void; stop: () => void; abort?: () => void; onresult: ((event: { results: ArrayLike<SpeechResultLike> }) => void) | null; onend: (() => void) | null; onerror: ((event: { error?: string }) => void) | null };
type RecognitionConstructor = new () => RecognitionLike;
type VoicePrompt = { course: MenuCourseKey; transcript: string; candidates: VoiceMenuCandidate[] };
type SpeechProgress = { current: number; total: number; itemName: string };

const ALL_COURSES: MenuCourseKey[] = ["starter", "main", "dessert", "hotDrink"];
const COURSE_DETAILS: Record<MenuCourseKey, { label: string; shortLabel: string; prompt: string; placeholder: string; orderField: keyof Pick<GuestOrder, "starter" | "main" | "dessert" | "hotDrink"> }> = {
  starter: { label: "Starter", shortLabel: "Starter", prompt: "Choose your starter", placeholder: "Type the exact starter name from the menu", orderField: "starter" },
  main: { label: "Main course", shortLabel: "Main", prompt: "Choose your main course", placeholder: "Type the exact main course name from the menu", orderField: "main" },
  dessert: { label: "Dessert", shortLabel: "Dessert", prompt: "Choose your dessert", placeholder: "Type the exact dessert name from the menu", orderField: "dessert" },
  hotDrink: { label: "Drink", shortLabel: "Drink", prompt: "Choose your drink", placeholder: "Type the exact drink name from the menu", orderField: "hotDrink" },
};
const MEAL_TYPE_LABELS: Record<MealType, string> = { breakfast: "Breakfast", brunch: "Brunch", lunch: "Lunch", dinner: "Dinner", supper: "Supper", afternoonTea: "Afternoon tea", highTea: "High tea", drinksOnly: "Drinks only", other: "Other meal" };
const MENU_KIND_LABELS: Record<MenuKind, string> = { food: "Food menu", breakfast: "Breakfast menu", brunch: "Brunch menu", lunch: "Lunch menu", dinner: "Dinner menu", dessert: "Dessert menu", drinks: "Drinks menu", other: "Other menu" };
const defaultCreate: CreateState = { venueName: "", venueAddress: "", osmPlaceId: "", partyName: "", eventDate: "", responseDeadline: "", menuUrl: "", menus: [], mealType: "", accessCode: "", brandColor: "#173f32", logoUrl: "", enabledCourses: [...ALL_COURSES], invitedGuestsText: "", restaurantEmail: "", starters: [], mains: [], desserts: [], hotDrinks: [] };
const SAVED_GUEST_EVENTS_KEY = "tablechoice-guest-events-v1";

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

function deletionDate(eventDate: string) {
  const value = new Date(`${eventDate}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + EVENT_RETENTION_DAYS);
  return formatDate(value.toISOString().slice(0, 10));
}

function isClosed(event: MenuEvent) {
  return Boolean(event.responseDeadline && Date.now() > Date.parse(`${event.responseDeadline}T23:59:59Z`));
}

function shareUrl(event: MenuEvent, guestName = "") {
  if (typeof window === "undefined") return "";
  const url = new URL(window.location.origin);
  url.searchParams.set("event", event.id);
  if (guestName) url.searchParams.set("guest", guestName);
  return url.toString();
}

function invitationText(event: MenuEvent, guestName = "") {
  const greeting = guestName ? `Hi ${guestName},\n\n` : "";
  const deadline = event.responseDeadline ? `\nPlease submit by ${formatDate(event.responseDeadline)}.` : "";
  return `${greeting}${event.partyName}\n\nWe’re going to ${MEAL_TYPE_LABELS[event.mealType].toLowerCase()} at ${event.venueName} on ${formatDate(event.eventDate)}.\n\nPlease choose your meal here:\n${shareUrl(event, guestName)}${deadline}`;
}

function invitedGuestNames(value: string) {
  const names = value.split(/\r?\n|,/).map((name) => name.replace(/^\s*[-\u2022]\s*/, "").replace(/\s+/g, " ").trim()).filter(Boolean);
  return [...new Map(names.map((name) => [name.toLowerCase(), name])).values()].slice(0, 100);
}

function formatMoney(value: number) {
  return new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" }).format(value);
}

function orderTotal(order: GuestOrder, courses: MenuCourseKey[]) {
  return courses.reduce((total, course) => total + choiceTotal(order[COURSE_DETAILS[course].orderField]), 0);
}

function venueChoiceText(value: string) {
  return isNoChoice(value) ? "" : splitChoiceItems(value).join("; ");
}

function hasChoice(value: string) {
  return isNoChoice(value) || splitChoiceItems(value).length > 0;
}

function cleanMenuOptions(value: unknown): MenuOptions {
  const source = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const clean = (key: keyof MenuOptions) => Array.isArray(source[key]) ? source[key].map(normalizeMenuItem).filter((item): item is MenuItem => Boolean(item)).slice(0, 80) : [];
  return { starters: clean("starters"), mains: clean("mains"), desserts: clean("desserts"), hotDrinks: clean("hotDrinks") };
}

function mergeClientMenuOptions(...values: MenuOptions[]): MenuOptions {
  const merged: MenuOptions = { starters: [], mains: [], desserts: [], hotDrinks: [] };
  for (const key of Object.keys(merged) as Array<keyof MenuOptions>) {
    const seen = new Set<string>();
    for (const value of values) {
      for (const item of value[key]) {
        const identity = menuItemValue(item).toLowerCase();
        if (!seen.has(identity) && merged[key].length < 80) { seen.add(identity); merged[key].push(item); }
      }
    }
  }
  return merged;
}

function usableMenuItems(event: MenuEvent, course: MenuCourseKey) {
  const items = event[MENU_COURSE_FIELDS[course]].filter((item) => !/^(?:enabled|none|not required)$/i.test(item.name.trim()));
  return items.filter((item) => !isAgeRestrictedDrinkChoice(`${item.name} ${item.description ?? ""}`));
}

function addDetectedOptions(event: MenuEvent, options: MenuOptions): MenuEvent {
  return {
    ...event,
    starters: options.starters.length ? options.starters : event.starters,
    mains: options.mains.length ? options.mains : event.mains,
    desserts: options.desserts.length ? options.desserts : event.desserts,
    hotDrinks: options.hotDrinks.length ? options.hotDrinks : event.hotDrinks,
  };
}

async function shareOrCopy(title: string, text: string, onCopied: () => void) {
  if (navigator.share) {
    try { await navigator.share({ title, text }); return; } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
    }
  }
  await navigator.clipboard.writeText(text);
  onCopied();
}

function EventQrCode({ event, guestName = "" }: { event: MenuEvent; guestName?: string }) {
  const [dataUrl, setDataUrl] = useState("");
  useEffect(() => {
    let active = true;
    QRCode.toDataURL(shareUrl(event, guestName), { width: 210, margin: 1, color: { dark: event.brandColor, light: "#ffffff" } }).then((url) => { if (active) setDataUrl(url); }).catch(() => undefined);
    return () => { active = false; };
  }, [event, guestName]);
  // QR codes are generated locally in the guest's browser.
  // eslint-disable-next-line @next/next/no-img-element
  return dataUrl ? <img className="event-qr" src={dataUrl} alt={`QR code for ${event.partyName}`} /> : <div className="event-qr-loading"><LoaderCircle className="spin" /></div>;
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

function readSavedGuestEvents() {
  if (typeof window === "undefined") return [] as SavedGuestEvent[];
  try {
    const parsed = JSON.parse(localStorage.getItem(SAVED_GUEST_EVENTS_KEY) ?? "[]") as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((item): item is SavedGuestEvent => Boolean(item && typeof item === "object" && (item as SavedGuestEvent).event?.id))
      : [];
  } catch {
    return [];
  }
}

function GuestFlow({ onMealFlowChange }: { onMealFlowChange: (active: boolean) => void }) {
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
  const [savedEvents, setSavedEvents] = useState<SavedGuestEvent[]>(readSavedGuestEvents);
  const [submitted, setSubmitted] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(true);
  const [listeningCourse, setListeningCourse] = useState<MenuCourseKey | null>(null);
  const [speakingCourse, setSpeakingCourse] = useState<MenuCourseKey | null>(null);
  const [voiceFeedback, setVoiceFeedback] = useState<Message>(null);
  const [voicePrompt, setVoicePrompt] = useState<VoicePrompt | null>(null);
  const [speechProgress, setSpeechProgress] = useState<SpeechProgress | null>(null);

  useEffect(() => {
    onMealFlowChange(Boolean(event));
  }, [event, onMealFlowChange]);

  useEffect(() => () => onMealFlowChange(false), [onMealFlowChange]);
  const [detectingMenuOptions, setDetectingMenuOptions] = useState(false);
  const [editingFromReview, setEditingFromReview] = useState(false);
  const recognitionRef = useRef<RecognitionLike | null>(null);
  const listeningCourseRef = useRef<MenuCourseKey | null>(null);
  const speechRunRef = useRef(0);
  const lastVoiceResultRef = useRef<{ key: string; at: number } | null>(null);
  const menuOptionsRequestRef = useRef<{ eventId: string; promise: Promise<MenuEvent> } | null>(null);
  const menuOptionsAttemptedRef = useRef(new Set<string>());

  useEffect(() => () => {
    recognitionRef.current?.abort?.();
    recognitionRef.current = null;
    speechRunRef.current += 1;
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  }, []);

  useEffect(() => {
    const localEvents = readSavedGuestEvents();
    const parameters = new URLSearchParams(window.location.search);
    const eventId = parameters.get("event");
    const linkedGuestName = parameters.get("guest")?.trim().slice(0, 80) ?? "";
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
        const saved = localEvents.find((item) => item.event.id === linked.id && (!linkedGuestName || item.guestName.toLowerCase() === linkedGuestName.toLowerCase()));
        if (saved) {
          setGuestName(saved.guestName); setGuestEmail(saved.guestEmail); setStarter(saved.starter); setMain(saved.main); setDessert(saved.dessert); setHotDrink(saved.hotDrink); setDietaryNotes(saved.dietaryNotes);
          setStepIndex(eventCourses(linked).length);
          setHasUnsavedChanges(false); setSubmitted(true); setMessage({ type: "success", text: "Your choices are saved. Edit any answer if you need to make a change." });
        } else {
          setStepIndex(0);
          setHasUnsavedChanges(true); setSubmitted(false);
          if (linkedGuestName) setGuestName(linkedGuestName);
        }
        setEditingFromReview(false);
      } catch (error) {
        if (!cancelled) setMessage({ type: "error", text: error instanceof Error ? error.message : "That event link is unavailable." });
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void loadLinkedEvent();
    return () => { cancelled = true; };
  }, []);

  function saveLocalEvents(next: SavedGuestEvent[]) {
    const limited = next.slice(0, 20);
    setSavedEvents(limited);
    localStorage.setItem(SAVED_GUEST_EVENTS_KEY, JSON.stringify(limited));
  }

  async function ensureMenuOptions(source: MenuEvent) {
    const allCoursesDetected = eventCourses(source).every((course) => usableMenuItems(source, course).length > 0);
    if (allCoursesDetected || menuOptionsAttemptedRef.current.has(source.id)) return source;
    if (menuOptionsRequestRef.current?.eventId === source.id) return menuOptionsRequestRef.current.promise;

    setDetectingMenuOptions(true);
    const promise = (async () => {
      try {
        const data = await readJson(fetch("/api/menu-options", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ eventId: source.id }) }));
        const enriched = addDetectedOptions(source, cleanMenuOptions(data.options));
        setEvent((current) => current?.id === source.id ? enriched : current);
        return enriched;
      } catch {
        return source;
      } finally {
        menuOptionsAttemptedRef.current.add(source.id);
        if (menuOptionsRequestRef.current?.eventId === source.id) menuOptionsRequestRef.current = null;
        setDetectingMenuOptions(false);
      }
    })();
    menuOptionsRequestRef.current = { eventId: source.id, promise };
    return promise;
  }

  async function openSavedEvent(saved: SavedGuestEvent) {
    setEvent(saved.event); setPartyName(saved.event.partyName); setEventDate(saved.event.eventDate); setGuestName(saved.guestName); setGuestEmail(saved.guestEmail); setStarter(saved.starter); setMain(saved.main); setDessert(saved.dessert); setHotDrink(saved.hotDrink); setDietaryNotes(saved.dietaryNotes); setStepIndex(eventCourses(saved.event).length); setEditingFromReview(false); setSubmitted(true); setHasUnsavedChanges(false); setMessage({ type: "success", text: "Your choices are saved. Edit any answer if you need to make a change." });
    window.history.replaceState({}, "", `/?event=${encodeURIComponent(saved.event.id)}&guest=${encodeURIComponent(saved.guestName)}`);
    try {
      const data = await readJson(fetch(`/api/events?id=${encodeURIComponent(saved.event.id)}`));
      const latestEvent = data.event as MenuEvent;
      setEvent(latestEvent);
      setStepIndex(eventCourses(latestEvent).length);
    } catch {
      setMessage({ type: "error", text: "This saved event is no longer available. You can remove it from this device." });
    }
  }

  function guestHome() {
    resetVoiceAssistant();
    setEvent(null); setMessage(null); setSubmitted(false); setHasUnsavedChanges(true); setStepIndex(0); setEditingFromReview(false);
    window.history.replaceState({}, "", window.location.pathname);
  }

  function removeSavedEvent(eventId: string) {
    if (!window.confirm("Remove this event from this device? Your submitted choices will stay with the organiser.")) return;
    saveLocalEvents(savedEvents.filter((saved) => saved.event.id !== eventId));
  }

  async function findParty() {
    setLoading(true); setMessage(null);
    try {
      const data = await readJson(fetch(`/api/events?party=${encodeURIComponent(partyName)}&date=${encodeURIComponent(eventDate)}`));
      setEvent(data.event as MenuEvent); setStarter(""); setMain(""); setDessert(""); setHotDrink(""); setStepIndex(0); setEditingFromReview(false); setSubmitted(false); setHasUnsavedChanges(true);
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
      const saved: SavedGuestEvent = { event, guestName: guestName.trim(), guestEmail: guestEmail.trim(), starter, main, dessert, hotDrink, dietaryNotes, savedAt: Date.now() };
      saveLocalEvents([saved, ...savedEvents.filter((item) => item.event.id !== event.id || item.guestName.toLowerCase() !== saved.guestName.toLowerCase())]);
      setSubmitted(true);
      setHasUnsavedChanges(false);
      setMessage({ type: "success", text: "Your choices are saved. This event is now kept on this device so you can return and edit them." });
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Could not save choices." });
    } finally { setLoading(false); }
  }

  if (!event) {
    return <section className="panel join-panel"><div className="panel-heading"><div className="icon-tile"><Users size={22} /></div><div><p className="eyebrow">Guest meal choice</p><h2>Your events</h2></div></div><p className="supporting">Events you submit are saved only on this device. Guests never need an account.</p>{savedEvents.length > 0 && <div className="saved-guest-events"><p className="eyebrow">Saved on this device</p>{savedEvents.map((saved) => <div className="saved-event-card" key={`${saved.event.id}-${saved.guestName}`}><button type="button" onClick={() => void openSavedEvent(saved)}><strong>{saved.event.partyName}</strong><span>{saved.event.venueName} · {formatDate(saved.event.eventDate)}</span><small>Saved for {saved.guestName}</small></button><button type="button" className="icon-button danger" aria-label={`Remove ${saved.event.partyName} from this device`} onClick={() => removeSavedEvent(saved.event.id)}><Trash2 size={17} /></button></div>)}</div>}<div className="lookup-divider"><span>Find your party</span></div><div className="join-grid"><div className="field-stack"><Label htmlFor="party-name">Party name</Label><Input id="party-name" value={partyName} onChange={(e) => setPartyName(e.target.value)} placeholder="e.g. Smith Party" autoComplete="off" /></div><div className="field-stack"><Label htmlFor="event-date">Meal date</Label><Input id="event-date" type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} /></div></div><StatusMessage message={message} /><Button className="primary-button" onClick={findParty} disabled={loading || !partyName.trim() || !eventDate}>{loading ? <LoaderCircle className="spin" /> : <ChefHat />}Find my menu</Button><p className="privacy-note">Don’t have the details? Ask the person organising your meal.</p></section>;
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

  function markGuestDraftChanged() {
    setHasUnsavedChanges(true);
    setSubmitted(false);
    setMessage((current) => current?.type === "success" ? null : current);
  }

  function setCourseValue(course: MenuCourseKey, value: string) {
    markGuestDraftChanged();
    if (course === "starter") setStarter(value);
    else if (course === "main") setMain(value);
    else if (course === "dessert") setDessert(value);
    else setHotDrink(value);
  }

  function appendCourseValues(course: MenuCourseKey, values: string[]) {
    markGuestDraftChanged();
    const append = (current: string) => {
      const existing = isNoChoice(current) ? [] : splitChoiceItems(current);
      const unique = [...new Map([...existing, ...values].map((item) => [item.toLowerCase(), item])).values()];
      return unique.map((item) => `- ${item}`).join("\n");
    };
    if (course === "starter") setStarter(append);
    else if (course === "main") setMain(append);
    else if (course === "dessert") setDessert(append);
    else setHotDrink(append);
  }

  function stopListening() {
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    listeningCourseRef.current = null;
    setListeningCourse(null);
    try { recognition?.stop(); } catch { recognition?.abort?.(); }
  }

  function stopSpeaking() {
    speechRunRef.current += 1;
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    setSpeakingCourse(null);
    setSpeechProgress(null);
  }

  function resetVoiceAssistant() {
    stopListening();
    stopSpeaking();
    setVoicePrompt(null);
    setVoiceFeedback(null);
  }

  function openCourseStep(index: number, fromReview = false) {
    resetVoiceAssistant();
    setEditingFromReview((current) => current || fromReview || stepIndex === activeCourses.length);
    setStepIndex(index);
  }

  function openReviewStep() {
    resetVoiceAssistant();
    setEditingFromReview(false);
    setStepIndex(activeCourses.length);
  }

  function finishCourseStep() {
    resetVoiceAssistant();
    if (editingFromReview) {
      setEditingFromReview(false);
      setStepIndex(activeCourses.length);
      return;
    }
    setStepIndex((current) => Math.min(current + 1, activeCourses.length));
  }

  async function readChoiceAloud(course: MenuCourseKey) {
    if (!event) return;
    if (!("speechSynthesis" in window)) { setVoiceFeedback({ type: "error", text: "Read aloud is not supported by this browser. You can still view the exact menu beside the form." }); return; }
    if (speakingCourse === course) { stopSpeaking(); setVoiceFeedback({ type: "success", text: "Menu reading stopped." }); return; }
    stopListening();
    stopSpeaking();
    setVoicePrompt(null);
    setVoiceFeedback(null);
    const loaded = await ensureMenuOptions(event);
    const items = usableMenuItems(loaded, course);
    const section = COURSE_DETAILS[course].label.toLowerCase();
    if (!items.length) {
      setVoiceFeedback({ type: "error", text: `I could not safely detect exact ${section} options from the attached menu, so nothing was read. Use the original menu beside the form or ask the organiser to attach a clearer menu.` });
      return;
    }

    const phrases = [
      { text: `You are currently choosing your ${section}. I found ${items.length} exact ${items.length === 1 ? "option" : "options"} in the attached restaurant menu.`, itemIndex: -1, itemName: "" },
      ...items.map((item, index) => ({
        text: `Option ${index + 1}. ${item.name}.${item.description ? ` Description: ${item.description}.` : ""}${item.dietary?.length ? ` Dietary information: ${item.dietary.join(", ")}.` : ""}${item.price ? ` Price: ${item.price}.` : ""}`,
        itemIndex: index,
        itemName: item.name,
      })),
      { text: `That is the end of the ${section} options. To choose by voice, press Speak menu choice and say the exact item name or an option number.`, itemIndex: -1, itemName: "" },
    ];
    const synthesis = window.speechSynthesis;
    const preferredVoice = synthesis.getVoices().find((voice) => voice.lang.toLowerCase() === "en-au" && voice.localService)
      ?? synthesis.getVoices().find((voice) => voice.lang.toLowerCase() === "en-au")
      ?? synthesis.getVoices().find((voice) => voice.lang.toLowerCase().startsWith("en-") && voice.localService)
      ?? synthesis.getVoices().find((voice) => voice.lang.toLowerCase().startsWith("en"));
    const run = speechRunRef.current + 1;
    speechRunRef.current = run;
    setSpeakingCourse(course);
    setVoiceFeedback({ type: "success", text: `Reading the exact ${section} options from the attached menu. Press Stop reading at any time.` });

    const speakPhrase = (index: number) => {
      if (speechRunRef.current !== run || index >= phrases.length) {
        if (speechRunRef.current === run) { setSpeakingCourse(null); setSpeechProgress(null); }
        return;
      }
      const phrase = phrases[index];
      const utterance = new SpeechSynthesisUtterance(phrase.text);
      utterance.lang = "en-AU";
      utterance.rate = 0.9;
      utterance.pitch = 1;
      if (preferredVoice) utterance.voice = preferredVoice;
      utterance.onstart = () => {
        if (speechRunRef.current !== run) return;
        setSpeechProgress(phrase.itemIndex >= 0 ? { current: phrase.itemIndex + 1, total: items.length, itemName: phrase.itemName } : null);
      };
      utterance.onend = () => speakPhrase(index + 1);
      utterance.onerror = () => {
        if (speechRunRef.current !== run) return;
        stopSpeaking();
        setVoiceFeedback({ type: "error", text: "Menu reading was interrupted by the browser. Press Read exact menu to start again." });
      };
      synthesis.speak(utterance);
    };
    window.setTimeout(() => speakPhrase(0), 80);
  }

  async function dictateChoice(course: MenuCourseKey) {
    if (!event) return;
    if (listeningCourse === course && recognitionRef.current) { stopListening(); return; }
    stopListening();
    stopSpeaking();
    setVoicePrompt(null);
    setVoiceFeedback(null);
    const loaded = await ensureMenuOptions(event);
    const menuItems = usableMenuItems(loaded, course);
    if (!menuItems.length) {
      setVoiceFeedback({ type: "error", text: `Voice selection needs verified ${COURSE_DETAILS[course].label.toLowerCase()} items. I could not detect any exact choices from the attached menu, so voice entry was not started.` });
      return;
    }
    const speechWindow = window as typeof window & { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };
    const Constructor = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
    if (!Constructor) { setVoiceFeedback({ type: "error", text: "Voice selection is not supported by this browser. Try the latest Chrome or Safari, or tap an exact menu item manually." }); return; }
    const recognition = new Constructor();
    recognition.lang = "en-AU"; recognition.interimResults = false; recognition.continuous = true; recognition.maxAlternatives = 5;
    recognition.onresult = (speechEvent) => {
      const finalResults = Array.from(speechEvent.results).filter((result) => result.isFinal !== false);
      const transcripts = finalResults.flatMap((result) => Array.from({ length: Math.min(result.length ?? 1, 5) }, (_, index) => result[index]?.transcript?.trim() ?? "").filter(Boolean));
      if (transcripts.length) {
        const noneTranscript = transcripts.find((transcript) => /^(?:none|nothing|no choice|skip this)(?: please)?[.!]?$/i.test(transcript));
        if (noneTranscript) {
          setCourseValue(course, "None");
          setVoicePrompt(null);
          setVoiceFeedback({ type: "success", text: `None selected for ${COURSE_DETAILS[course].label.toLowerCase()}.` });
          return;
        }

        const resolution = resolveSpeechAlternatives(transcripts, menuItems, true);
        const duplicateKey = `${course}:${resolution.transcript.toLowerCase()}:${resolution.matches.join("|").toLowerCase()}`;
        const now = Date.now();
        if (lastVoiceResultRef.current?.key === duplicateKey && now - lastVoiceResultRef.current.at < 1800) return;
        lastVoiceResultRef.current = { key: duplicateKey, at: now };

        if (resolution.status === "matched") {
          appendCourseValues(course, resolution.matches);
          setVoicePrompt(null);
          setVoiceFeedback({ type: "success", text: `${resolution.matches.length === 1 ? "Added" : `Added ${resolution.matches.length} items`}: ${resolution.matches.join(", ")}. This uses the exact restaurant menu wording.` });
          return;
        }
        if (resolution.status === "ambiguous") {
          setVoicePrompt({ course, transcript: resolution.transcript, candidates: resolution.candidates });
          setVoiceFeedback({ type: "error", text: `I heard “${resolution.transcript}”, but more than one menu item sounds similar. Nothing was added yet. Choose the exact item below.` });
          return;
        }
        setVoicePrompt(null);
        setVoiceFeedback({ type: "error", text: `I heard “${resolution.transcript}”, but it did not confidently match an exact ${COURSE_DETAILS[course].label.toLowerCase()} item. Nothing was added. Try the full item name or say its option number.` });
      }
    };
    recognition.onerror = (speechError) => {
      if (speechError.error === "no-speech" || speechError.error === "aborted") return;
      recognitionRef.current = null; listeningCourseRef.current = null; setListeningCourse(null);
      setVoiceFeedback({ type: "error", text: speechError.error === "not-allowed" || speechError.error === "service-not-allowed" ? "Microphone access was blocked. Allow microphone access for TableChoice, then press Speak menu choice again." : speechError.error === "network" ? "The browser speech service could not connect. Check your internet connection and try again." : "Voice listening stopped unexpectedly. Press the button to try again or choose an item manually." });
    };
    recognition.onend = () => {
      if (recognitionRef.current !== recognition || listeningCourseRef.current !== course) return;
      window.setTimeout(() => {
        if (recognitionRef.current === recognition && listeningCourseRef.current === course) {
          try { recognition.start(); } catch { stopListening(); }
        }
      }, 250);
    };
    recognitionRef.current = recognition;
    listeningCourseRef.current = course;
    setListeningCourse(course);
    setVoiceFeedback({ type: "success", text: `Listening for an exact ${COURSE_DETAILS[course].label.toLowerCase()} menu item. Say its full name or say “option” followed by its number.` });
    try { recognition.start(); } catch { stopListening(); setVoiceFeedback({ type: "error", text: "The microphone could not start. Check the browser permission and try again." }); }
  }

  function chooseVoiceCandidate(course: MenuCourseKey, candidate: VoiceMenuCandidate) {
    appendCourseValues(course, [candidate.value]);
    setVoicePrompt(null);
    setVoiceFeedback({ type: "success", text: `Added ${candidate.value} using the exact restaurant menu wording.` });
  }

  const allChoicesComplete = activeCourses.every((course) => hasChoice(courseValue(course)));
  return (
    <section className="panel order-panel event-themed" style={{ "--event-brand": event.brandColor } as CSSProperties}>
      <EventBrand event={event} />
      <div className="event-strip">
        <div>
          <button className="text-button" onClick={guestHome}><Home size={15} /> Guest home</button>
          <p className="event-date"><CalendarDays size={17} /> {formatDate(event.eventDate)}</p>
          {event.venueAddress && <p className="venue-address"><MapPin size={16} /> {event.venueAddress}</p>}
          {event.responseDeadline && <p className={`deadline ${closed ? "closed" : ""}`}><CalendarDays size={16} /> Choices {closed ? "closed" : "due"} {formatDate(event.responseDeadline)}</p>}
        </div>
        {event.menuUrl && <a className="menu-link" href={event.menuUrl} target="_blank" rel="noreferrer">Open original menu <ExternalLink size={15} /></a>}
      </div>
      {closed && <div className="closed-banner">The response deadline has passed. Contact your organiser if you need to make a change.</div>}
      <div className="guest-order-workspace">
        <MenuViewer key={`${event.id}-${currentCourse ?? "review"}`} event={event} currentCourse={currentCourse} />
        <form className="choice-wizard" onSubmit={submitChoice}>
          <div className="guest-identity-grid">
            <div className="field-stack"><Label htmlFor="guest-name">Your full name</Label><Input id="guest-name" value={guestName} onChange={(e) => { markGuestDraftChanged(); setGuestName(e.target.value); }} placeholder="Enter your name" autoComplete="name" required /></div>
            <div className="field-stack"><Label htmlFor="guest-email">Email <span>— optional</span></Label><Input id="guest-email" type="email" value={guestEmail} onChange={(e) => { markGuestDraftChanged(); setGuestEmail(e.target.value); }} placeholder="For an organiser reminder only" autoComplete="email" /><p className="field-help">Only the organiser can see it.</p></div>
          </div>
          <div className="wizard-progress" aria-label={`Step ${stepIndex + 1} of ${totalSteps}`}><div><span>Step {stepIndex + 1} of {totalSteps}</span><strong>{Math.round(progress)}%</strong></div><span className="wizard-progress-track"><span style={{ width: `${progress}%` }} /></span></div>
          <nav className="course-step-tabs" aria-label="Meal choice sections">
            {activeCourses.map((course, index) => <button type="button" key={course} className={stepIndex === index ? "active" : hasChoice(courseValue(course)) ? "complete" : ""} onClick={() => openCourseStep(index)}><span>{hasChoice(courseValue(course)) ? <Check size={13} /> : index + 1}</span>{COURSE_DETAILS[course].shortLabel}</button>)}
            <button type="button" className={stepIndex === activeCourses.length ? "active" : ""} onClick={openReviewStep}><span>{activeCourses.length + 1}</span>Review</button>
          </nav>
          {currentCourse ? <div className="course-choice-step" key={currentCourse}>
            <p className="eyebrow">{COURSE_DETAILS[currentCourse].label}</p>
            <h3>{COURSE_DETAILS[currentCourse].prompt}</h3>
            <p>Look at the original menu beside this form. Add each item on its own line, or select <strong>None</strong> if you do not want one.</p>
            <div className="field-stack choice-editor"><Label htmlFor={`choice-${currentCourse}`}>Your {COURSE_DETAILS[currentCourse].label.toLowerCase()}</Label><Textarea id={`choice-${currentCourse}`} value={isNoChoice(courseValue(currentCourse)) ? "" : bulletChoiceDraft(courseValue(currentCourse))} onChange={(e) => setCourseValue(currentCourse, bulletChoiceDraft(e.target.value))} placeholder={`- ${COURSE_DETAILS[currentCourse].placeholder}\n- Add another choice on a new line`} rows={5} maxLength={800} /><p className="field-help">Every new line becomes a separate restaurant item. The dash is added automatically.</p><div className="voice-actions"><Button type="button" variant="outline" className={listeningCourse === currentCourse ? "listening" : ""} aria-pressed={listeningCourse === currentCourse} onClick={() => void dictateChoice(currentCourse)} disabled={detectingMenuOptions}><Mic />{detectingMenuOptions ? "Checking menu…" : listeningCourse === currentCourse ? "Stop listening" : "Speak menu choice"}</Button><Button type="button" variant="outline" aria-pressed={speakingCourse === currentCourse} onClick={() => void readChoiceAloud(currentCourse)} disabled={detectingMenuOptions}><Volume2 />{speakingCourse === currentCourse ? "Stop reading" : "Read exact menu"}</Button></div>{listeningCourse === currentCourse && <p className="voice-listening-status" role="status"><span />Listening continuously for exact {COURSE_DETAILS[currentCourse].label.toLowerCase()} items. Click <strong>Stop listening</strong> when finished.</p>}{speechProgress && speakingCourse === currentCourse && <p className="voice-reading-status" role="status"><Volume2 size={16} />Reading {speechProgress.current} of {speechProgress.total}: <strong>{speechProgress.itemName}</strong></p>}<StatusMessage message={voiceFeedback} />{voicePrompt?.course === currentCourse && <div className="voice-match-panel" role="group" aria-label="Choose the exact menu item"><div><strong>Which menu item did you mean?</strong><span>Heard: “{voicePrompt.transcript}”</span></div>{voicePrompt.candidates.map((candidate) => <button type="button" key={candidate.value} onClick={() => chooseVoiceCandidate(currentCourse, candidate)}><span><strong>{candidate.item.name}</strong>{candidate.item.description && <small>{candidate.item.description}</small>}</span>{candidate.item.price && <em>{candidate.item.price}</em>}</button>)}<button type="button" className="voice-match-cancel" onClick={() => { setVoicePrompt(null); setVoiceFeedback(null); }}>None of these</button></div>}</div>
            <button type="button" className={`none-choice ${courseValue(currentCourse) === "None" ? "selected" : ""}`} aria-pressed={courseValue(currentCourse) === "None"} onClick={() => setCourseValue(currentCourse, "None")}><CircleSlash2 size={19} /><span><strong>None for this section</strong><small>Select this if you do not want a {COURSE_DETAILS[currentCourse].label.toLowerCase()}.</small></span>{courseValue(currentCourse) === "None" && <Check size={18} />}</button>
            <div className="wizard-actions">{editingFromReview ? <Button type="button" variant="outline" onClick={openReviewStep}><ChevronLeft />Review</Button> : stepIndex > 0 ? <Button type="button" variant="outline" onClick={() => openCourseStep(stepIndex - 1)}><ChevronLeft />Back</Button> : <span />}<Button type="button" className="primary-button" onClick={finishCourseStep} disabled={!hasChoice(courseValue(currentCourse))}>{editingFromReview ? "Return to review" : "Next"} <ChevronRight /></Button></div>
          </div> : <div className="course-choice-step review-step">
            <p className="eyebrow">Review</p><h3>Check your meal choices</h3><p>Make sure each item matches the original restaurant menu before saving.</p>
            <div className="choice-review-list">{activeCourses.map((course, index) => <button type="button" key={course} onClick={() => openCourseStep(index, true)}><span><small>{COURSE_DETAILS[course].label}</small><strong>{courseValue(course) || "Not entered"}</strong></span><span>Edit</span></button>)}</div>
            <div className="field-stack"><Label htmlFor="dietary">Allergies or dietary requirements</Label><Textarea id="dietary" value={dietaryNotes} onChange={(e) => { markGuestDraftChanged(); setDietaryNotes(e.target.value); }} placeholder="Tell the venue about allergies or dietary needs. Write ‘None’ if there aren't any." rows={3} /><p className="field-help">The venue should confirm serious allergies directly with each guest.</p></div>
            <StatusMessage message={message} />
            {submitted && <div className="submission-actions"><Button type="button" variant="outline" onClick={guestHome}><Home />Go to guest home</Button><span>You can reopen this event from your saved events to edit and submit again.</span></div>}
            <div className="wizard-actions"><Button type="button" variant="outline" onClick={() => openCourseStep(Math.max(0, activeCourses.length - 1), true)}><ChevronLeft />Back</Button>{hasUnsavedChanges && <Button className="primary-button" type="submit" disabled={closed || loading || !guestName.trim() || !allChoicesComplete}>{loading ? <LoaderCircle className="spin" /> : <ClipboardCheck />}Save all choices</Button>}</div>
          </div>}
        </form>
      </div>
    </section>
  );
}

function OrganizerFlow({ organizerUser, today, startInCreate }: { organizerUser: OrganizerUser; today: string; startInCreate: boolean }) {
  const [mode, setMode] = useState<"responses" | "create" | "edit">(startInCreate ? "create" : "responses");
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
  const [editingEventId, setEditingEventId] = useState("");
  const [showRestaurantHandoff, setShowRestaurantHandoff] = useState(false);
  const [showPhoneOrder, setShowPhoneOrder] = useState(false);
  const [showInviteLinks, setShowInviteLinks] = useState(false);

  useEffect(() => {
    if (!organizerUser) return;
    readJson(fetch("/api/events?mine=1")).then((data) => setOwnedEvents(data.events as MenuEvent[])).catch(() => undefined);
  }, [organizerUser]);

  const courseTotals = useMemo(() => {
    const totals = new Map<string, number>();
    const courses = event ? eventCourses(event) : ALL_COURSES;
    for (const order of orders) for (const course of courses) for (const value of splitChoiceItems(order[COURSE_DETAILS[course].orderField])) totals.set(value, (totals.get(value) ?? 0) + 1);
    return [...totals.entries()].sort((a, b) => b[1] - a[1]);
  }, [event, orders]);

  const estimatedTotal = useMemo(() => event ? orders.reduce((total, order) => total + orderTotal(order, eventCourses(event)), 0) : 0, [event, orders]);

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

  function venueOrderText() {
    if (!event) return "";
    const courses = eventCourses(event);
    const guestLines = orders.map((order, index) => {
      const choices = courses.flatMap((course) => {
        const items = splitChoiceItems(order[COURSE_DETAILS[course].orderField]);
        return items.length ? [`${COURSE_DETAILS[course].label}:`, ...items.map((item) => `- ${item}`)] : [];
      });
      const dietary = order.dietaryNotes.trim() && order.dietaryNotes.trim().toLowerCase() !== "none" ? [`Dietary requirements: ${order.dietaryNotes.trim()}`] : [];
      const total = orderTotal(order, courses);
      return `${index + 1}. ${order.guestName}\n${[...choices, ...dietary, ...(total ? [`Estimated item total: ${formatMoney(total)}`] : [])].join("\n")}`.trim();
    });
    return `${event.partyName}\n${event.venueName}\n${MEAL_TYPE_LABELS[event.mealType]} on ${formatDate(event.eventDate)}\n${orders.length} guest ${orders.length === 1 ? "order" : "orders"}${estimatedTotal ? `\nEstimated party total: ${formatMoney(estimatedTotal)}` : ""}\n\n${guestLines.join("\n\n")}`;
  }

  function downloadVenueCsv() {
    if (!event) return;
    const totals: Array<Array<string | number>> = [["COURSE TOTALS"], ["Course", "Choice", "Quantity"]];
    const courses = eventCourses(event);
    for (const course of courses) {
      const details = COURSE_DETAILS[course];
      const counts = new Map<string, number>();
      for (const order of orders) for (const value of splitChoiceItems(order[details.orderField])) counts.set(value, (counts.get(value) ?? 0) + 1);
      for (const [choice, quantity] of counts) totals.push([details.label, choice, quantity]);
    }
    const rows: Array<Array<string | number>> = [["TABLECHOICE VENUE PRE-ORDER"], ["Venue", event.venueName], ["Address", event.venueAddress ?? ""], ["Party", event.partyName], ["Reservation meal", MEAL_TYPE_LABELS[event.mealType]], ["Meal date", formatDate(event.eventDate)], ["Guests", orders.length], ...(estimatedTotal ? [["Estimated menu total", formatMoney(estimatedTotal)]] : []), [], ...totals, [], ["GUEST ORDERS"], ["Guest", "Email", ...courses.map((course) => COURSE_DETAILS[course].label), "Dietary requirements", "Estimated total"], ...orders.map((order) => [order.guestName, order.guestEmail ?? "", ...courses.map((course) => venueChoiceText(order[COURSE_DETAILS[course].orderField])), order.dietaryNotes.trim().toLowerCase() === "none" ? "" : order.dietaryNotes, orderTotal(order, courses) ? formatMoney(orderTotal(order, courses)) : ""])];
    const blob = new Blob([rows.map((row) => row.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a"); link.href = URL.createObjectURL(blob); link.download = `${event.partyName.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-${event.eventDate}-venue-order.csv`; link.click(); URL.revokeObjectURL(link.href);
  }

  async function copySummary() {
    await navigator.clipboard.writeText(venueOrderText()); setMessage({ type: "success", text: "The venue-ready order list has been copied. None selections were left out." });
  }

  async function copyShareLink() {
    if (!event) return;
    await navigator.clipboard.writeText(shareUrl(event));
    setMessage({ type: "success", text: "Guest link copied. Anyone with access to the site can open it directly." });
  }

  async function shareInvite(guestName = "") {
    if (!event) return;
    await shareOrCopy(`${event.partyName} meal choice`, invitationText(event, guestName), () => setMessage({ type: "success", text: "The invitation was copied. Paste it into any messaging app." }));
  }

  async function shareReminder() {
    if (!event) return;
    const responded = new Set(orders.map((order) => order.guestName.toLowerCase()));
    const pending = event.invitedGuests.filter((guest) => !responded.has(guest.toLowerCase()));
    const pendingText = pending.length ? `Still waiting for: ${pending.join(", ")}\n\n` : "";
    await shareOrCopy(`${event.partyName} reminder`, `${pendingText}Please choose your meal for ${event.partyName}.\n${shareUrl(event)}`, () => setMessage({ type: "success", text: "The reminder was copied. Paste it into your messaging app." }));
  }

  function emailRestaurant() {
    if (!event) return;
    const subject = `${event.partyName} meal selections - ${formatDate(event.eventDate)}`;
    const greeting = `Hi,\n\nI’m confirming the meal selections for our ${MEAL_TYPE_LABELS[event.mealType].toLowerCase()} booking on ${formatDate(event.eventDate)}.\n\n`;
    window.location.href = `mailto:${encodeURIComponent(event.restaurantEmail ?? "")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(`${greeting}${venueOrderText()}\n\nThank you.`)}`;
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
      const detected = cleanMenuOptions(data.options);
      setCreate((current) => ({ ...current, menuUrl: actualMenuUrl, menus: [...new Map(discoveredMenus.map((menu) => [menu.url, menu])).values()], ...detected }));
      const detectedCount = Object.values(detected).reduce((sum, items) => sum + items.length, 0);
      setMessage({ type: "success", text: `${discoveredMenus.length} ${discoveredMenus.length === 1 ? "menu was" : "menus were"} found${detectedCount ? ` with ${detectedCount} detected choices` : ""}. Guests can switch between every attached menu.` });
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
      const detected = cleanMenuOptions(data.options);
      setCreate((current) => {
        const merged = mergeClientMenuOptions({ starters: current.starters, mains: current.mains, desserts: current.desserts, hotDrinks: current.hotDrinks }, detected);
        return { ...current, menuUrl: current.menus.length ? current.menuUrl : documentUrl, menus: [...new Map([...current.menus, attached].map((menu) => [menu.url, menu])).values()], ...merged };
      });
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
    setCreate((current) => ({ ...current, venueName: venue.name, venueAddress: venue.address, osmPlaceId: venue.placeId, menuUrl: venue.menuUrl || website || "", menus: [], starters: [], mains: [], desserts: [], hotDrinks: [] }));
    setVenues([]); setVenueSearched(false); setVenueProvider(null);
    setMessage(detailError
      ? { type: "error", text: `${venue.name} was selected. ${detailError}` }
      : { type: "success", text: website || venue.menuUrl ? `${venue.name} selected. Its website is ready for menu reading.` : `${venue.name} selected. Paste its official menu link below if needed.` });
    setLoading(false);
  }

  async function saveEvent(eventSubmit: React.FormEvent) {
    eventSubmit.preventDefault(); setLoading(true); setMessage(null);
    try {
      const isEditing = mode === "edit";
      const payload = { ...create, id: isEditing ? editingEventId : undefined, invitedGuests: invitedGuestNames(create.invitedGuestsText) };
      const data = await readJson(fetch("/api/events", { method: isEditing ? "PATCH" : "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) }));
      const savedEvent = data.event as MenuEvent;
      setPartyName(savedEvent.partyName); setEventDate(savedEvent.eventDate); if (create.accessCode) setAccessCode(create.accessCode); setCreate(defaultCreate); setMode("responses"); setEditingEventId(""); setEvent(savedEvent); if (!isEditing) setOrders([]);
      setOwnedEvents((current) => isEditing ? current.map((item) => item.id === savedEvent.id ? savedEvent : item) : [savedEvent, ...current]);
      setMessage({ type: "success", text: isEditing ? "Event updated. Guest links now use the latest details." : "Event created. Share the invitation below; keep the organiser code private as a backup." });
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Could not save the event." });
    } finally { setLoading(false); }
  }

  function beginEdit(item: MenuEvent) {
    setEditingEventId(item.id);
    setCreate({ venueName: item.venueName, venueAddress: item.venueAddress ?? "", osmPlaceId: item.osmPlaceId ?? "", partyName: item.partyName, eventDate: item.eventDate, responseDeadline: item.responseDeadline ?? "", menuUrl: item.menuUrl ?? "", menus: item.menus, mealType: item.mealType, accessCode: "", brandColor: item.brandColor, logoUrl: item.logoUrl ?? "", enabledCourses: eventCourses(item), invitedGuestsText: item.invitedGuests.join("\n"), restaurantEmail: item.restaurantEmail ?? "", starters: item.starters, mains: item.mains, desserts: item.desserts, hotDrinks: item.hotDrinks });
    setVenueQuery(item.venueName); setMode("edit"); setMessage(null);
  }

  async function deleteEvent(item: MenuEvent) {
    if (!window.confirm(`Permanently delete ${item.partyName} and all of its guest responses? This cannot be undone.`)) return;
    setLoading(true); setMessage(null);
    try {
      await readJson(fetch("/api/events", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: item.id }) }));
      setOwnedEvents((current) => current.filter((owned) => owned.id !== item.id));
      if (event?.id === item.id) { setEvent(null); setOrders([]); }
      setMessage({ type: "success", text: `${item.partyName} and its responses were permanently deleted.` });
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Could not delete the event." });
    } finally { setLoading(false); }
  }

  async function signOut() {
    setLoading(true);
    try { await readJson(fetch("/api/auth", { method: "DELETE" })); } catch { /* The page reload still clears stale UI state. */ }
    window.location.assign("/?view=organizer");
  }

  if ((mode === "create" || mode === "edit") && !organizerUser) {
    return <AccountAccess onBack={() => setMode("responses")} />;
  }

  if (mode === "create" || mode === "edit") {
    const isEditing = mode === "edit";
    return (
      <section className="panel organizer-panel">
        <div className="panel-heading between">
          <div className="heading-cluster"><div className="icon-tile">{isEditing ? <Pencil size={22} /> : <Plus size={22} />}</div><div><p className="eyebrow">Organiser setup</p><h2>{isEditing ? "Edit event" : "Create an event"}</h2></div></div>
          <Button variant="outline" onClick={() => { setMode("responses"); setEditingEventId(""); setCreate(defaultCreate); setMessage(null); }}>Cancel</Button>
        </div>
        <div className="account-strip"><UserRound size={17} /><span>{isEditing ? "Editing" : "Creating"} as <strong>{organizerUser?.displayName}</strong></span></div>
        <form className="create-form" onSubmit={saveEvent} autoComplete="off" data-form-type="other">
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
          <div className="field-stack full-span"><Label htmlFor="restaurant-email">Restaurant email <span>— optional</span></Label><Input id="restaurant-email" name="restaurantContactEmail" type="email" value={create.restaurantEmail} onChange={(e) => setCreate({ ...create, restaurantEmail: e.target.value })} placeholder="For the Send to restaurant button" autoComplete="off" data-form-type="other" /><p className="field-help">You can leave this blank and choose the address in your email app later.</p></div>
          <div className="field-stack"><Label htmlFor="create-date">Meal date</Label><Input id="create-date" type="date" min={today} value={create.eventDate} onChange={(e) => setCreate({ ...create, eventDate: e.target.value })} required /></div>
          <div className="field-stack"><Label htmlFor="create-deadline">Choice deadline</Label><Input id="create-deadline" type="date" min={today} value={create.responseDeadline} max={create.eventDate || undefined} onChange={(e) => setCreate({ ...create, responseDeadline: e.target.value })} /><p className="field-help">After this date, guests are asked to contact you.</p></div>
          <div className="field-stack"><Label htmlFor="create-code">Backup organiser code</Label><Input id="create-code" name="eventBackupAccessCode" type="text" className="code-input" value={create.accessCode} onChange={(e) => setCreate({ ...create, accessCode: e.target.value })} placeholder={isEditing ? "Leave blank to keep current code" : "At least 6 characters"} autoComplete="off" data-form-type="other" data-1p-ignore="true" data-lpignore="true" required={!isEditing} /><p className="field-help">{isEditing ? "Only enter a new code if you want to replace the current one." : "Keep this private. It is only a backup for opening responses."}</p></div>
          <div className="field-stack"><Label htmlFor="brand-colour">Restaurant colour</Label><div className="colour-field"><Input id="brand-colour" type="color" value={create.brandColor} onChange={(e) => setCreate({ ...create, brandColor: e.target.value })} /><span>{create.brandColor}</span></div></div>
          <div className="field-stack full-span"><Label htmlFor="invited-guests">Invited guest names <span>— optional</span></Label><Textarea id="invited-guests" value={create.invitedGuestsText} onChange={(e) => setCreate({ ...create, invitedGuestsText: e.target.value })} placeholder={'Tom\nJake\nSophie'} rows={5} maxLength={4000} /><p className="field-help">Put one name per line. TableChoice will create a personalised link for each person and show who still needs to respond.</p></div>
          <div className="field-stack full-span"><Label htmlFor="logo-url">Restaurant logo link <span>— optional</span></Label><Input id="logo-url" type="url" value={create.logoUrl} onChange={(e) => setCreate({ ...create, logoUrl: e.target.value })} placeholder="https://restaurant.co.uk/logo.png" /></div>
          <div className="field-stack full-span"><Label htmlFor="menu-url">Restaurant website or menu link</Label><div className="inline-action"><Input id="menu-url" name="eventMenuUrl" type="url" value={create.menuUrl} onChange={(e) => setCreate({ ...create, menuUrl: e.target.value, menus: [], starters: [], mains: [], desserts: [], hotDrinks: [] })} placeholder="https://restaurant.com/menu" autoComplete="url" required /><Button type="button" variant="outline" onClick={importMenu} disabled={loading || !create.menuUrl}><Link2 /> Find all menus</Button></div><p className="field-help">TableChoice checks the restaurant website for food, drinks, dessert, breakfast, lunch and dinner menus.</p></div>
          {create.menus.length > 0 && <div className="attached-menus full-span"><div className="attached-menus-heading"><div><strong>{create.menus.length} {create.menus.length === 1 ? "menu" : "menus"} attached</strong><span>Check each label and type. Guests can still switch menus themselves.</span></div></div>{create.menus.map((menu, index) => <div className="attached-menu-row" key={`${menu.url}-${index}`}><FileText size={18} /><div><Input aria-label={`Menu ${index + 1} label`} value={menu.label} onChange={(e) => setCreate((current) => ({ ...current, menus: current.menus.map((item, itemIndex) => itemIndex === index ? { ...item, label: e.target.value } : item) }))} maxLength={80} /><a href={menu.url} target="_blank" rel="noreferrer">Preview <ExternalLink size={13} /></a></div><select aria-label={`Menu ${index + 1} type`} className="native-select compact" value={menu.kind} onChange={(e) => setCreate((current) => ({ ...current, menus: current.menus.map((item, itemIndex) => itemIndex === index ? { ...item, kind: e.target.value as MenuKind } : item) }))}>{(Object.keys(MENU_KIND_LABELS) as MenuKind[]).map((kind) => <option value={kind} key={kind}>{MENU_KIND_LABELS[kind]}</option>)}</select><button type="button" className="remove-menu" onClick={() => setCreate((current) => { const menus = current.menus.filter((_, itemIndex) => itemIndex !== index); return menus.length ? { ...current, menus, menuUrl: menus[0]?.url ?? "" } : { ...current, menus: [], menuUrl: "", starters: [], mains: [], desserts: [], hotDrinks: [] }; })}>Remove</button></div>)}</div>}
          <div className="menu-upload full-span">
            <div className="upload-copy"><Upload size={20} /><div><strong>Or attach a PDF or image menu</strong><span>Guests will see the exact uploaded file. Maximum size: 6 MB.</span></div></div>
            <Input id="menu-file" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => readUploadedMenu(e.target.files?.[0])} disabled={loading} />
            <Label htmlFor="menu-file" className="upload-button"><FileText size={17} />Choose menu file</Label>
            {menuProgress && <p className="menu-progress"><LoaderCircle className="spin" size={16} />{menuProgress}</p>}
          </div>
          <fieldset className="course-selector full-span"><legend>Choice sections</legend><p>All sections are included by default. Untick anything the restaurant or event does not need.</p><div>{ALL_COURSES.map((course) => { const inputId = `course-${course}`; const checked = create.enabledCourses.includes(course); return <label htmlFor={inputId} key={course} className={checked ? "selected" : ""}><Checkbox id={inputId} type="button" checked={checked} onCheckedChange={(next) => setCreate((current) => ({ ...current, enabledCourses: next === true ? [...current.enabledCourses, course].filter((value, index, values) => values.indexOf(value) === index) : current.enabledCourses.filter((value) => value !== course) }))} /><span><strong>{COURSE_DETAILS[course].label}</strong><small>{checked ? "Guests will be asked for this choice" : "Removed from the guest form"}</small></span></label>; })}</div></fieldset>
          <div className="full-span"><StatusMessage message={message} /></div>
          <Button className="primary-button full-span" type="submit" disabled={loading || !create.mealType || create.menus.length === 0 || create.enabledCourses.length === 0}>{loading ? <LoaderCircle className="spin" /> : isEditing ? <Pencil /> : <Plus />}{isEditing ? "Save event changes" : "Create event and guest links"}</Button>
        </form>
      </section>
    );
  }

  const emailCount = new Set(orders.map((order) => order.guestEmail).filter(Boolean)).size;
  const respondedNames = new Set(orders.map((order) => order.guestName.toLowerCase()));
  const pendingGuests = event?.invitedGuests.filter((guest) => !respondedNames.has(guest.toLowerCase())) ?? [];
  const expectedGuestCount = event?.invitedGuests.length ?? 0;
  const responseProgress = expectedGuestCount ? Math.min(100, Math.round((orders.length / expectedGuestCount) * 100)) : 0;
  return (
    <section className="panel organizer-panel">
      <div className="panel-heading between">
        <div className="heading-cluster"><div className="icon-tile"><ClipboardCheck size={22} /></div><div><p className="eyebrow">Organiser area</p><h2>Party responses</h2></div></div>
        <Button variant="outline" onClick={() => { setMode("create"); setMessage(null); }}><Plus /> Create event</Button>
      </div>
      {organizerUser ? <div className="account-strip"><UserRound size={17} /><span>Signed in as <strong>{organizerUser.displayName}</strong></span><div className="account-strip-actions"><a href="/account">Account & data</a><button type="button" onClick={signOut}>Sign out</button></div></div> : <div className="account-strip"><UserRound size={17} /><span>Sign in to keep all your events together.</span><button type="button" onClick={() => setMode("create")}>Sign in</button></div>}
      {ownedEvents.length > 0 && <div className="owned-events"><p className="eyebrow">Your events</p><div>{ownedEvents.slice(0, 12).map((item) => <article key={item.id} className={event?.id === item.id ? "active" : ""}><button className="owned-event-main" onClick={() => loadResponses(item.id)}><strong>{item.partyName}</strong><span>{item.venueName} · {formatDate(item.eventDate)}</span></button><div className="owned-event-actions"><button type="button" aria-label={`Edit ${item.partyName}`} onClick={() => beginEdit(item)}><Pencil size={15} /></button><button type="button" className="danger" aria-label={`Delete ${item.partyName}`} onClick={() => void deleteEvent(item)}><Trash2 size={15} /></button></div></article>)}</div></div>}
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
        <div className="share-card no-print"><div><Share2 size={19} /><span><strong>Invite guests</strong><small>Share through WhatsApp, Messages, email or any app on the device.</small></span></div><div className="share-actions"><Button onClick={() => void shareInvite()}><Share2 />Share invite</Button><Button variant="outline" onClick={copyShareLink}><Copy />Copy link</Button><Button variant="outline" onClick={() => setShowInviteLinks((value) => !value)}><QrCode />Links & QR</Button></div></div>
        {showInviteLinks && <section className="invite-links-panel no-print"><div className="invite-qr"><EventQrCode event={event} /><div><h3>Event QR code</h3><p>Guests can scan this code to open the event without searching.</p><Button variant="outline" onClick={() => void shareInvite()}><Share2 />Share general invite</Button></div></div>{event.invitedGuests.length > 0 ? <div className="personal-links"><div><h3>Personalised guest links</h3><p>Each link opens with that guest’s name ready.</p></div>{event.invitedGuests.map((guest) => <div className="personal-link-row" key={guest}><span>{respondedNames.has(guest.toLowerCase()) ? <Check size={16} /> : <span className="pending-dot" />}{guest}</span><Button variant="outline" onClick={() => void shareInvite(guest)}><Share2 />Share</Button></div>)}</div> : <p className="invite-empty">Edit this event and add guest names to generate individual links and track who is still waiting.</p>}</section>}
        <div className="response-toolbar"><div><p className="eyebrow">{event.venueName} · {formatDate(event.eventDate)}</p><h3>{orders.length} {orders.length === 1 ? "response" : "responses"}</h3>{event.responseDeadline && <p className="deadline-note">Choice deadline: {formatDate(event.responseDeadline)}</p>}<p className="retention-note">For privacy, this event and its responses will be deleted on {deletionDate(event.eventDate)}. You can delete them sooner at any time.</p></div><div className="toolbar-actions no-print"><Button onClick={() => setShowRestaurantHandoff((value) => !value)} disabled={!orders.length}><Send />Send to restaurant</Button><Button variant="outline" onClick={() => beginEdit(event)}><Pencil />Edit event</Button><Button variant="outline" className="danger-button" onClick={() => void deleteEvent(event)}><Trash2 />Delete</Button></div></div>
        <section className="event-progress no-print"><div className="progress-heading"><div><p className="eyebrow">Event progress</p><h3>{expectedGuestCount ? `${orders.length} / ${expectedGuestCount} guests have ordered` : `${orders.length} guest ${orders.length === 1 ? "has" : "have"} ordered`}</h3></div>{expectedGuestCount > 0 && <strong>{responseProgress}%</strong>}</div>{expectedGuestCount > 0 ? <><div className="event-progress-track"><span style={{ width: `${responseProgress}%` }} /></div><div className="guest-progress-list">{event.invitedGuests.map((guest) => <span key={guest} className={respondedNames.has(guest.toLowerCase()) ? "done" : "pending"}>{respondedNames.has(guest.toLowerCase()) ? <Check size={14} /> : <span />} {guest}</span>)}</div>{pendingGuests.length > 0 && <Button variant="outline" onClick={() => void shareReminder()}><Share2 />Share reminder for {pendingGuests.length}</Button>}</> : <p>Add invited guest names while editing this event to see a completion percentage and who still needs to respond.</p>}</section>
        {showRestaurantHandoff && <section className="restaurant-handoff no-print"><div><p className="eyebrow">Restaurant handoff</p><h3>How would you like to send the final order?</h3></div><div className="handoff-actions"><Button onClick={emailRestaurant} disabled={!orders.length}><Mail />Email restaurant</Button><Button variant="outline" onClick={copySummary} disabled={!orders.length}><Copy />Copy order</Button><Button variant="outline" onClick={() => window.print()} disabled={!orders.length}><Printer />Download PDF</Button><Button variant="outline" onClick={() => setShowRestaurantHandoff(false)}><X />Close</Button></div><p>{event.restaurantEmail ? `Email will be addressed to ${event.restaurantEmail}.` : "Your email app will ask you to add the restaurant’s address."}</p></section>}
        <div className="venue-export-toolbar no-print"><Button variant="outline" onClick={copySummary} disabled={!orders.length}><Copy />Copy list</Button><Button variant="outline" onClick={emailReminder} disabled={!orders.length}><Mail />Email submitted guests ({emailCount})</Button><Button variant="outline" onClick={() => window.print()} disabled={!orders.length}><Printer />Print / PDF</Button><Button variant="outline" onClick={() => setShowPhoneOrder(true)} disabled={!orders.length}><Smartphone />Show on phone</Button><Button onClick={downloadVenueCsv} disabled={!orders.length}><Download />Venue CSV</Button></div>
        {estimatedTotal > 0 && <div className="cost-summary"><span>Estimated menu total</span><strong>{formatMoney(estimatedTotal)}</strong><small>Calculated only from prices included in guests’ typed choices. Confirm GST, surcharges and final pricing with the venue.</small></div>}
        {orders.length ? <><div className="summary-chips">{courseTotals.slice(0, 16).map(([choice, count]) => <span key={choice}><strong>{count}×</strong> {choice}</span>)}</div><div className="orders-table-wrap"><table className="orders-table"><thead><tr><th>Guest</th><th>Email</th>{eventCourses(event).map((course) => <th key={course}>{COURSE_DETAILS[course].label}</th>)}<th>Dietary requirements</th><th>Est. total</th></tr></thead><tbody>{orders.map((order) => <tr key={order.id}><td><strong>{order.guestName}</strong></td><td>{order.guestEmail ?? "—"}</td>{eventCourses(event).map((course) => { const value = order[COURSE_DETAILS[course].orderField]; return <td key={course} className="multi-choice-cell"><span className={isNoChoice(value) ? "choice-none" : ""}>{value}</span></td>; })}<td><span className={order.dietaryNotes.trim().toLowerCase() === "none" ? "choice-none" : ""}>{order.dietaryNotes || "None"}</span></td><td>{orderTotal(order, eventCourses(event)) ? formatMoney(orderTotal(order, eventCourses(event))) : "—"}</td></tr>)}</tbody></table></div></> : <div className="empty-state"><Users size={28} /><h3>No responses yet</h3><p>Share the invitation above. Choices will appear here as people submit them.</p></div>}
        {showPhoneOrder && orders.length > 0 && <div className="phone-order-overlay no-print" role="dialog" aria-modal="true" aria-label="Order ready to show on phone"><div className="phone-order-sheet"><button type="button" className="phone-order-close" onClick={() => setShowPhoneOrder(false)} aria-label="Close phone order"><X /></button><p className="eyebrow">Ready for the venue</p><h2>{event.partyName}</h2><pre>{venueOrderText()}</pre><div><Button onClick={emailRestaurant}><Mail />Email restaurant</Button><Button variant="outline" onClick={copySummary}><Copy />Copy</Button></div></div></div>}
      </div>}
    </section>
  );
}

export function TableChoiceApp({ organizerUser, defaultTab, today, startInCreate, showPublicIntro }: { organizerUser: OrganizerUser; defaultTab: "guest" | "organizer"; today: string; startInCreate: boolean; showPublicIntro: boolean }) {
  const [activeTab, setActiveTab] = useState<"guest" | "organizer">(defaultTab);
  const [guestMealActive, setGuestMealActive] = useState(false);
  const mealFocus = activeTab === "guest" && guestMealActive;

  return <main className="app-shell">
    <header className="topbar">
      <a className="app-brand" href="/"><div className="brand-mark"><ChefHat size={21} /></div><span>TableChoice</span><p>Group meal pre-orders, sorted.</p></a>
      <nav aria-label="Main navigation"><a href="/how-it-works">How it works</a><a href="/pricing">Pricing</a><a href="/support">Support</a></nav>
    </header>
    <div className={`page-grid${mealFocus ? " meal-focus" : ""}`}>
      {!mealFocus && <aside className="story-panel"><div className="story-image" role="img" aria-label="An inviting historic pub dining room" /><div className="story-overlay" /><div className="story-copy"><p className="eyebrow light">One link. Every choice.</p><h1>No more chasing everyone’s dinner order.</h1><p>Guests choose for themselves. Organisers get one clean list ready to send to the venue.</p><div className="story-points"><span><Check /> Personal links, QR codes and progress</span><span><Check /> Every restaurant menu stays visible while choosing</span><span><Check /> Venue-ready email, CSV and PDF exports</span></div></div></aside>}
      <div className="workspace" id="tablechoice-app">
        {showPublicIntro && <section className="home-intro"><p className="eyebrow">Plan once. Everyone orders themselves.</p><h2>Turn a restaurant menu into one organised group order.</h2><p>Attach the menus, share one link and let every guest enter their own choices. No guest account and no card required during the beta.</p><div><a className="home-intro-primary" href="/?view=organizer&create=1"><Plus size={17} />Create a free event</a><a href="/how-it-works">See how it works <ChevronRight size={16} /></a></div></section>}
        <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as "guest" | "organizer")} className="app-tabs"><TabsList className="tab-list"><TabsTrigger value="guest">Choose my meal</TabsTrigger><TabsTrigger value="organizer">I’m the organiser</TabsTrigger></TabsList><TabsContent value="guest"><GuestFlow onMealFlowChange={setGuestMealActive} /></TabsContent><TabsContent value="organizer"><OrganizerFlow organizerUser={organizerUser} today={today} startInCreate={startInCreate} /></TabsContent></Tabs>
        {showPublicIntro && <section className="home-how"><div><p className="eyebrow">How it works</p><h2>From menu to venue in four clear steps</h2></div><div className="home-how-grid"><article><span>1</span><strong>Choose the restaurant</strong><p>Find the venue and attach its website, PDFs or image menus.</p></article><article><span>2</span><strong>Share the event</strong><p>Send one link, personal links or a QR code to the group.</p></article><article><span>3</span><strong>Collect every choice</strong><p>Guests review the real menus and save each required course.</p></article><article><span>4</span><strong>Send one clean list</strong><p>Email, print or export the completed order for the venue.</p></article></div></section>}
        <footer><div><span>Version 6.5 · Built for group bookings</span><span>Restaurant search uses Google Places when connected, with <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> fallback · Confirm menu details with the venue</span></div><nav aria-label="Legal and support"><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/pricing">Pricing & refunds</a><a href="/support">Support</a></nav></footer>
      </div>
    </div>
  </main>;
}
