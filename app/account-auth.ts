import { and, eq, gt } from "drizzle-orm";
import { cookies } from "next/headers";
import { ensureDatabase, getDb, getRawDb } from "../db";
import { sessions, users } from "../db/schema";

export type AccountUser = {
  id: string;
  displayName: string;
  email: string;
};

const SESSION_COOKIE = "tablechoice_session";
const SESSION_LIFETIME_SECONDS = 30 * 24 * 60 * 60;
const PASSWORD_ITERATIONS = 310_000;

function bytesToHex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(value: string) {
  if (!/^[0-9a-f]+$/i.test(value) || value.length % 2) throw new Error("Invalid encoded value.");
  return new Uint8Array(value.match(/.{2}/g)!.map((pair) => Number.parseInt(pair, 16)));
}

function randomHex(length = 24) {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(length)));
}

async function sha256(value: string) {
  return bytesToHex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
}

async function derivePasswordHash(password: string, salt: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: hexToBytes(salt), iterations: PASSWORD_ITERATIONS }, key, 256);
  return bytesToHex(new Uint8Array(bits));
}

function secureEqual(left: string, right: string) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}

export function normalizeEmail(value: string) {
  return value.trim().toLowerCase();
}

export function validEmail(value: string) {
  return value.length <= 160 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function validPassword(value: string) {
  return value.length >= 10 && value.length <= 200;
}

export function sameOriginRequest(request: Request) {
  const origin = request.headers.get("origin");
  return Boolean(origin && origin === new URL(request.url).origin);
}

export async function hashPassword(password: string, salt = randomHex()) {
  return { salt, hash: await derivePasswordHash(password, salt) };
}

export async function verifyPassword(password: string, salt: string, expectedHash: string) {
  return secureEqual(await derivePasswordHash(password, salt), expectedHash);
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
  await ensureDatabase();
  const db = getRawDb();
  const now = Date.now();
  const windowStart = now - 15 * 60 * 1000;
  const current = await db.prepare("SELECT attempts, window_started_at FROM auth_rate_limits WHERE key = ?").bind(key).first<{ attempts: number; window_started_at: number }>();
  if (!current || Number(current.window_started_at) < windowStart) {
    await db.prepare("INSERT INTO auth_rate_limits (key, attempts, window_started_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET attempts = 1, window_started_at = excluded.window_started_at").bind(key, now).run();
    return true;
  }
  if (Number(current.attempts) >= 10) return false;
  await db.prepare("UPDATE auth_rate_limits SET attempts = attempts + 1 WHERE key = ?").bind(key).run();
  return true;
}

export async function clearAuthAttempts(key: string) {
  try {
    await getRawDb().prepare("DELETE FROM auth_rate_limits WHERE key = ?").bind(key).run();
  } catch {
    // Rate-limit cleanup must not block a successful sign-in.
  }
}
