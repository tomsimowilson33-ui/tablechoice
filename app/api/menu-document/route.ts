import { ensureDatabase, getRawDb } from "../../../db";
import type { MenuKind } from "../../../lib/events";
import { emptyMenuOptions } from "../../../lib/menu";
import { extractMenuOptionsFromPdf } from "../../../lib/menu-extraction";
import { fetchPublicMenu, limitedBytes, publicMenuUrl } from "../../../lib/remote-menu";
import { getAccountUser, sameOriginRequest } from "../../account-auth";

const DOCUMENT_LIMIT = 12 * 1024 * 1024;
const UPLOAD_LIMIT = 6 * 1024 * 1024;
const CHUNK_SIZE = 64 * 1024;
const ALLOWED_UPLOADS = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);

function inferredMenuKind(value: string): MenuKind {
  if (/drink|beverage|wine|cocktail|bar/i.test(value)) return "drinks";
  if (/dessert|sweet/i.test(value)) return "dessert";
  if (/breakfast/i.test(value)) return "breakfast";
  if (/brunch/i.test(value)) return "brunch";
  if (/lunch/i.test(value)) return "lunch";
  if (/dinner/i.test(value)) return "dinner";
  return "food";
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

function base64ToBytes(value: string) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function contentHeaders(contentType: string, fileName = "restaurant-menu") {
  const safeName = fileName.replace(/[^a-z0-9._ -]/gi, "-").slice(0, 120) || "restaurant-menu";
  return {
    "content-type": contentType || "application/octet-stream",
    "cache-control": "private, max-age=300",
    "content-disposition": `inline; filename="${safeName}"`,
    "x-content-type-options": "nosniff",
  };
}

export async function GET(request: Request) {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "same-site") {
    return Response.json({ error: "That request was blocked. Refresh the page and try again." }, { status: 403 });
  }
  try {
    const requestUrl = new URL(request.url);
    const documentId = requestUrl.searchParams.get("id")?.trim() ?? "";
    if (documentId) {
      await ensureDatabase();
      const db = getRawDb();
      const meta = await db.prepare("SELECT file_name AS fileName, content_type AS contentType, byte_size AS byteSize FROM menu_documents WHERE id = ?").bind(documentId).first<{ fileName: string; contentType: string; byteSize: number }>();
      if (!meta) return Response.json({ error: "That uploaded menu is no longer available." }, { status: 404 });
      const result = await db.prepare("SELECT data FROM menu_document_chunks WHERE document_id = ? ORDER BY chunk_index ASC").bind(documentId).all<{ data: string }>();
      const encoded = result.results.map((row: { data: string }) => row.data).join("");
      const bytes = base64ToBytes(encoded);
      if (bytes.byteLength !== meta.byteSize) return Response.json({ error: "That uploaded menu could not be reconstructed." }, { status: 500 });
      return new Response(bytes, { headers: contentHeaders(meta.contentType, meta.fileName) });
    }

    const rawUrl = requestUrl.searchParams.get("url") ?? "";
    const requestedUrl = publicMenuUrl(rawUrl);
    const { response, finalUrl } = await fetchPublicMenu(requestedUrl);
    const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
    const supported = contentType.includes("application/pdf") || contentType.startsWith("image/") || /\.(?:pdf|png|jpe?g|webp)(?:$|\?)/i.test(finalUrl.toString());
    if (!supported) return Response.json({ error: "The discovered menu is not a PDF or supported image." }, { status: 415 });
    const bytes = await limitedBytes(response, DOCUMENT_LIMIT);
    return new Response(bytes, { headers: contentHeaders(contentType) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The menu file could not be downloaded.";
    return Response.json({ error: message }, { status: 422 });
  }
}

export async function POST(request: Request) {
  if (!sameOriginRequest(request)) return Response.json({ error: "That request was blocked. Refresh the page and try again." }, { status: 403 });
  try {
    const user = await getAccountUser();
    if (!user) return Response.json({ error: "Sign in before uploading a menu." }, { status: 401 });
    const contentType = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    const fileName = new URL(request.url).searchParams.get("fileName")?.trim().slice(0, 120) || "restaurant-menu";
    if (!ALLOWED_UPLOADS.has(contentType)) return Response.json({ error: "Use a PDF, JPG, PNG or WebP menu file." }, { status: 415 });
    const declaredSize = Number(request.headers.get("content-length") ?? "0");
    if (declaredSize > UPLOAD_LIMIT) return Response.json({ error: "The uploaded menu must be smaller than 6 MB." }, { status: 413 });

    const documentId = crypto.randomUUID();
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (!bytes.byteLength || bytes.byteLength > UPLOAD_LIMIT) return Response.json({ error: "The uploaded menu must be smaller than 6 MB." }, { status: 413 });
    const encoded = bytesToBase64(bytes);
    await ensureDatabase();
    const db = getRawDb();
    const statements = [
      db.prepare("INSERT INTO menu_documents (id, owner_user_id, file_name, content_type, byte_size, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(documentId, user.id, fileName, contentType, bytes.byteLength, Date.now()),
    ];
    for (let offset = 0, chunkIndex = 0; offset < encoded.length; offset += CHUNK_SIZE, chunkIndex += 1) {
      statements.push(db.prepare("INSERT INTO menu_document_chunks (document_id, chunk_index, data) VALUES (?, ?, ?)").bind(documentId, chunkIndex, encoded.slice(offset, offset + CHUNK_SIZE)));
    }
    for (let offset = 0; offset < statements.length; offset += 50) await db.batch(statements.slice(offset, offset + 50));
    let options = emptyMenuOptions();
    if (contentType === "application/pdf") {
      try { options = await extractMenuOptionsFromPdf(bytes, inferredMenuKind(fileName)); } catch { /* Scanned PDFs remain available as the original menu. */ }
    }
    return Response.json({ documentId, documentUrl: `/api/menu-document?id=${encodeURIComponent(documentId)}`, fileName, options }, { status: 201 });
  } catch (error) {
    console.error("Menu upload failed", error);
    return Response.json({ error: "The menu file could not be saved. Please try again." }, { status: 500 });
  }
}
