import { eq } from "drizzle-orm";
import { ensureDatabase, getDb } from "../../../db";
import { PASSWORD_PROOF_ITERATIONS, PASSWORD_PROOF_VERSION } from "../../../lib/password-proof";
import { users } from "../../../db/schema";
import { clearAuthAttempts, createSession, endCurrentSession, fakePasswordSalt, getAccountUser, hashPasswordProof, normalizeEmail, rateLimitKey, recordAuthAttempt, requestBodyTooLarge, sameOriginRequest, sameSiteReadRequest, validEmail, validPasswordProof, validPasswordSalt, verifyPasswordProof } from "../../account-auth";

type AuthPayload = {
  action?: "login" | "signup";
  displayName?: string;
  email?: string;
  passwordProof?: string;
  passwordSalt?: string;
  passwordVersion?: string;
};

export async function GET(request: Request) {
  if (!sameSiteReadRequest(request)) return Response.json({ error: "That sign-in request was blocked." }, { status: 403 });
  const email = normalizeEmail(new URL(request.url).searchParams.get("email") ?? "");
  if (!email) return Response.json({ user: await getAccountUser() });
  if (!validEmail(email)) return Response.json({ error: "Enter a valid email address." }, { status: 400 });

  try {
    await ensureDatabase();
    const [existing] = await getDb().select({ passwordSalt: users.passwordSalt }).from(users).where(eq(users.emailKey, email)).limit(1);
    return Response.json({
      challenge: {
        salt: existing?.passwordSalt ?? await fakePasswordSalt(email),
        iterations: PASSWORD_PROOF_ITERATIONS,
        version: PASSWORD_PROOF_VERSION,
      },
    });
  } catch (error) {
    console.error("TableChoice password challenge failed", error);
    return Response.json({ error: "Sign-in setup is temporarily unavailable. Please try again." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  if (!sameOriginRequest(request)) return Response.json({ error: "That sign-in request was blocked. Refresh the page and try again." }, { status: 403 });
  if (requestBodyTooLarge(request, 16 * 1024)) return Response.json({ error: "That sign-in request is too large." }, { status: 413 });
  try {
    const payload = (await request.json()) as AuthPayload;
    const action = payload.action;
    const email = normalizeEmail(payload.email ?? "");
    const passwordProof = payload.passwordProof ?? "";
    const passwordSalt = payload.passwordSalt ?? "";
    const displayName = payload.displayName?.trim().replace(/\s+/g, " ").slice(0, 80) ?? "";

    if (action !== "login" && action !== "signup") return Response.json({ error: "Choose sign in or create account." }, { status: 400 });
    if (!validEmail(email)) return Response.json({ error: "Enter a valid email address." }, { status: 400 });
    if (payload.passwordVersion !== PASSWORD_PROOF_VERSION || !validPasswordProof(passwordProof)) return Response.json({ error: "Refresh the page and enter your password again." }, { status: 400 });
    if (action === "signup" && !validPasswordSalt(passwordSalt)) return Response.json({ error: "Refresh the page and enter your password again." }, { status: 400 });
    if (action === "signup" && displayName.length < 2) return Response.json({ error: "Enter your name." }, { status: 400 });

    const attemptKey = await rateLimitKey(request, email);
    if (!(await recordAuthAttempt(attemptKey))) return Response.json({ error: "Too many attempts. Wait 15 minutes and try again." }, { status: 429 });

    await ensureDatabase();
    const db = getDb();
    const [existing] = await db.select().from(users).where(eq(users.emailKey, email)).limit(1);

    if (action === "signup") {
      if (existing) return Response.json({ error: "An account already uses that email. Choose Sign in instead." }, { status: 409 });
      const user = { id: crypto.randomUUID(), email, emailKey: email, displayName, passwordSalt, passwordHash: await hashPasswordProof(passwordProof, passwordSalt), createdAt: Date.now() };
      await db.insert(users).values(user);
      await createSession(user.id);
      await clearAuthAttempts(attemptKey);
      return Response.json({ user: { id: user.id, email: user.email, displayName: user.displayName } }, { status: 201 });
    }

    const candidateSalt = existing?.passwordSalt ?? await fakePasswordSalt(email);
    const passwordMatches = await verifyPasswordProof(passwordProof, candidateSalt, existing?.passwordHash ?? "0".repeat(64));
    if (!existing || !passwordMatches) return Response.json({ error: "The email or password is incorrect." }, { status: 401 });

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
