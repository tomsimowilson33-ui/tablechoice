import { and, eq, gt } from "drizzle-orm";
import { env } from "cloudflare:workers";
import { cookies } from "next/headers";
import { ensureDatabase, getDb, getRawDb } from "../db";
import { PASSWORD_PROOF_VERSION } from "../lib/password-proof";
import { sessions, users } from "../db/schema";

export type AccountUser = {
  id: string;
  displayName: string;
  email: string;
};

const SESSION_COOKIE = "tablechoice_session";
const SESSION_LIFETIME_SECONDS = 30 * 24 * 60 * 60;

function bytesToHex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function randomHex(length = 24) {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(length)));
}

async function sha256(value: string) {
  return bytesToHex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
}

function secureEqual(left: string, right: string) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}

function getAuthPepper() {
  const pepper = (env as unknown as { AUTH_PEPPER?: string }).AUTH_PEPPER;
  if (!pepper) throw new Error("Cloudflare secret `AUTH_PEPPER` is unavailable.");
  return pepper;
}

async function hmacSha256(value: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(getAuthPepper()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return bytesToHex(new Uint8Array(signature));
}

export function normalizeEmail(value: string) {
  return value.trim().toLowerCase();
}

export function validEmail(value: string) {
  return value.length <= 160 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function validPasswordProof(value: string) {
  return /^[0-9a-f]{64}$/i.test(value);
}

export function validPasswordSalt(value: string) {
  return /^[0-9a-f]{48}$/i.test(value);
}

export function sameOriginRequest(request: Request) {
  const origin = request.headers.get("origin");
  return Boolean(origin && origin === new URL(request.url).origin);
}

export function sameSiteReadRequest(request: Request) {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite === "cross-site") return false;
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
}

export function requestBodyTooLarge(request: Request, maximumBytes: number) {
  const declared = Number(request.headers.get("content-length") ?? "0");
  return Number.isFinite(declared) && declared > maximumBytes;
}

export async function hashPasswordProof(proof: string, salt: string) {
  return hmacSha256(`${PASSWORD_PROOF_VERSION}\n${salt}\n${proof}`);
}

export async function verifyPasswordProof(proof: string, salt: string, expectedHash: string) {
  return secureEqual(await hashPasswordProof(proof, salt), expectedHash);
}

export async function fakePasswordSalt(email: string) {
  return (await hmacSha256(`tablechoice-fake-salt\n${email}`)).slice(0, 48);
}

export async function getAccountUser(): Promise<AccountUser | null> {
  try {
    const token = (await cookies()).get(SESSION_COOKIE)?.value;
    if (!token) return null;
    await ensureDatabase();
    const db = getDb();
    const tokenHash = await sha256(token);
    const [row] = await db
      .select({ id: users.id, displayName: users.displayName, email: users.email })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, Date.now())))
      .limit(1);
    return row ?? null;
  } catch {
    return null;
  }
}

export async function createSession(userId: string) {
  await ensureDatabase();
  const token = `${randomHex(32)}${randomHex(16)}`;
  const now = Date.now();
  await getDb().insert(sessions).values({ tokenHash: await sha256(token), userId, createdAt: now, expiresAt: now + SESSION_LIFETIME_SECONDS * 1000 });
  (await cookies()).set({
    name: SESSION_COOKIE,
    value: token,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_LIFETIME_SECONDS,
  });
}

export async function endCurrentSession() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (token) {
    try {
      await ensureDatabase();
      await getDb().delete(sessions).where(eq(sessions.tokenHash, await sha256(token)));
    } catch {
      // Clearing the browser cookie still signs the user out if the database is unavailable.
    }
  }
  cookieStore.set({ name: SESSION_COOKIE, value: "", httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 0 });
}

export async function rateLimitKey(request: Request, email: string) {
  const address = request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  return sha256(`${address}\n${email}`);
}

export async function recordAuthAttempt(key: string) {
  return recordLimitedRequest(key, 10, 15 * 60 * 1000);
}

export async function recordLimitedRequest(key: string, maximumAttempts: number, windowMs: number) {
  await ensureDatabase();
  const db = getRawDb();
  const now = Date.now();
  const windowStart = now - windowMs;
  const current = await db.prepare("SELECT attempts, window_started_at FROM auth_rate_limits WHERE key = ?").bind(key).first<{ attempts: number; window_started_at: number }>();
  if (!current || Number(current.window_started_at) < windowStart) {
    await db.prepare("INSERT INTO auth_rate_limits (key, attempts, window_started_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET attempts = 1, window_started_at = excluded.window_started_at").bind(key, now).run();
    return true;
  }
  if (Number(current.attempts) >= maximumAttempts) return false;
  await db.prepare("UPDATE auth_rate_limits SET attempts = attempts + 1 WHERE key = ?").bind(key).run();
  return true;
}

export async function consumeRequestLimit(request: Request, scope: string, maximumAttempts: number, windowMs: number) {
  return recordLimitedRequest(await rateLimitKey(request, `request:${scope}`), maximumAttempts, windowMs);
}

export async function clearAuthAttempts(key: string) {
  try {
    await getRawDb().prepare("DELETE FROM auth_rate_limits WHERE key = ?").bind(key).run();
  } catch {
    // Rate-limit cleanup must not block a successful sign-in.
  }
}
