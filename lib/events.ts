import { parseStoredMenuItems, type MenuItem } from "./menu";

export type MenuEvent = {
  id: string;
  partyName: string;
  eventDate: string;
  venueName: string;
  venueAddress: string | null;
  osmPlaceId: string | null;
  menuUrl: string | null;
  menus: EventMenu[];
  mealType: MealType;
  invitedGuests: string[];
  restaurantEmail: string | null;
  responseDeadline: string | null;
  brandColor: string;
  logoUrl: string | null;
  starters: MenuItem[];
  mains: MenuItem[];
  desserts: MenuItem[];
  hotDrinks: MenuItem[];
  enabledCourses: MenuCourseKey[];
};

export type MealType = "breakfast" | "brunch" | "lunch" | "dinner" | "supper" | "afternoonTea" | "highTea" | "drinksOnly" | "other";
export type MenuKind = "food" | "breakfast" | "brunch" | "lunch" | "dinner" | "dessert" | "drinks" | "other";
export type EventMenu = { label: string; kind: MenuKind; url: string };

export const MEAL_TYPES: MealType[] = ["breakfast", "brunch", "lunch", "dinner", "supper", "afternoonTea", "highTea", "drinksOnly", "other"];
export const MENU_KINDS: MenuKind[] = ["food", "breakfast", "brunch", "lunch", "dinner", "dessert", "drinks", "other"];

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

function parseEventMenus(value: string | null | undefined, fallbackUrl: string | null): EventMenu[] {
  let parsed: unknown = [];
  try { parsed = value ? JSON.parse(value) : []; } catch { parsed = []; }
  const menus = Array.isArray(parsed) ? parsed.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const source = entry as Record<string, unknown>;
    if (typeof source.url !== "string" || !source.url.trim()) return [];
    const kind = MENU_KINDS.includes(source.kind as MenuKind) ? source.kind as MenuKind : "food";
    return [{ label: typeof source.label === "string" && source.label.trim() ? source.label.trim().slice(0, 80) : "Restaurant menu", kind, url: source.url.trim().slice(0, 500) }];
  }) : [];
  if (!menus.length && fallbackUrl) menus.push({ label: "Restaurant menu", kind: "food", url: fallbackUrl });
  return menus.slice(0, 12);
}

function parseInvitedGuests(value: string | null | undefined) {
  let parsed: unknown = [];
  try { parsed = value ? JSON.parse(value) : []; } catch { parsed = []; }
  if (!Array.isArray(parsed)) return [];
  const guests = parsed
    .filter((guest): guest is string => typeof guest === "string")
    .map((guest) => guest.replace(/\s+/g, " ").trim().slice(0, 80))
    .filter(Boolean);
  return [...new Map(guests.map((guest) => [normalizeKey(guest), guest])).values()].slice(0, 100);
}

export function publicEvent(row: { id: string; partyName: string; eventDate: string; venueName: string; venueAddress?: string | null; osmPlaceId?: string | null; menuUrl: string | null; menuLinks?: string | null; mealType?: string | null; invitedGuests?: string | null; restaurantEmail?: string | null; responseDeadline?: string | null; brandColor?: string | null; logoUrl?: string | null; starters: string; mains: string; desserts: string; hotDrinks: string }): MenuEvent {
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
  const mealType = MEAL_TYPES.includes(row.mealType as MealType) ? row.mealType as MealType : "dinner";
  const menus = parseEventMenus(row.menuLinks, row.menuUrl);
  return { id: row.id, partyName: row.partyName, eventDate: row.eventDate, venueName: row.venueName, venueAddress: row.venueAddress ?? null, osmPlaceId: row.osmPlaceId ?? null, menuUrl: menus[0]?.url ?? row.menuUrl, menus, mealType, invitedGuests: parseInvitedGuests(row.invitedGuests), restaurantEmail: row.restaurantEmail ?? null, responseDeadline: row.responseDeadline ?? null, brandColor: row.brandColor ?? "#173f32", logoUrl: row.logoUrl ?? null, starters, mains, desserts, hotDrinks, enabledCourses };
}

export function guestEvent(row: Parameters<typeof publicEvent>[0]): MenuEvent {
  return { ...publicEvent(row), invitedGuests: [], restaurantEmail: null };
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
