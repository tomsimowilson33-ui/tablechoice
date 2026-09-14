import { env } from "cloudflare:workers";
import { ensureDatabase, getRawDb } from "../../../../db";
import { normalizeKey } from "../../../../lib/events";
import { claimDailyProviderRequest, GOOGLE_PLACES_USAGE_ID } from "../../../../lib/provider-quota";
import { consumeRequestLimit, sameSiteReadRequest } from "../../../account-auth";

const CACHE_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;
const OSM_PROVIDER_ID = "nominatim";
const GOOGLE_PROVIDER_ID = "google-places";
const FOOD_TYPES = new Set(["restaurant", "cafe", "pub", "bar", "fast_food", "food_court", "ice_cream"]);
const GOOGLE_FOOD_TYPES = new Set(["restaurant", "cafe", "coffee_shop", "bakery", "bar", "pub", "fast_food_restaurant", "food_court", "ice_cream_shop"]);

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

type GooglePlacePrediction = {
  placeId?: string;
  text?: { text?: string };
  structuredFormat?: {
    mainText?: { text?: string };
    secondaryText?: { text?: string };
  };
  types?: string[];
};

type VenueResult = {
  placeId: string;
  provider: "google" | "openstreetmap";
  name: string;
  address: string;
  website: string | null;
  menuUrl: string | null;
  mapsUrl: string | null;
  latitude: string | number | null;
  longitude: string | number | null;
  type: string;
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

function shapeOsmPlace(place: NominatimPlace): VenueResult {
  const tags = place.extratags ?? {};
  const displayName = place.display_name?.trim() ?? "";
  const name = place.name?.trim() || place.namedetails?.name?.trim() || displayName.split(",")[0]?.trim() || "Restaurant";
  const website = validPublicUrl(tags.website ?? tags["contact:website"] ?? tags.url);
  const menuUrl = validPublicUrl(tags.menu ?? tags["contact:menu"]);
  const placeId = place.osm_type && place.osm_id ? `osm:${place.osm_type}${place.osm_id}` : "";
  return {
    placeId,
    provider: "openstreetmap",
    name,
    address: displayName,
    website,
    menuUrl,
    mapsUrl: osmObjectUrl(place.osm_type, place.osm_id),
    latitude: place.lat ?? null,
    longitude: place.lon ?? null,
    type: place.type ?? "restaurant",
  };
}

export function shapeGooglePrediction(place: GooglePlacePrediction): VenueResult | null {
  const id = place.placeId?.trim() ?? "";
  const fullText = place.text?.text?.trim() ?? "";
  const name = place.structuredFormat?.mainText?.text?.trim() || fullText.split(",")[0]?.trim() || "";
  if (!id || !name) return null;
  return {
    placeId: `google:${id}`,
    provider: "google",
    name,
    address: place.structuredFormat?.secondaryText?.text?.trim() || fullText,
    website: null,
    menuUrl: null,
    mapsUrl: null,
    latitude: null,
    longitude: null,
    type: place.types?.find((type) => GOOGLE_FOOD_TYPES.has(type)) ?? "restaurant",
  };
}

function googleApiKey() {
  return (env as unknown as { GOOGLE_MAPS_API_KEY?: string }).GOOGLE_MAPS_API_KEY?.trim() ?? "";
}

async function cachedVenues(key: string, now: number) {
  const cached = await getRawDb().prepare("SELECT response_json, cached_at FROM venue_cache WHERE query_key = ?").bind(key).first<{ response_json: string; cached_at: number }>();
  if (!cached || now - Number(cached.cached_at) >= CACHE_LIFETIME_MS) return null;
  try { return JSON.parse(cached.response_json) as VenueResult[]; } catch { return null; }
}

async function storeVenues(key: string, venues: VenueResult[], now: number) {
  await getRawDb().prepare("INSERT INTO venue_cache (query_key, response_json, cached_at) VALUES (?, ?, ?) ON CONFLICT(query_key) DO UPDATE SET response_json = excluded.response_json, cached_at = excluded.cached_at").bind(key, JSON.stringify(venues), now).run();
}

async function claimProviderRequest(providerId: string, minimumGapMs: number, now: number) {
  const db = getRawDb();
  const results = await db.batch([
    db.prepare("INSERT OR IGNORE INTO provider_state (id, last_request_at) VALUES (?, ?)").bind(providerId, 0),
    db.prepare("UPDATE provider_state SET last_request_at = ? WHERE id = ? AND last_request_at <= ?").bind(now, providerId, now - minimumGapMs),
  ]);
  return Number(results[1]?.meta?.changes ?? 0) >= 1;
}

class GooglePlacesError extends Error {
  constructor(public readonly status: number, public readonly reason: string) {
    super(`Google Places returned ${status}`);
  }
}

async function searchGoogle(query: string, languageCode: string, apiKey: string) {
  const response = await fetch("https://places.googleapis.com/v1/places:autocomplete", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-goog-api-key": apiKey,
      "x-goog-fieldmask": "suggestions.placePrediction.placeId,suggestions.placePrediction.text,suggestions.placePrediction.structuredFormat,suggestions.placePrediction.types",
    },
    body: JSON.stringify({
      input: query,
      languageCode,
      regionCode: "AU",
      includedRegionCodes: ["au"],
    }),
  });
  if (!response.ok) {
    const errorBody = await response.json().catch(() => null) as {
      error?: { status?: string; details?: Array<{ reason?: string }> };
    } | null;
    const reason = errorBody?.error?.details?.find((detail) => detail.reason)?.reason
      ?? errorBody?.error?.status
      ?? "UNKNOWN";
    throw new GooglePlacesError(response.status, reason);
  }
  const body = (await response.json()) as { suggestions?: Array<{ placePrediction?: GooglePlacePrediction }> };
  return (body.suggestions ?? [])
    .map((suggestion) => suggestion.placePrediction)
    .filter((place): place is GooglePlacePrediction => Boolean(place))
    .filter((place) => place.types?.some((type) => GOOGLE_FOOD_TYPES.has(type)))
    .map(shapeGooglePrediction)
    .filter((place): place is VenueResult => Boolean(place))
    .filter((place, index, all) => all.findIndex((candidate) => candidate.placeId === place.placeId) === index)
    .slice(0, 8);
}

