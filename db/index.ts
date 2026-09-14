import { env } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "./schema";

let schemaReady: Promise<void> | null = null;

const INITIAL_SCHEMA = `
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  party_name TEXT NOT NULL,
  party_key TEXT NOT NULL,
  event_date TEXT NOT NULL,
  venue_name TEXT NOT NULL,
  venue_address TEXT,
  osm_place_id TEXT,
  menu_url TEXT,
  menu_links TEXT NOT NULL DEFAULT '[]',
  meal_type TEXT NOT NULL DEFAULT 'dinner',
  invited_guests TEXT NOT NULL DEFAULT '[]',
  restaurant_email TEXT,
  response_deadline TEXT,
  organizer_user_id TEXT,
  organizer_email TEXT,
  brand_color TEXT NOT NULL DEFAULT '#173f32',
  logo_url TEXT,
  starters TEXT NOT NULL,
  mains TEXT NOT NULL,
  desserts TEXT NOT NULL,
  hot_drinks TEXT NOT NULL,
  access_salt TEXT NOT NULL,
  access_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_events_party_date ON events (party_key, event_date);
CREATE INDEX IF NOT EXISTS idx_events_organizer_user_id ON events (organizer_user_id);
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  guest_name TEXT NOT NULL,
  guest_key TEXT NOT NULL,
  guest_email TEXT,
  starter TEXT NOT NULL,
  main TEXT NOT NULL,
  dessert TEXT NOT NULL,
  hot_drink TEXT NOT NULL,
  dietary_notes TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_event_guest ON orders (event_id, guest_key);
CREATE INDEX IF NOT EXISTS idx_orders_event_id ON orders (event_id);
CREATE TABLE IF NOT EXISTS venue_cache (
  query_key TEXT PRIMARY KEY,
  response_json TEXT NOT NULL,
  cached_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS provider_state (
  id TEXT PRIMARY KEY,
  last_request_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS provider_daily_usage (
  id TEXT PRIMARY KEY,
  usage_date TEXT NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS menu_documents (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_menu_documents_owner_user_id ON menu_documents (owner_user_id);
CREATE TABLE IF NOT EXISTS menu_document_chunks (
  document_id TEXT NOT NULL,
  chunk_index INTEGER NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (document_id, chunk_index)
);
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  email_key TEXT NOT NULL,
  display_name TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_key ON users (email_key);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions (expires_at);
CREATE TABLE IF NOT EXISTS auth_rate_limits (
  key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  window_started_at INTEGER NOT NULL
);
`;

export function getDb() {
  if (!env.DB) {
    throw new Error(
      "Cloudflare D1 binding `DB` is unavailable. Create the database with `npm run db:create` before deploying."
    );
  }

  return drizzle(env.DB, { schema });
}

export function getRawDb() {
  if (!env.DB) {
    throw new Error("Cloudflare D1 binding `DB` is unavailable.");
  }
  return env.DB;
}

export async function ensureDatabase() {
  const db = getRawDb();
  if (!schemaReady) {
    const executableSchema = INITIAL_SCHEMA.split(";")
      .map((statement) => statement.replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .map((statement) => `${statement};`)
      .join("\n");
    schemaReady = db.exec(executableSchema).then(async () => {
      const columns = await db.prepare("PRAGMA table_info(events)").all<{ name: string }>();
      const existing = new Set((columns.results ?? []).map((column: { name: string }) => column.name));
      if (!existing.has("menu_links")) await db.exec("ALTER TABLE events ADD COLUMN menu_links TEXT NOT NULL DEFAULT '[]';");
      if (!existing.has("meal_type")) await db.exec("ALTER TABLE events ADD COLUMN meal_type TEXT NOT NULL DEFAULT 'dinner';");
      if (!existing.has("invited_guests")) await db.exec("ALTER TABLE events ADD COLUMN invited_guests TEXT NOT NULL DEFAULT '[]';");
      if (!existing.has("restaurant_email")) await db.exec("ALTER TABLE events ADD COLUMN restaurant_email TEXT;");
    }).then(() => undefined).catch((error: unknown) => {
      schemaReady = null;
      throw error;
    });
  }
  await schemaReady;
}
