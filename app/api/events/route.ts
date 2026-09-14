import { and, desc, eq } from "drizzle-orm";
import { ensureDatabase, getDb, getRawDb } from "../../../db";
import { events } from "../../../db/schema";
import { generateSalt, guestEvent, hashAccessCode, MEAL_TYPES, MENU_KINDS, normalizeKey, publicEvent, type EventMenu, type MealType, type MenuCourseKey, type MenuKind } from "../../../lib/events";
import { normalizeMenuItem, type MenuItem } from "../../../lib/menu";
import { getAccountUser, requestBodyTooLarge, sameOriginRequest, sameSiteReadRequest } from "../../account-auth";
import { deleteEventData } from "../../../lib/data-lifecycle";

type CreateEventPayload = { id?: string; partyName?: string; eventDate?: string; venueName?: string; venueAddress?: string; osmPlaceId?: string; menuUrl?: string; menus?: unknown; mealType?: unknown; invitedGuests?: unknown; restaurantEmail?: string; responseDeadline?: string; brandColor?: string; logoUrl?: string; accessCode?: string; enabledCourses?: unknown; starters?: unknown[]; mains?: unknown[]; desserts?: unknown[]; hotDrinks?: unknown[] };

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

function cleanInvitedGuests(value: unknown) {
  if (!Array.isArray(value)) return [];
  const guests = value
    .filter((guest): guest is string => typeof guest === "string")
    .map((guest) => guest.replace(/\s+/g, " ").trim().slice(0, 80))
    .filter(Boolean);
  return [...new Map(guests.map((guest) => [normalizeKey(guest), guest])).values()].slice(0, 100);
}

function cleanRestaurantEmail(value: string | undefined) {
  const email = value?.trim().toLowerCase().slice(0, 160) || null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Enter a valid restaurant email address or leave it blank.");
  return email;
}

