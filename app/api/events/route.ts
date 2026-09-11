import { and, desc, eq } from "drizzle-orm";
import { ensureDatabase, getDb } from "../../../db";
import { events } from "../../../db/schema";
import { generateSalt, hashAccessCode, MEAL_TYPES, MENU_KINDS, normalizeKey, publicEvent, type EventMenu, type MealType, type MenuCourseKey, type MenuKind } from "../../../lib/events";
import { normalizeMenuItem, type MenuItem } from "../../../lib/menu";
import { getAccountUser, sameOriginRequest } from "../../account-auth";

type CreateEventPayload = { partyName?: string; eventDate?: string; venueName?: string; venueAddress?: string; osmPlaceId?: string; menuUrl?: string; menus?: unknown; mealType?: unknown; responseDeadline?: string; brandColor?: string; logoUrl?: string; accessCode?: string; enabledCourses?: unknown; starters?: unknown[]; mains?: unknown[]; desserts?: unknown[]; hotDrinks?: unknown[] };

function cleanOptions(values: unknown, noChoice?: string) {
  const cleaned = Array.isArray(values) ? values.map(normalizeMenuItem).filter((item): item is MenuItem => Boolean(item)).slice(0, 80) : [];
  if (!noChoice || cleaned.some((item) => item.name === noChoice)) return cleaned;
  return [{ name: noChoice }, ...cleaned].slice(0, 80);
}

const ALL_COURSES: MenuCourseKey[] = ["starter", "main", "dessert", "hotDrink"];

function enabledCourses(value: unknown) {
  if (!Array.isArray(value)) return new Set(ALL_COURSES);
  return new Set(value.filter((course): course is MenuCourseKey => typeof course === "string" && ALL_COURSES.includes(course as MenuCourseKey)));
}

function storedCourse(enabled: Set<MenuCourseKey>, key: MenuCourseKey, values: unknown, fallback: string) {
  if (!enabled.has(key)) return "[]";
  const cleaned = cleanOptions(values);
  return JSON.stringify(cleaned.length ? cleaned : [{ name: fallback }]);
}

