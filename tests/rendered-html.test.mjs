import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("includes the complete TableChoice guest and organiser flows", async () => {
  const source = await readFile(new URL("../app/table-choice-app.tsx", import.meta.url), "utf8");
  assert.match(source, /Find your party/);
  assert.match(source, /Save all choices/);
  assert.match(source, /Create an event/);
  assert.match(source, /Find a restaurant/);
  assert.match(source, /Google Places/);
  assert.match(source, /OpenStreetMap contributors/);
  assert.match(source, /Invite guests/);
  assert.match(source, /PDF or image menu/);
  assert.match(source, /Find all menus/);
  assert.match(source, /Reservation meal/);
  assert.match(source, /Keep in mind: this is a/);
  assert.match(source, /Menu shown/);
  assert.match(source, /Choice deadline/);
  assert.match(source, /Share reminder/);
  assert.match(source, /Venue CSV/);
  assert.match(source, /Restaurant colour/);
  assert.match(source, /Version 6\.5/);
  assert.match(source, /Return to review/);
  assert.match(source, /Stop listening/);
  assert.match(source, /Read exact menu/);
  assert.match(source, /You are currently choosing your/);
  assert.match(source, /resolveSpeechAlternatives/);
  assert.match(source, /setStepIndex\(eventCourses\(saved\.event\)\.length\)/);
  assert.match(source, /Personal links, QR codes and progress/);
  assert.doesNotMatch(source, /Demo ready|WILSON26|Wilson Party|Bartons Mill/);
});

test("production event routes contain no built-in demo event", async () => {
  const eventSource = await readFile(new URL("../app/api/events/route.ts", import.meta.url), "utf8");
  const orderSource = await readFile(new URL("../app/api/orders/route.ts", import.meta.url), "utf8");
  const modelSource = await readFile(new URL("../lib/events.ts", import.meta.url), "utf8");

  assert.doesNotMatch(`${eventSource}\n${orderSource}\n${modelSource}`, /demoEvent|DEMO_CODE|demo-wilson/);
});

test("Cloudflare version has portable account security and no Sites-only sign-in", async () => {
  const appSource = await readFile(new URL("../app/table-choice-app.tsx", import.meta.url), "utf8");
  const authSource = await readFile(new URL("../app/account-auth.ts", import.meta.url), "utf8");
  const authRoute = await readFile(new URL("../app/api/auth/route.ts", import.meta.url), "utf8");
  const workerConfig = await readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8");

  assert.match(appSource, /Create account/);
  assert.match(appSource, /Sign in/);
  const passwordProofSource = await readFile(new URL("../lib/password-proof.ts", import.meta.url), "utf8");
  assert.match(passwordProofSource, /PBKDF2/);
  assert.match(authSource, /HMAC/);
  assert.match(authSource, /httpOnly: true/);
  assert.match(authRoute, /recordAuthAttempt/);
  assert.match(appSource, /guest-order-workspace/);
  assert.match(appSource, /None for this section/);
  assert.match(appSource, /Version 6\.5/);
  assert.match(workerConfig, /"name": "tablechoice"/);
  assert.doesNotMatch(`${appSource}\n${authSource}\n${authRoute}`, /signin-with-chatgpt|oai-authenticated-user/);
});

test("Google Places stays server-side and uses a lower-cost two-step lookup", async () => {
  const searchSource = await readFile(new URL("../app/api/venues/search/route.ts", import.meta.url), "utf8");
  const detailsSource = await readFile(new URL("../app/api/venues/details/route.ts", import.meta.url), "utf8");
  const quotaSource = await readFile(new URL("../lib/provider-quota.ts", import.meta.url), "utf8");
  const dbSource = await readFile(new URL("../db/index.ts", import.meta.url), "utf8");
  const workerSource = await readFile(new URL("../worker/index.ts", import.meta.url), "utf8");

  assert.match(searchSource, /GOOGLE_MAPS_API_KEY/);
  assert.match(searchSource, /places:autocomplete/);
  assert.match(searchSource, /suggestions\.placePrediction/);
  assert.doesNotMatch(searchSource, /places\.websiteUri/);
  assert.match(detailsSource, /websiteUri/);
  assert.match(detailsSource, /id,websiteUri,googleMapsUri/);
  assert.match(searchSource, /claimDailyProviderRequest/);
  assert.match(detailsSource, /claimDailyProviderRequest/);
  assert.match(quotaSource, /GOOGLE_DAILY_REQUEST_LIMIT = 30/);
  assert.match(dbSource, /provider_daily_usage/);
  assert.match(workerSource, /GOOGLE_MAPS_API_KEY\?: string/);
});

test("write routes require a same-origin browser request", async () => {
  const eventSource = await readFile(new URL("../app/api/events/route.ts", import.meta.url), "utf8");
  const orderSource = await readFile(new URL("../app/api/orders/route.ts", import.meta.url), "utf8");
  const authRoute = await readFile(new URL("../app/api/auth/route.ts", import.meta.url), "utf8");

  assert.match(eventSource, /sameOriginRequest\(request\)/);
  assert.match(orderSource, /sameOriginRequest\(request\)/);
  assert.match(authRoute, /sameOriginRequest\(request\)/);
  assert.match(await readFile(new URL("../app/api/menu-import/route.ts", import.meta.url), "utf8"), /sameOriginRequest\(request\)/);
  assert.match(await readFile(new URL("../app/api/menu-document/route.ts", import.meta.url), "utf8"), /sameOriginRequest\(request\)/);
  assert.match(await readFile(new URL("../app/api/menu-options/route.ts", import.meta.url), "utf8"), /sameOriginRequest\(request\)/);
});

test("publishes launch trust pages and enforces the data lifecycle", async () => {
  const pages = await Promise.all(["privacy", "terms", "pricing", "support", "how-it-works"].map((page) => readFile(new URL(`../app/${page}/page.tsx`, import.meta.url), "utf8")));
  const lifecycle = await readFile(new URL("../lib/data-lifecycle.ts", import.meta.url), "utf8");
  const worker = await readFile(new URL("../worker/index.ts", import.meta.url), "utf8");
  const config = await readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8");
  const accountRoute = await readFile(new URL("../app/api/account/route.ts", import.meta.url), "utf8");
  const site = await readFile(new URL("../lib/site.ts", import.meta.url), "utf8");

  assert.match(pages.join("\n"), /Privacy policy/);
  assert.match(pages.join("\n"), /Terms of use/);
  assert.match(pages.join("\n"), /Free beta/);
  assert.match(`${pages.join("\n")}\n${site}`, /support@tablechoice\.app/);
  assert.match(lifecycle, /EVENT_RETENTION_DAYS/);
  assert.match(worker, /purgeExpiredData/);
  assert.match(worker, /content-security-policy/);
  assert.match(config, /17 3 \* \* \*/);
  assert.match(accountRoute, /deleteEventData/);
});
