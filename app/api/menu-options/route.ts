import { eq } from "drizzle-orm";
import { ensureDatabase, getDb, getRawDb } from "../../../db";
import { events } from "../../../db/schema";
import { publicEvent, type EventMenu } from "../../../lib/events";
import { emptyMenuOptions } from "../../../lib/menu";
import { extractMenuOptionsFromHtml, extractMenuOptionsFromPdf, mergeMenuOptions } from "../../../lib/menu-extraction";
import { fetchPublicMenu, limitedBytes } from "../../../lib/remote-menu";
import { consumeRequestLimit, requestBodyTooLarge, sameOriginRequest } from "../../account-auth";

const HTML_LIMIT = 2_000_000;
const PDF_LIMIT = 8 * 1024 * 1024;

function base64ToBytes(value: string) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function uploadedMenuBytes(documentId: string) {
  const db = getRawDb();
  const meta = await db.prepare("SELECT content_type AS contentType, byte_size AS byteSize FROM menu_documents WHERE id = ?").bind(documentId).first<{ contentType: string; byteSize: number }>();
  if (!meta || meta.byteSize > PDF_LIMIT) return null;
  const result = await db.prepare("SELECT data FROM menu_document_chunks WHERE document_id = ? ORDER BY chunk_index ASC").bind(documentId).all<{ data: string }>();
  const bytes = base64ToBytes(result.results.map((row: { data: string }) => row.data).join(""));
  return bytes.byteLength === meta.byteSize ? { bytes, contentType: meta.contentType } : null;
}

function uploadedDocumentId(menu: EventMenu, requestUrl: URL) {
  try {
    const url = new URL(menu.url, requestUrl.origin);
    return url.origin === requestUrl.origin && url.pathname === "/api/menu-document" ? url.searchParams.get("id")?.trim() ?? "" : "";
  } catch { return ""; }
}

export async function POST(request: Request) {
  const requestUrl = new URL(request.url);
  if (!sameOriginRequest(request)) return Response.json({ error: "That request was blocked. Refresh the page and try again." }, { status: 403 });
  if (requestBodyTooLarge(request, 8 * 1024)) return Response.json({ error: "That menu request is too large." }, { status: 413 });
  try {
    const payload = (await request.json()) as { eventId?: string };
    const eventId = payload.eventId?.trim() ?? "";
    if (!eventId) return Response.json({ error: "An event is required." }, { status: 400 });
    await ensureDatabase();
    const db = getDb();
    const [row] = await db.select().from(events).where(eq(events.id, eventId)).limit(1);
    if (!row) return Response.json({ error: "That event is no longer available." }, { status: 404 });

    const rawDb = getRawDb();
    const cacheKey = `menu-options:${eventId}`;
    const now = Date.now();
    const cached = await rawDb.prepare("SELECT response_json AS responseJson, cached_at AS cachedAt FROM venue_cache WHERE query_key = ?").bind(cacheKey).first<{ responseJson: string; cachedAt: number }>();
    if (cached && now - Number(cached.cachedAt) < 24 * 60 * 60 * 1000) {
      try { return Response.json({ options: JSON.parse(cached.responseJson), cached: true }); } catch { /* Rebuild a malformed cache entry. */ }
    }
    if (!(await consumeRequestLimit(request, `menu-options:${eventId}`, 30, 60 * 60 * 1000))) return Response.json({ error: "Menu detection is busy for this event. Use the original menu or try again later." }, { status: 429 });

    const event = publicEvent(row);
    let options = emptyMenuOptions();
    let analysedPdfs = 0;
    for (const menu of event.menus.slice(0, 8)) {
      try {
        const documentId = uploadedDocumentId(menu, requestUrl);
        if (documentId) {
          if (analysedPdfs >= 4) continue;
          const uploaded = await uploadedMenuBytes(documentId);
          if (uploaded?.contentType === "application/pdf") {
            analysedPdfs += 1;
            options = mergeMenuOptions(options, await extractMenuOptionsFromPdf(uploaded.bytes, menu.kind));
          }
          continue;
        }

        const fetched = await fetchPublicMenu(menu.url);
        const contentType = (fetched.response.headers.get("content-type") ?? "").toLowerCase();
        const isPdf = contentType.includes("application/pdf") || /\.pdf(?:$|\?)/i.test(fetched.finalUrl.toString());
        if (isPdf) {
          if (analysedPdfs >= 4) continue;
          analysedPdfs += 1;
          options = mergeMenuOptions(options, await extractMenuOptionsFromPdf(await limitedBytes(fetched.response, PDF_LIMIT), menu.kind));
        } else if (contentType.includes("html") || contentType.includes("text")) {
          const html = new TextDecoder().decode(await limitedBytes(fetched.response, HTML_LIMIT));
          options = mergeMenuOptions(options, extractMenuOptionsFromHtml(html, menu.kind));
        }
      } catch { /* Keep checking the other attached menus. */ }
    }
    await rawDb.prepare("INSERT INTO venue_cache (query_key, response_json, cached_at) VALUES (?, ?, ?) ON CONFLICT(query_key) DO UPDATE SET response_json = excluded.response_json, cached_at = excluded.cached_at").bind(cacheKey, JSON.stringify(options), now).run();
    return Response.json({ options, cached: false });
  } catch {
    return Response.json({ error: "The menu choices could not be detected right now." }, { status: 422 });
  }
}
