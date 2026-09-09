import { getRawDb } from "../db";

export const GOOGLE_DAILY_REQUEST_LIMIT = 30;
export const GOOGLE_PLACES_USAGE_ID = "google-places-api";

export async function claimDailyProviderRequest(providerId: string, now = Date.now()) {
  const db = getRawDb();
  const usageDate = new Date(now).toISOString().slice(0, 10);
  const results = await db.batch([
    db.prepare("INSERT OR IGNORE INTO provider_daily_usage (id, usage_date, request_count) VALUES (?, ?, 0)").bind(providerId, usageDate),
    db.prepare(
      "UPDATE provider_daily_usage SET usage_date = ?, request_count = CASE WHEN usage_date = ? THEN request_count + 1 ELSE 1 END WHERE id = ? AND (usage_date <> ? OR request_count < ?)",
    ).bind(usageDate, usageDate, providerId, usageDate, GOOGLE_DAILY_REQUEST_LIMIT),
  ]);

  return Number(results[1]?.meta?.changes ?? 0) >= 1;
}
