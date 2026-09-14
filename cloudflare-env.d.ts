declare namespace Cloudflare {
  interface Env {
    ASSETS: Fetcher;
    DB: D1Database;
    AUTH_PEPPER: string;
    GOOGLE_MAPS_API_KEY?: string;
  }
}