function cleanMenus(value: unknown, fallbackUrl: string | undefined): EventMenu[] {
  const menus = Array.isArray(value) ? value.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const source = entry as Record<string, unknown>;
    if (typeof source.url !== "string") return [];
    let parsed: URL;
    try { parsed = new URL(source.url.trim()); } catch { return []; }
    if (!/^https?:$/.test(parsed.protocol)) return [];
    const kind: MenuKind = MENU_KINDS.includes(source.kind as MenuKind) ? source.kind as MenuKind : "food";
    const label = typeof source.label === "string" && source.label.trim() ? source.label.trim().slice(0, 80) : "Restaurant menu";
    return [{ label, kind, url: parsed.toString().slice(0, 500) }];
  }) : [];
  if (!menus.length && fallbackUrl) {
    try {
      const parsed = new URL(fallbackUrl.trim());
      if (/^https?:$/.test(parsed.protocol)) menus.push({ label: "Restaurant menu", kind: "food", url: parsed.toString().slice(0, 500) });
    } catch { /* Validation below reports the missing menu. */ }
  }
  return [...new Map(menus.map((menu) => [menu.url, menu])).values()].slice(0, 12);
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const id = url.searchParams.get("id")?.trim() ?? "";
  const mine = url.searchParams.get("mine") === "1";
  const party = url.searchParams.get("party")?.trim() ?? "";
  const date = url.searchParams.get("date")?.trim() ?? "";
  if (mine) {
    const user = await getAccountUser();
    if (!user) return Response.json({ error: "Sign in to see your events." }, { status: 401 });
    try {
      await ensureDatabase();
      const db = getDb();
      const rows = await db.select().from(events).where(eq(events.organizerUserId, user.id)).orderBy(desc(events.eventDate)).limit(40);
      return Response.json({ events: rows.map(publicEvent) });
    } catch {
      return Response.json({ error: "Your events are temporarily unavailable." }, { status: 503 });
    }
  }
  if (id) {
    try {
      await ensureDatabase();
      const db = getDb();
      const [event] = await db.select().from(events).where(eq(events.id, id)).limit(1);
      if (!event) return Response.json({ error: "That event link is no longer available." }, { status: 404 });
      return Response.json({ event: publicEvent(event) });
    } catch {
      return Response.json({ error: "This event is temporarily unavailable. Please try again." }, { status: 503 });
    }
  }
  if (!party || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return Response.json({ error: "Enter a party name and date." }, { status: 400 });
  try {
    await ensureDatabase();
    const db = getDb();
    const [event] = await db.select().from(events).where(and(eq(events.partyKey, normalizeKey(party)), eq(events.eventDate, date))).limit(1);
    if (!event) return Response.json({ error: "We couldn't find that party. Check the name and date with your organiser." }, { status: 404 });
    return Response.json({ event: publicEvent(event) });
  } catch {
    return Response.json({ error: "Party lookup is temporarily unavailable. Please try again." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  if (!sameOriginRequest(request)) return Response.json({ error: "That request was blocked. Refresh the page and try again." }, { status: 403 });
  try {
    const user = await getAccountUser();
    if (!user) return Response.json({ error: "Sign in to create an event." }, { status: 401 });
    const payload = (await request.json()) as CreateEventPayload;
    const partyName = payload.partyName?.trim().slice(0, 80) ?? "";
    const eventDate = payload.eventDate?.trim() ?? "";
    const venueName = payload.venueName?.trim().slice(0, 100) ?? "";
    const accessCode = payload.accessCode?.trim() ?? "";
    const courses = enabledCourses(payload.enabledCourses);
    const mealType = typeof payload.mealType === "string" && MEAL_TYPES.includes(payload.mealType as MealType) ? payload.mealType as MealType : null;
    const menuLinks = cleanMenus(payload.menus, payload.menuUrl);

    if (!partyName || !venueName || !/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) return Response.json({ error: "Party, venue and a valid date are required." }, { status: 400 });
    const today = new Date().toISOString().slice(0, 10);
    if (eventDate < today) return Response.json({ error: "Choose today or a future meal date." }, { status: 400 });
    if (accessCode.length < 6) return Response.json({ error: "Use an organiser code with at least 6 characters." }, { status: 400 });
    if (!courses.size) return Response.json({ error: "Keep at least one choice section for guests." }, { status: 400 });
    if (!mealType) return Response.json({ error: "Choose what type of meal the reservation is for." }, { status: 400 });
    if (!menuLinks.length) return Response.json({ error: "Attach at least one restaurant menu or add its menu link." }, { status: 400 });

    const responseDeadline = payload.responseDeadline?.trim() || null;
    if (responseDeadline && (!/^\d{4}-\d{2}-\d{2}$/.test(responseDeadline) || responseDeadline < today || responseDeadline > eventDate)) return Response.json({ error: "The response deadline must be between today and the meal date." }, { status: 400 });
    const brandColor = /^#[0-9a-f]{6}$/i.test(payload.brandColor ?? "") ? payload.brandColor! : "#173f32";

    const menuUrl = menuLinks[0].url;
    let logoUrl: string | null = null;
    if (payload.logoUrl?.trim()) {
      const parsed = new URL(payload.logoUrl.trim());
      if (!/^https?:$/.test(parsed.protocol)) return Response.json({ error: "The logo link must start with http:// or https://." }, { status: 400 });
      logoUrl = parsed.toString().slice(0, 500);
    }

    const salt = generateSalt();
    const row = { id: crypto.randomUUID(), partyName, partyKey: normalizeKey(partyName), eventDate, venueName, venueAddress: payload.venueAddress?.trim().slice(0, 300) || null, osmPlaceId: payload.osmPlaceId?.trim().slice(0, 80) || null, menuUrl, menuLinks: JSON.stringify(menuLinks), mealType, responseDeadline, organizerUserId: user.id, organizerEmail: user.email, brandColor, logoUrl, starters: storedCourse(courses, "starter", payload.starters, "Enabled"), mains: storedCourse(courses, "main", payload.mains, "Enabled"), desserts: storedCourse(courses, "dessert", payload.desserts, "Enabled"), hotDrinks: storedCourse(courses, "hotDrink", payload.hotDrinks, "Enabled"), accessSalt: salt, accessHash: await hashAccessCode(accessCode, salt), createdAt: Date.now() };
    await ensureDatabase();
    const db = getDb();
    await db.insert(events).values(row);
    return Response.json({ event: publicEvent(row) }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("UNIQUE") || message.includes("unique")) return Response.json({ error: "An event already exists for that party name and date." }, { status: 409 });
    return Response.json({ error: "The event could not be created. Please try again." }, { status: 500 });
  }
}
