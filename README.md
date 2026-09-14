# TableChoice — Cloudflare version 6.5

TableChoice is a group meal pre-order website. Organisers create an event and menu, share a guest link, and download the completed choices as a venue-ready CSV. Guests can find a party by its name and date or use the shared link.

This version runs as a Cloudflare Worker, stores accounts/events/orders in Cloudflare D1, and can search restaurants with Google Places. If Google is not configured or is temporarily unavailable, it automatically falls back to OpenStreetMap Nominatim.

## What works

- Organiser sign-up, sign-in and sign-out
- Password hashing, secure session cookies and sign-in rate limiting
- Google Places restaurant lookup with OpenStreetMap and manual-entry fallbacks
- Full restaurant-menu discovery from website links, linked menu pages and PDFs
- Structured menu cards with item names, descriptions, prices and dietary labels
- Event creation with starter, main, dessert and tea/coffee choices
- Shareable guest links plus party-name/date lookup
- Guest dietary notes and repeat submissions that update the same guest
- Response deadline, organiser dashboard, event totals and venue CSV export
- Public landing, how-it-works, pricing, support, privacy and terms pages
- Self-service event and organiser-account deletion
- Automatic deletion of events, guest responses and attached uploads 60 days after the meal
- API rate limits, upload signature checks and production browser security headers
- Automatic database table setup on the first request

## First deployment from a phone

### 1. Put these files into GitHub

Open your private `tablechoice` repository on GitHub. Open **Code → Codespaces → Create codespace on main**. When the Codespace opens:

1. Upload and unzip the TableChoice package into the repository root.
2. Make sure `package.json`, `app`, `db`, `public`, `worker` and `wrangler.jsonc` are at the top level, beside `README.md`.
3. Open the Codespace terminal and run:

```bash
npm ci
npx wrangler login
npm run db:create
npm test
git add .
git commit -m "Add TableChoice Cloudflare website version 5"
git push
```

`npx wrangler login` opens Cloudflare. Approve access using the same Cloudflare account that owns `retroarcade.workers.dev`.

`npm run db:create` creates `tablechoice-db` in Western Europe and automatically adds its real database ID to `wrangler.jsonc`. Commit that updated file before pushing.

### 2. Deploy once from the Codespace

Run:

```bash
npm run deploy
```

Wrangler prints the public address. It should resemble `https://tablechoice.retroarcade.workers.dev`.

Open that address and create a test organiser account and event.

### 3. Turn on automatic GitHub deployments

In Cloudflare:

1. Go to **Workers & Pages** and open the new `tablechoice` Worker.
2. Open **Settings → Builds**.
3. Connect GitHub and select the private `tablechoice` repository.
4. Use production branch `main`.
5. If Cloudflare asks for commands, use build command `npm ci && npm run build` and deploy command `npx wrangler deploy`.
6. Save the settings.

After this, every push to `main` deploys the newest version automatically. Cloudflare keeps the Worker running; a phone, Codespace or home computer does not need to remain switched on.

## Updating later

Replace only the changed project files, then run:

```bash
npm ci
npm test
git add .
git commit -m "Update TableChoice"
git push
```

## Connect Google Places

Google Places is optional. The site continues to use OpenStreetMap until the secret is configured.

1. In Google Cloud Console, create or select a project and attach its billing account.
2. Enable **Places API (New)** for that project.
3. Create an API key. Restrict its API access to **Places API (New)**, and set conservative quotas and billing alerts.
4. In Cloudflare, open **Workers & Pages → tablechoice → Settings → Variables and Secrets**.
5. Add an encrypted secret named `GOOGLE_MAPS_API_KEY`, paste the key as its value, then save and deploy.

Never place the Google key in GitHub, `wrangler.jsonc`, client-side code, or a screenshot. TableChoice sends Google requests from the Worker, so visitors cannot read the key. Search asks Google for basic place data; the more detailed restaurant-website lookup happens only after an organiser chooses a result. As an extra cost safeguard, TableChoice allows no more than 30 uncached Google Places requests per UTC day across search and details. Search automatically falls back to OpenStreetMap after that limit is reached.

## Local development

Requirements: Node.js 22.13 or newer and a Cloudflare account.

```bash
npm ci
npm run db:create
npm run dev
```

Useful commands:

- `npm run dev` — local development server
- `npm test` — production build plus automated checks
- `npm run deploy` — build and publish to Cloudflare
- `npm run db:create` — create D1 and insert its binding into Wrangler config
- `npm run db:generate` — generate a Drizzle migration after schema changes

## Launch and data-lifecycle notes

- Keep the GitHub repository private while account code is being developed.
- Configure `support@tablechoice.app` to forward to a monitored inbox before promoting the site widely.
- The privacy notice and terms are published at `/privacy` and `/terms`; review them with a parent/guardian and a qualified Australian professional before accepting payments.
- TableChoice is currently presented as a free beta. Planned prices on `/pricing` do not collect money and must not be activated until checkout, receipts, cancellation and refund handling are implemented and tested.
- A daily Cloudflare cron runs at 03:17 UTC. It deletes events, orders and associated uploaded menus after the published 60-day retention period and clears expired operational records.
- Organisers can delete individual events from the dashboard or permanently delete their account and owned event data from `/account`.
- Email verification and password-reset emails are not included yet. Organisers should keep their passwords and event access codes safe.
- Google Places and OpenStreetMap results do not provide a complete structured menu. TableChoice follows the selected restaurant website to find a menu page or file; organisers can also paste the official menu link or upload a PDF/image.
- Restaurant websites vary, so organisers should review imported item names, descriptions, prices and dietary labels before sharing an event.
- Google Maps Platform requires a billing account and may charge when usage exceeds its current no-cost allowances. Keep a conservative quota and billing alert in place.

## Technical layout

- `app/` — pages, forms and API routes
- `db/` — D1 schema and first-run table setup
- `lib/` — event and menu helpers
- `public/` — icons and visual assets
- `worker/` — Cloudflare Worker entry point
- `wrangler.jsonc` — Cloudflare project configuration

TableChoice is built with Next.js-compatible Vinext, React, Vite, Cloudflare Workers, D1 and Drizzle ORM.
