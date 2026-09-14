import { eq } from "drizzle-orm";
import { ensureDatabase, getDb, getRawDb } from "../../../db";
import { events, sessions, users } from "../../../db/schema";
import { deleteEventData } from "../../../lib/data-lifecycle";
import { getAccountUser, requestBodyTooLarge, sameOriginRequest } from "../../account-auth";

export async function DELETE(request: Request) {
  if (!sameOriginRequest(request)) return Response.json({ error: "That account deletion request was blocked." }, { status: 403 });
  if (requestBodyTooLarge(request, 4 * 1024)) return Response.json({ error: "That account deletion request is too large." }, { status: 413 });
  try {
    const user = await getAccountUser();
    if (!user) return Response.json({ error: "Sign in before deleting your account." }, { status: 401 });
    const payload = await request.json() as { confirmation?: unknown };
    if (payload.confirmation !== "DELETE") return Response.json({ error: "Type DELETE to confirm permanent account deletion." }, { status: 400 });

    await ensureDatabase();
    const db = getDb();
    const ownedEvents = await db.select({ id: events.id }).from(events).where(eq(events.organizerUserId, user.id));
    for (const event of ownedEvents) await deleteEventData(getRawDb(), event.id);

    const documents = await getRawDb().prepare("SELECT id FROM menu_documents WHERE owner_user_id = ?").bind(user.id).all<{ id: string }>();
    for (const document of documents.results ?? []) {
      await getRawDb().batch([
        getRawDb().prepare("DELETE FROM menu_document_chunks WHERE document_id = ?").bind(document.id),
        getRawDb().prepare("DELETE FROM menu_documents WHERE id = ?").bind(document.id),
      ]);
    }
    await db.delete(sessions).where(eq(sessions.userId, user.id));
    await db.delete(users).where(eq(users.id, user.id));
    return Response.json({ deleted: true });
  } catch (error) {
    console.error("TableChoice account deletion failed", error);
    return Response.json({ error: "Your account could not be deleted. Nothing else was changed; please try again." }, { status: 500 });
  }
}

