import { and, desc, eq } from "drizzle-orm";
import { ensureDatabase, getDb } from "../../../db";
import { events } from "../../../db/schema";
import { generateSalt, hashAccessCode, normalizeKey, publicEvent } from "../../../lib/events";
import { getAccountUser, sameOriginRequest } from "../../account-auth";

type CreateEventPayload = { partyName?: string; eventDate?: string; venueName?: string; venueAddress?: string; osmPlaceId?: string; menuUrl?: string; responseDeadline?: string; brandColor?: string; logoUrl?: string; accessCode?: string; starters?: string[]; mains?: string[]; desserts?: string[]; hotDrinks?: string[] };

function cleanOptions(values: unknown, noChoice: string) {
  const cleaned = Array.isArray(values) ? values.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter(Boolean).slice(0, 80) : [];
  return cleaned.includes(noChoice) ? cleaned : [noChoice, ...cleaned];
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
    const mains = (Array.isArray(payload.mains) ? payload.mains : []).filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter(Boolean).slice(0, 80);

    if (!partyName || !venueName || !/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) return Response.json({ error: "Party, venue and a valid date are required." }, { status: 400 });
    const today = new Date().toISOString().slice(0, 10);
    if (eventDate < today) return Response.json({ error: "Choose today or a future meal date." }, { status: 400 });
    if (accessCode.length < 6) return Response.json({ error: "Use an organiser code with at least 6 characters." }, { status: 400 });
    if (!mains.length) return Response.json({ error: "Add at least one main course." }, { status: 400 });

    const responseDeadline = payload.responseDeadline?.trim() || null;
    if (responseDeadline && (!/^\d{4}-\d{2}-\d{2}$/.test(responseDeadline) || responseDeadline < today || responseDeadline > eventDate)) return Response.json({ error: "The response deadline must be between today and the meal date." }, { status: 400 });
    const brandColor = /^#[0-9a-f]{6}$/i.test(payload.brandColor ?? "") ? payload.brandColor! : "#173f32";

    let menuUrl: string | null = null;
    if (payload.menuUrl?.trim()) {
      const parsed = new URL(payload.menuUrl.trim());
      if (!/^https?:$/.test(parsed.protocol)) return Response.json({ error: "The menu link must start with http:// or https://." }, { status: 400 });
      menuUrl = parsed.toString().slice(0, 500);
    }
    let logoUrl: string | null = null;
    if (payload.logoUrl?.trim()) {
      const parsed = new URL(payload.logoUrl.trim());
      if (!/^https?:$/.test(parsed.protocol)) return Response.json({ error: "The logo link must start with http:// or https://." }, { status: 400 });
      logoUrl = parsed.toString().slice(0, 500);
    }

    const salt = generateSalt();
    const row = { id: crypto.randomUUID(), partyName, partyKey: normalizeKey(partyName), eventDate, venueName, venueAddress: payload.venueAddress?.trim().slice(0, 300) || null, osmPlaceId: payload.osmPlaceId?.trim().slice(0, 80) || null, menuUrl, responseDeadline, organizerUserId: user.id, organizerEmail: user.email, brandColor, logoUrl, starters: JSON.stringify(cleanOptions(payload.starters, "No starter")), mains: JSON.stringify(mains), desserts: JSON.stringify(cleanOptions(payload.desserts, "No dessert")), hotDrinks: JSON.stringify(cleanOptions(payload.hotDrinks, "None")), accessSalt: salt, accessHash: await hashAccessCode(accessCode, salt), createdAt: Date.now() };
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
