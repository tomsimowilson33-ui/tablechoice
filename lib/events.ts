import { parseStoredMenuItems, type MenuItem } from "./menu";

export type MenuEvent = {
  id: string;
  partyName: string;
  eventDate: string;
  venueName: string;
  venueAddress: string | null;
  osmPlaceId: string | null;
  menuUrl: string | null;
  responseDeadline: string | null;
  brandColor: string;
  logoUrl: string | null;
  starters: MenuItem[];
  mains: MenuItem[];
  desserts: MenuItem[];
  hotDrinks: MenuItem[];
  enabledCourses: MenuCourseKey[];
};

export type MenuCourseKey = "starter" | "main" | "dessert" | "hotDrink";

export const MENU_COURSE_FIELDS: Record<MenuCourseKey, keyof Pick<MenuEvent, "starters" | "mains" | "desserts" | "hotDrinks">> = {
  starter: "starters",
  main: "mains",
  dessert: "desserts",
  hotDrink: "hotDrinks",
};

export function normalizeKey(value: string) {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export function publicEvent(row: { id: string; partyName: string; eventDate: string; venueName: string; venueAddress?: string | null; osmPlaceId?: string | null; menuUrl: string | null; responseDeadline?: string | null; brandColor?: string | null; logoUrl?: string | null; starters: string; mains: string; desserts: string; hotDrinks: string }): MenuEvent {
  const starters = parseStoredMenuItems(row.starters);
  const mains = parseStoredMenuItems(row.mains);
  const desserts = parseStoredMenuItems(row.desserts);
  const hotDrinks = parseStoredMenuItems(row.hotDrinks);
  const enabledCourses = ([
    ["starter", starters],
    ["main", mains],
    ["dessert", desserts],
    ["hotDrink", hotDrinks],
  ] as const).filter(([, options]) => options.length > 0).map(([key]) => key);
  return { id: row.id, partyName: row.partyName, eventDate: row.eventDate, venueName: row.venueName, venueAddress: row.venueAddress ?? null, osmPlaceId: row.osmPlaceId ?? null, menuUrl: row.menuUrl, responseDeadline: row.responseDeadline ?? null, brandColor: row.brandColor ?? "#173f32", logoUrl: row.logoUrl ?? null, starters, mains, desserts, hotDrinks, enabledCourses };
}

export function generateSalt() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function hashAccessCode(code: string, salt: string) {
  const bytes = new TextEncoder().encode(`${salt}:${code.trim()}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