export async function GET(request: Request) {
  if (!sameSiteReadRequest(request)) return Response.json({ error: "That event request was blocked." }, { status: 403 });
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
      return Response.json({ event: guestEvent(event) });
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
    return Response.json({ event: guestEvent(event) });
  } catch {
    return Response.json({ error: "Party lookup is temporarily unavailable. Please try again." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  if (!sameOriginRequest(request)) return Response.json({ error: "That request was blocked. Refresh the page and try again." }, { status: 403 });
  if (requestBodyTooLarge(request, 128 * 1024)) return Response.json({ error: "That event request is too large." }, { status: 413 });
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
    const row = { id: crypto.randomUUID(), partyName, partyKey: normalizeKey(partyName), eventDate, venueName, venueAddress: payload.venueAddress?.trim().slice(0, 300) || null, osmPlaceId: payload.osmPlaceId?.trim().slice(0, 80) || null, menuUrl, menuLinks: JSON.stringify(menuLinks), mealType, invitedGuests: JSON.stringify(cleanInvitedGuests(payload.invitedGuests)), restaurantEmail: cleanRestaurantEmail(payload.restaurantEmail), responseDeadline, organizerUserId: user.id, organizerEmail: user.email, brandColor, logoUrl, starters: storedCourse(courses, "starter", payload.starters, "Enabled"), mains: storedCourse(courses, "main", payload.mains, "Enabled"), desserts: storedCourse(courses, "dessert", payload.desserts, "Enabled"), hotDrinks: storedCourse(courses, "hotDrink", payload.hotDrinks, "Enabled"), accessSalt: salt, accessHash: await hashAccessCode(accessCode, salt), createdAt: Date.now() };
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

export async function PATCH(request: Request) {
  if (!sameOriginRequest(request)) return Response.json({ error: "That request was blocked. Refresh the page and try again." }, { status: 403 });
  if (requestBodyTooLarge(request, 128 * 1024)) return Response.json({ error: "That event request is too large." }, { status: 413 });
  try {
    const user = await getAccountUser();
    if (!user) return Response.json({ error: "Sign in to edit an event." }, { status: 401 });
    const payload = (await request.json()) as CreateEventPayload;
    const id = payload.id?.trim() ?? "";
    await ensureDatabase();
    const db = getDb();
    const [existing] = await db.select().from(events).where(and(eq(events.id, id), eq(events.organizerUserId, user.id))).limit(1);
    if (!existing) return Response.json({ error: "That event was not found in your account." }, { status: 404 });

    const partyName = payload.partyName?.trim().slice(0, 80) ?? "";
    const eventDate = payload.eventDate?.trim() ?? "";
    const venueName = payload.venueName?.trim().slice(0, 100) ?? "";
    const courses = enabledCourses(payload.enabledCourses);
    const mealType = typeof payload.mealType === "string" && MEAL_TYPES.includes(payload.mealType as MealType) ? payload.mealType as MealType : null;
    const menuLinks = cleanMenus(payload.menus, payload.menuUrl);
    const today = new Date().toISOString().slice(0, 10);
    if (!partyName || !venueName || !/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) return Response.json({ error: "Party, venue and a valid date are required." }, { status: 400 });
    if (eventDate < today) return Response.json({ error: "Choose today or a future meal date." }, { status: 400 });
    if (!courses.size) return Response.json({ error: "Keep at least one choice section for guests." }, { status: 400 });
    if (!mealType) return Response.json({ error: "Choose what type of meal the reservation is for." }, { status: 400 });
    if (!menuLinks.length) return Response.json({ error: "Attach at least one restaurant menu or add its menu link." }, { status: 400 });
    const responseDeadline = payload.responseDeadline?.trim() || null;
    if (responseDeadline && (!/^\d{4}-\d{2}-\d{2}$/.test(responseDeadline) || responseDeadline < today || responseDeadline > eventDate)) return Response.json({ error: "The response deadline must be between today and the meal date." }, { status: 400 });
    const brandColor = /^#[0-9a-f]{6}$/i.test(payload.brandColor ?? "") ? payload.brandColor! : "#173f32";
    let logoUrl: string | null = null;
    if (payload.logoUrl?.trim()) {
      const parsed = new URL(payload.logoUrl.trim());
      if (!/^https?:$/.test(parsed.protocol)) return Response.json({ error: "The logo link must start with http:// or https://." }, { status: 400 });
      logoUrl = parsed.toString().slice(0, 500);
    }
    const update: Record<string, unknown> = {
      partyName,
      partyKey: normalizeKey(partyName),
      eventDate,
      venueName,
      venueAddress: payload.venueAddress?.trim().slice(0, 300) || null,
      osmPlaceId: payload.osmPlaceId?.trim().slice(0, 80) || null,
      menuUrl: menuLinks[0].url,
      menuLinks: JSON.stringify(menuLinks),
      mealType,
      invitedGuests: JSON.stringify(cleanInvitedGuests(payload.invitedGuests)),
      restaurantEmail: cleanRestaurantEmail(payload.restaurantEmail),
      responseDeadline,
      brandColor,
      logoUrl,
      starters: Array.isArray(payload.starters) ? storedCourse(courses, "starter", payload.starters, "Enabled") : courses.has("starter") ? (existing.starters === "[]" ? JSON.stringify([{ name: "Enabled" }]) : existing.starters) : "[]",
      mains: Array.isArray(payload.mains) ? storedCourse(courses, "main", payload.mains, "Enabled") : courses.has("main") ? (existing.mains === "[]" ? JSON.stringify([{ name: "Enabled" }]) : existing.mains) : "[]",
      desserts: Array.isArray(payload.desserts) ? storedCourse(courses, "dessert", payload.desserts, "Enabled") : courses.has("dessert") ? (existing.desserts === "[]" ? JSON.stringify([{ name: "Enabled" }]) : existing.desserts) : "[]",
      hotDrinks: Array.isArray(payload.hotDrinks) ? storedCourse(courses, "hotDrink", payload.hotDrinks, "Enabled") : courses.has("hotDrink") ? (existing.hotDrinks === "[]" ? JSON.stringify([{ name: "Enabled" }]) : existing.hotDrinks) : "[]",
    };
    const accessCode = payload.accessCode?.trim() ?? "";
    if (accessCode) {
      if (accessCode.length < 6) return Response.json({ error: "Use an organiser code with at least 6 characters." }, { status: 400 });
      const salt = generateSalt();
      update.accessSalt = salt;
      update.accessHash = await hashAccessCode(accessCode, salt);
    }
    await db.update(events).set(update).where(and(eq(events.id, id), eq(events.organizerUserId, user.id)));
    const [saved] = await db.select().from(events).where(eq(events.id, id)).limit(1);
    return Response.json({ event: publicEvent(saved) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("UNIQUE") || message.includes("unique")) return Response.json({ error: "An event already exists for that party name and date." }, { status: 409 });
    if (message.startsWith("Enter a valid restaurant")) return Response.json({ error: message }, { status: 400 });
    return Response.json({ error: "The event could not be updated. Please try again." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  if (!sameOriginRequest(request)) return Response.json({ error: "That request was blocked. Refresh the page and try again." }, { status: 403 });
  if (requestBodyTooLarge(request, 8 * 1024)) return Response.json({ error: "That deletion request is too large." }, { status: 413 });
  try {
    const user = await getAccountUser();
    if (!user) return Response.json({ error: "Sign in to delete an event." }, { status: 401 });
    const payload = (await request.json()) as { id?: string };
    const id = payload.id?.trim() ?? "";
    await ensureDatabase();
    const db = getDb();
    const [existing] = await db.select({ id: events.id }).from(events).where(and(eq(events.id, id), eq(events.organizerUserId, user.id))).limit(1);
    if (!existing) return Response.json({ error: "That event was not found in your account." }, { status: 404 });
    await deleteEventData(getRawDb(), id);
    return Response.json({ deleted: true });
  } catch {
    return Response.json({ error: "The event could not be deleted. Please try again." }, { status: 500 });
  }
}