async function searchOpenStreetMap(query: string, request: Request, origin: string) {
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
      "user-agent": `TableChoice/5.3 (+${origin})`,
      referer: `${origin}/`,
    },
  });
  if (!response.ok) throw new Error(`OpenStreetMap returned ${response.status}`);
  const rawPlaces = (await response.json()) as NominatimPlace[];
  return rawPlaces
    .filter((place) => (place.category ?? place.class) === "amenity" && FOOD_TYPES.has(place.type ?? ""))
    .map(shapeOsmPlace)
    .filter((place, index, all) => Boolean(place.placeId) && all.findIndex((candidate) => candidate.placeId === place.placeId) === index)
    .slice(0, 8);
}

export async function GET(request: Request) {
  if (!sameSiteReadRequest(request)) return Response.json({ error: "That restaurant search was blocked." }, { status: 403 });
  const url = new URL(request.url);
  const query = url.searchParams.get("q")?.replace(/\s+/g, " ").trim().slice(0, 140) ?? "";
  if (query.length < 3) return Response.json({ error: "Enter a restaurant name and town or postcode." }, { status: 400 });

  const now = Date.now();
  const baseKey = normalizeKey(query);
  try {
    await ensureDatabase();
    if (!(await consumeRequestLimit(request, "venue-search", 120, 60 * 60 * 1000))) return Response.json({ error: "Too many restaurant searches were requested. Wait an hour and try again." }, { status: 429 });
    const apiKey = googleApiKey();
    let googleStatus = 0;
    let googleReason = "";
    if (apiKey) {
      const cacheKey = `google-autocomplete:${baseKey}`;
      const cached = await cachedVenues(cacheKey, now);
      if (cached) return Response.json({ venues: cached, provider: "google", cached: true });
      if (!(await claimProviderRequest(GOOGLE_PROVIDER_ID, 250, now))) {
        return Response.json({ error: "Restaurant search is busy. Wait a moment and try again." }, { status: 429 });
      }
      if (await claimDailyProviderRequest(GOOGLE_PLACES_USAGE_ID, now)) {
        try {
          const languageCode = (request.headers.get("accept-language")?.split(",")[0]?.trim() || "en-AU").slice(0, 12);
          const venues = await searchGoogle(query, languageCode, apiKey);
          await storeVenues(cacheKey, venues, now);
          return Response.json({ venues, provider: "google", cached: false });
        } catch (error) {
          // Keep restaurant search working if Google is temporarily unavailable or the key is not ready yet.
          // Only expose the status category so setup problems can be diagnosed without exposing credentials.
          googleStatus = error instanceof GooglePlacesError ? error.status : 0;
          googleReason = error instanceof GooglePlacesError ? error.reason : "UNKNOWN";
          const fallbackKey = `openstreetmap:${baseKey}`;
          const fallbackCached = await cachedVenues(fallbackKey, now);
          if (fallbackCached) return Response.json({ venues: fallbackCached, provider: "openstreetmap", cached: true, fallback: true, googleStatus, googleReason });
        }
      }
    }

    const cacheKey = `openstreetmap:${baseKey}`;
    const cached = await cachedVenues(cacheKey, now);
    if (cached) return Response.json({ venues: cached, provider: "openstreetmap", cached: true, fallback: Boolean(apiKey) });
    if (!(await claimProviderRequest(OSM_PROVIDER_ID, 1100, now))) {
      return Response.json({ error: "Restaurant search is busy. Wait a second and try again." }, { status: 429 });
    }
    const venues = await searchOpenStreetMap(query, request, url.origin);
    await storeVenues(cacheKey, venues, now);
    return Response.json({ venues, provider: "openstreetmap", cached: false, fallback: Boolean(apiKey), ...(googleStatus ? { googleStatus, googleReason } : {}) });
  } catch {
    return Response.json({ error: "Restaurant search is temporarily unavailable. You can still enter the venue manually." }, { status: 503 });
  }
}
