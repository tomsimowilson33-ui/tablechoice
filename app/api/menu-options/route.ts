import { eq } from "drizzle-orm";
import { ensureDatabase, getDb, getRawDb } from "../../../db";
import { events } from "../../../db/schema";
import { publicEvent, type EventMenu } from "../../../lib/events";
import { emptyMenuOptions } from "../../../lib/menu";
import { extractMenuOptionsFromHtml, extractMenuOptionsFromPdf, mergeMenuOptions } from "../../../lib/menu-extraction";
import { fetchPublicMenu, limitedBytes } from "../../../lib/remote-menu";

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
  const origin = request.headers.get("origin");
  if (!origin || origin !== requestUrl.origin) return Response.json({ error: "That request was blocked. Refresh the page and try again." }, { status: 403 });
  try {
    const payload = (await request.json()) as { eventId?: string };
    const eventId = payload.eventId?.trim() ?? "";
    if (!eventId) return Response.json({ error: "An event is required." }, { status: 400 });
    await ensureDatabase();
    const db = getDb();
    const [row] = await db.select().from(events).where(eq(events.id, eventId)).limit(1);
    if (!row) return Response.json({ error: "That event is no longer available." }, { status: 404 });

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
    return Response.json({ options });
  } catch {
    return Response.json({ error: "The menu choices could not be detected right now." }, { status: 422 });
  }
}
