import { eq } from "drizzle-orm";
import { ensureDatabase, getDb } from "../../../db";
import { users } from "../../../db/schema";
import { clearAuthAttempts, createSession, endCurrentSession, getAccountUser, hashPassword, normalizeEmail, rateLimitKey, recordAuthAttempt, sameOriginRequest, validEmail, validPassword, verifyPassword } from "../../account-auth";

type AuthPayload = {
  action?: "login" | "signup";
  displayName?: string;
  email?: string;
  password?: string;
};

export async function GET() {
  return Response.json({ user: await getAccountUser() });
}

export async function POST(request: Request) {
  if (!sameOriginRequest(request)) return Response.json({ error: "That sign-in request was blocked. Refresh the page and try again." }, { status: 403 });
  try {
    const payload = (await request.json()) as AuthPayload;
    const action = payload.action;
    const email = normalizeEmail(payload.email ?? "");
    const password = payload.password ?? "";
    const displayName = payload.displayName?.trim().replace(/\s+/g, " ").slice(0, 80) ?? "";

    if (action !== "login" && action !== "signup") return Response.json({ error: "Choose sign in or create account." }, { status: 400 });
    if (!validEmail(email)) return Response.json({ error: "Enter a valid email address." }, { status: 400 });
    if (!validPassword(password)) return Response.json({ error: "Use a password with at least 10 characters." }, { status: 400 });
    if (action === "signup" && displayName.length < 2) return Response.json({ error: "Enter your name." }, { status: 400 });

    const attemptKey = await rateLimitKey(request, email);
    if (!(await recordAuthAttempt(attemptKey))) return Response.json({ error: "Too many attempts. Wait 15 minutes and try again." }, { status: 429 });

    await ensureDatabase();
    const db = getDb();
    const [existing] = await db.select().from(users).where(eq(users.emailKey, email)).limit(1);

    if (action === "signup") {
      if (existing) return Response.json({ error: "An account already uses that email. Choose Sign in instead." }, { status: 409 });
      const passwordDetails = await hashPassword(password);
      const user = { id: crypto.randomUUID(), email, emailKey: email, displayName, passwordSalt: passwordDetails.salt, passwordHash: passwordDetails.hash, createdAt: Date.now() };
      await db.insert(users).values(user);
      await createSession(user.id);
      await clearAuthAttempts(attemptKey);
      return Response.json({ user: { id: user.id, email: user.email, displayName: user.displayName } }, { status: 201 });
    }

    if (!existing || !(await verifyPassword(password, existing.passwordSalt, existing.passwordHash))) {
      return Response.json({ error: "The email or password is incorrect." }, { status: 401 });
    }
    await createSession(existing.id);
    await clearAuthAttempts(attemptKey);
    return Response.json({ user: { id: existing.id, email: existing.email, displayName: existing.displayName } });
  } catch (error) {
    console.error("TableChoice account request failed", error);
    const message = error instanceof Error ? error.message : "";
    if (/unique/i.test(message)) return Response.json({ error: "An account already uses that email. Choose Sign in instead." }, { status: 409 });
    return Response.json({ error: "Account access is temporarily unavailable. Please try again." }, { status: 503 });
  }
}

export async function DELETE(request: Request) {
  if (!sameOriginRequest(request)) return Response.json({ error: "That sign-out request was blocked." }, { status: 403 });
  await endCurrentSession();
  return Response.json({ signedOut: true });
}
