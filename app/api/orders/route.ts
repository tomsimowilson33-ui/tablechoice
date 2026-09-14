import { and, asc, eq } from "drizzle-orm";
import { ensureDatabase, getDb } from "../../../db";
import { events, orders } from "../../../db/schema";
import { hashAccessCode, normalizeKey, publicEvent, type MenuCourseKey, type MenuEvent } from "../../../lib/events";
import { clearAuthAttempts, consumeRequestLimit, getAccountUser, rateLimitKey, recordLimitedRequest, requestBodyTooLarge, sameOriginRequest, sameSiteReadRequest } from "../../account-auth";
import { normalizeChoiceList } from "../../../lib/choices";

async function findEvent(party: string, date: string, eventId = "") {
  await ensureDatabase();
  const db = getDb();
  const [row] = eventId
    ? await db.select().from(events).where(eq(events.id, eventId)).limit(1)
    : await db.select().from(events).where(and(eq(events.partyKey, normalizeKey(party)), eq(events.eventDate, date))).limit(1);
  return row ? { menu: publicEvent(row), row } : null;
}

function responsesClosed(menu: MenuEvent) {
  return Boolean(menu.responseDeadline && Date.now() > Date.parse(`${menu.responseDeadline}T23:59:59Z`));
}

function cleanChoice(menu: MenuEvent, course: MenuCourseKey, value: unknown) {
  if (!menu.enabledCourses.includes(course)) return "Not required";
  if (typeof value !== "string") return null;
  return normalizeChoiceList(value, 12, 160);
}

export async function GET(request: Request) {
  if (!sameSiteReadRequest(request)) return Response.json({ error: "That response request was blocked." }, { status: 403 });
  const url = new URL(request.url);
  const party = url.searchParams.get("party")?.trim() ?? "";
  const date = url.searchParams.get("date")?.trim() ?? "";
  const eventId = url.searchParams.get("eventId")?.trim() ?? "";
  const code = url.searchParams.get("code")?.trim() ?? "";
  try {
    const found = await findEvent(party, date, eventId);
    if (!found) return Response.json({ error: "Event not found." }, { status: 404 });
    const user = await getAccountUser();
    const isOwner = Boolean(found.row?.organizerUserId && user?.id === found.row.organizerUserId);
    const codeAttemptKey = await rateLimitKey(request, `organizer-code:${found.row.id}`);
    if (!isOwner && !(await recordLimitedRequest(codeAttemptKey, 10, 15 * 60 * 1000))) return Response.json({ error: "Too many organiser-code attempts. Wait 15 minutes and try again." }, { status: 429 });
    const validCode = isOwner || (await hashAccessCode(code, found.row.accessSalt)) === found.row.accessHash;
    if (!validCode) return Response.json({ error: "That organiser code isn't correct." }, { status: 403 });
    if (!isOwner) await clearAuthAttempts(codeAttemptKey);
    const db = getDb();
    const rows = await db.select().from(orders).where(eq(orders.eventId, found.menu.id)).orderBy(asc(orders.guestName));
    return Response.json({ event: found.menu, orders: rows });
  } catch {
    return Response.json({ error: "Responses are temporarily unavailable." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  if (!sameOriginRequest(request)) return Response.json({ error: "That request was blocked. Refresh the page and try again." }, { status: 403 });
  if (requestBodyTooLarge(request, 32 * 1024)) return Response.json({ error: "That meal-choice request is too large." }, { status: 413 });
  try {
    const payload = (await request.json()) as { eventId?: string; guestName?: string; guestEmail?: string; starter?: string; main?: string; dessert?: string; hotDrink?: string; dietaryNotes?: string };
    const guestName = payload.guestName?.trim().slice(0, 80) ?? "";
    const guestEmail = payload.guestEmail?.trim().toLowerCase().slice(0, 160) || null;
    if (!guestName) return Response.json({ error: "Enter your name." }, { status: 400 });
    if (guestEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guestEmail)) return Response.json({ error: "Enter a valid email address or leave it blank." }, { status: 400 });

    let menu: MenuEvent | null = null;
    if (payload.eventId) {
      await ensureDatabase();
      const db = getDb();
      const [row] = await db.select().from(events).where(eq(events.id, payload.eventId)).limit(1);
      menu = row ? publicEvent(row) : null;
    }
    if (!menu) return Response.json({ error: "This event is no longer available." }, { status: 404 });
    if (!(await consumeRequestLimit(request, `guest-order:${menu.id}`, 40, 15 * 60 * 1000))) return Response.json({ error: "Too many responses were sent from this connection. Wait 15 minutes and try again." }, { status: 429 });
    if (responsesClosed(menu)) return Response.json({ error: "The response deadline has passed. Contact the organiser if you need to change your choice." }, { status: 409 });
    const starter = cleanChoice(menu, "starter", payload.starter);
    const main = cleanChoice(menu, "main", payload.main);
    const dessert = cleanChoice(menu, "dessert", payload.dessert);
    const hotDrink = cleanChoice(menu, "hotDrink", payload.hotDrink);
    if (!starter || !main || !dessert || !hotDrink) return Response.json({ error: "Enter a choice or select None for every required section." }, { status: 400 });

    const values = { id: crypto.randomUUID(), eventId: menu.id, guestName, guestKey: normalizeKey(guestName), guestEmail, starter, main, dessert, hotDrink, dietaryNotes: payload.dietaryNotes?.trim().slice(0, 500) ?? "", updatedAt: Date.now() };
    await ensureDatabase();
    const db = getDb();
    await db.insert(orders).values(values).onConflictDoUpdate({ target: [orders.eventId, orders.guestKey], set: { guestName: values.guestName, guestEmail: values.guestEmail, starter: values.starter, main: values.main, dessert: values.dessert, hotDrink: values.hotDrink, dietaryNotes: values.dietaryNotes, updatedAt: values.updatedAt } });
    return Response.json({ saved: true });
  } catch {
    return Response.json({ error: "Your choices couldn't be saved. Your entries are still on screen—please try again." }, { status: 500 });
  }
}
