import { env } from "cloudflare:workers";
import { ensureDatabase, getRawDb } from "../../../../db";
import { claimDailyProviderRequest, GOOGLE_PLACES_USAGE_ID } from "../../../../lib/provider-quota";
import { consumeRequestLimit, sameSiteReadRequest } from "../../../account-auth";

const CACHE_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

function googleApiKey() {
  return (env as unknown as { GOOGLE_MAPS_API_KEY?: string }).GOOGLE_MAPS_API_KEY?.trim() ?? "";
}

function validPublicUrl(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    return /^https?:$/.test(url.protocol) ? url.toString() : null;
  } catch {
    return null;
  }
}

export async function GET(request: Request) {
  if (!sameSiteReadRequest(request)) return Response.json({ error: "That request was blocked. Refresh the page and try again." }, { status: 403 });
  const placeId = new URL(request.url).searchParams.get("placeId")?.trim() ?? "";
  const googleId = placeId.startsWith("google:") ? placeId.slice(7) : "";
  if (!/^[A-Za-z0-9_-]{8,300}$/.test(googleId)) return Response.json({ error: "That restaurant result is invalid." }, { status: 400 });
  const apiKey = googleApiKey();
  if (!apiKey) return Response.json({ error: "Google restaurant details are not connected yet." }, { status: 503 });

  try {
    await ensureDatabase();
    if (!(await consumeRequestLimit(request, "venue-details", 60, 60 * 60 * 1000))) return Response.json({ error: "Too many restaurant detail requests were made. Wait an hour and try again." }, { status: 429 });
    const db = getRawDb();
    const cacheKey = `google-details:${googleId}`;
    const now = Date.now();
    const cached = await db.prepare("SELECT response_json, cached_at FROM venue_cache WHERE query_key = ?").bind(cacheKey).first<{ response_json: string; cached_at: number }>();
    if (cached && now - Number(cached.cached_at) < CACHE_LIFETIME_MS) {
      return Response.json({ ...JSON.parse(cached.response_json), cached: true });
    }

    if (!(await claimDailyProviderRequest(GOOGLE_PLACES_USAGE_ID, now))) {
      return Response.json(
        { error: "Today's protected Google lookup limit has been reached. The restaurant is still selected; paste its official website or menu link below." },
        { status: 429 },
      );
    }

    const response = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(googleId)}`, {
      headers: {
        "x-goog-api-key": apiKey,
        "x-goog-fieldmask": "id,websiteUri,googleMapsUri",
      },
    });
    if (!response.ok) throw new Error(`Google Places returned ${response.status}`);
    const place = (await response.json()) as { websiteUri?: string; googleMapsUri?: string };
    const details = { website: validPublicUrl(place.websiteUri), mapsUrl: validPublicUrl(place.googleMapsUri) };
    await db.prepare("INSERT INTO venue_cache (query_key, response_json, cached_at) VALUES (?, ?, ?) ON CONFLICT(query_key) DO UPDATE SET response_json = excluded.response_json, cached_at = excluded.cached_at").bind(cacheKey, JSON.stringify(details), now).run();
    return Response.json({ ...details, cached: false });
  } catch {
    return Response.json({ error: "The restaurant was selected, but its website could not be loaded automatically. Paste the menu link below instead." }, { status: 502 });
  }
}
