import { EVENT_RETENTION_DAYS, SITE_URL } from "./site";

type EventDocumentRow = { menuUrl: string | null; menuLinks: string | null };

function uploadedDocumentIds(row: EventDocumentRow) {
  const links: string[] = [];
  if (row.menuUrl) links.push(row.menuUrl);
  try {
    const parsed = row.menuLinks ? JSON.parse(row.menuLinks) as unknown : [];
    if (Array.isArray(parsed)) {
      for (const entry of parsed) {
        if (entry && typeof entry === "object" && typeof (entry as { url?: unknown }).url === "string") links.push((entry as { url: string }).url);
      }
    }
  } catch { /* A malformed legacy value simply has no removable document reference. */ }

  const ids = links.flatMap((link) => {
    try {
      const url = new URL(link, SITE_URL);
      return url.pathname === "/api/menu-document" && url.searchParams.get("id") ? [url.searchParams.get("id")!] : [];
    } catch { return []; }
  });
  return [...new Set(ids)];
}

async function documentStillReferenced(db: D1Database, documentId: string) {
  const row = await db.prepare("SELECT id FROM events WHERE instr(menu_url, ?) > 0 OR instr(menu_links, ?) > 0 LIMIT 1").bind(documentId, documentId).first<{ id: string }>();
  return Boolean(row);
}

async function removeDocumentIfOrphaned(db: D1Database, documentId: string) {
  if (await documentStillReferenced(db, documentId)) return;
  await db.batch([
    db.prepare("DELETE FROM menu_document_chunks WHERE document_id = ?").bind(documentId),
    db.prepare("DELETE FROM menu_documents WHERE id = ?").bind(documentId),
  ]);
}

export async function deleteEventData(db: D1Database, eventId: string) {
  const row = await db.prepare("SELECT menu_url AS menuUrl, menu_links AS menuLinks FROM events WHERE id = ?").bind(eventId).first<EventDocumentRow>();
  if (!row) return false;
  const documentIds = uploadedDocumentIds(row);
  await db.batch([
    db.prepare("DELETE FROM orders WHERE event_id = ?").bind(eventId),
    db.prepare("DELETE FROM events WHERE id = ?").bind(eventId),
  ]);
  for (const documentId of documentIds) await removeDocumentIfOrphaned(db, documentId);
  return true;
}

export function retentionCutoffDate(now = Date.now()) {
  return new Date(now - EVENT_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export async function purgeExpiredData(db: D1Database, now = Date.now()) {
  const expired = await db.prepare("SELECT id FROM events WHERE event_date <= ? ORDER BY event_date ASC LIMIT 100").bind(retentionCutoffDate(now)).all<{ id: string }>();
  let deletedEvents = 0;
  for (const event of expired.results ?? []) {
    if (await deleteEventData(db, event.id)) deletedEvents += 1;
  }

  await db.batch([
    db.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(now),
    db.prepare("DELETE FROM auth_rate_limits WHERE window_started_at <= ?").bind(now - 24 * 60 * 60 * 1000),
    db.prepare("DELETE FROM venue_cache WHERE cached_at <= ?").bind(now - 30 * 24 * 60 * 60 * 1000),
  ]);

  const oldDocuments = await db.prepare("SELECT id FROM menu_documents WHERE created_at <= ? LIMIT 100").bind(now - 24 * 60 * 60 * 1000).all<{ id: string }>();
  for (const document of oldDocuments.results ?? []) await removeDocumentIfOrphaned(db, document.id);
  return { deletedEvents };
}
