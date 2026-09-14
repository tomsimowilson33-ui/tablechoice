/** Cloudflare Worker entry point for TableChoice. */
import handler from "vinext/server/app-router-entry";
import { purgeExpiredData } from "../lib/data-lifecycle";

interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  AUTH_PEPPER: string;
  GOOGLE_MAPS_API_KEY?: string;
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

const worker = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const response = await handler.fetch(request, env, ctx);
    const headers = new Headers(response.headers);
    headers.set("x-content-type-options", "nosniff");
    headers.set("referrer-policy", "strict-origin-when-cross-origin");
    headers.set("x-frame-options", "SAMEORIGIN");
    headers.set("permissions-policy", "camera=(), geolocation=(), microphone=(self), payment=()");
    headers.set("cross-origin-opener-policy", "same-origin");
    headers.set("content-security-policy", "default-src 'self'; base-uri 'self'; object-src 'self' blob:; frame-ancestors 'self'; form-action 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self'; frame-src 'self' https:");
    if (new URL(request.url).protocol === "https:") headers.set("strict-transport-security", "max-age=31536000; includeSubDomains");
    if (/^\/api\/(?:auth|events|orders|menu-options)(?:\/|$)/.test(new URL(request.url).pathname)) headers.set("cache-control", "no-store");
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  },
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(purgeExpiredData(env.DB));
  },
};

export default worker;
