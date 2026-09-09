import { env } from "cloudflare:workers";
import { ensureDatabase, getRawDb } from "../../../../db";
import { normalizeKey } from "../../../../lib/events";

const CACHE_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;
const PROVIDER_ID = "nominatim";
const FOOD_TYPES = new Set(["restaurant", "cafe", "pub", "bar", "fast_food", "food_court", "ice_cream"]);

type NominatimPlace = {
  osm_type?: string;
  osm_id?: number | string;
  category?: string;
  class?: string;
  type?: string;
  display_name?: string;
  name?: string;
  lat?: string;
  lon?: string;
  namedetails?: Record<string, string>;
  extratags?: Record<string, string>;
};

function validPublicUrl(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    return /^https?:$/.test(url.protocol) ? url.toString() : null;
  } catch {
    return null;
  }
}

function osmObjectUrl(type: string | undefined, id: string | number | undefined) {
  const labels: Record<string, string> = { N: "node", W: "way", R: "relation", node: "node", way: "way", relation: "relation" };
  const label = type ? labels[type] : null;
  return label && id ? `https://www.openstreetmap.org/${label}/${id}` : null;
}

function shapePlace(place: NominatimPlace) {
  const tags = place.extratags ?? {};
  const displayName = place.display_name?.trim() ?? "";
  const name = place.name?.trim() || place.namedetails?.name?.trim() || displayName.split(",")[0]?.trim() || "Restaurant";
  const website = validPublicUrl(tags.website ?? tags["contact:website"] ?? tags.url);
  const menuUrl = validPublicUrl(tags.menu ?? tags["contact:menu"]);
  const osmPlaceId = place.osm_type && place.osm_id ? `${place.osm_type}${place.osm_id}` : null;
  return {
    osmPlaceId,
    name,
    address: displayName,
    website,
    menuUrl,
    osmUrl: osmObjectUrl(place.osm_type, place.osm_id),
    latitude: place.lat ?? null,
    longitude: place.lon ?? null,
    type: place.type ?? "restaurant",
  };
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const query = url.searchParams.get("q")?.replace(/\s+/g, " ").trim().slice(0, 140) ?? "";
  if (query.length < 3) return Response.json({ error: "Enter a restaurant name and town or postcode." }, { status: 400 });

  const queryKey = normalizeKey(query);
  const now = Date.now();
  try {
    await ensureDatabase();
    const db = getRawDb();
    const cached = await db.prepare("SELECT response_json, cached_at FROM venue_cache WHERE query_key = ?").bind(queryKey).first<{ response_json: string; cached_at: number }>();
    if (cached && now - Number(cached.cached_at) < CACHE_LIFETIME_MS) {
      return Response.json({ venues: JSON.parse(cached.response_json), cached: true });
    }

    const results = await db.batch([
      db.prepare("INSERT OR IGNORE INTO provider_state (id, last_request_at) VALUES (?, ?)").bind(PROVIDER_ID, 0),
      db.prepare("UPDATE provider_state SET last_request_at = ? WHERE id = ? AND last_request_at <= ?").bind(now, PROVIDER_ID, now - 1100),
    ]);
    if (Number(results[1]?.meta?.changes ?? 0) < 1) {
      return Response.json({ error: "Restaurant search is busy. Wait a second and try again." }, { status: 429 });
    }

    const configuredBase = (env as unknown as { NOMINATIM_BASE_URL?: string }).NOMINATIM_BASE_URL;
    const baseUrl = configuredBase?.trim() || "https://nominatim.openstreetmap.org";
    const endpoint = new URL("/search", baseUrl);
    endpoint.searchParams.set("q", query);
    endpoint.searchParams.set("format", "jsonv2");
    endpoint.searchParams.set("addressdetails", "1");
    endpoint.searchParams.set("extratags", "1");
    endpoint.searchParams.set("namedetails", "1");
    endpoint.searchParams.set("layer", "poi");
    endpoint.searchParams.set("limit", "10");

    const response = await fetch(endpoint, {
      headers: {
        "accept-language": request.headers.get("accept-language") ?? "en",
        "user-agent": `TableChoice/5.0 (+${url.origin})`,
        referer: `${url.origin}/`,
      },
    });
    if (!response.ok) throw new Error(`provider returned ${response.status}`);
    const rawPlaces = (await response.json()) as NominatimPlace[];
    const venues = rawPlaces
      .filter((place) => (place.category ?? place.class) === "amenity" && FOOD_TYPES.has(place.type ?? ""))
      .map(shapePlace)
      .filter((place, index, all) => Boolean(place.osmPlaceId) && all.findIndex((candidate) => candidate.osmPlaceId === place.osmPlaceId) === index)
      .slice(0, 8);

    await db.prepare("INSERT INTO venue_cache (query_key, response_json, cached_at) VALUES (?, ?, ?) ON CONFLICT(query_key) DO UPDATE SET response_json = excluded.response_json, cached_at = excluded.cached_at").bind(queryKey, JSON.stringify(venues), now).run();
    return Response.json({ venues, cached: false });
  } catch {
    return Response.json({ error: "Restaurant search is temporarily unavailable. You can still enter the venue manually." }, { status: 503 });
  }
}
