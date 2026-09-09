# TableChoice — Cloudflare version 5.2

TableChoice is a group meal pre-order website. Organisers create an event and menu, share a guest link, and download the completed choices as a venue-ready CSV. Guests can find a party by its name and date or use the shared link.

This version runs as a Cloudflare Worker, stores accounts/events/orders in Cloudflare D1, and searches restaurants with OpenStreetMap Nominatim data. It does not require Google Maps or a paid server.

## What works

- Organiser sign-up, sign-in and sign-out
- Password hashing, secure session cookies and sign-in rate limiting
- Restaurant lookup using OpenStreetMap data, with manual entry as a fallback
- Full restaurant-menu discovery from website links, linked menu pages and PDFs
- Structured menu cards with item names, descriptions, prices and dietary labels
- Event creation with starter, main, dessert and tea/coffee choices
- Shareable guest links plus party-name/date lookup
- Guest dietary notes and repeat submissions that update the same guest
- Response deadline, organiser dashboard, event totals and venue CSV export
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

## Important production notes

- Keep the GitHub repository private while account code is being developed.
- The site stores names, optional email addresses, menu choices and dietary notes. Add a privacy notice before promoting it widely.
- Email verification and password-reset emails are not included yet. Organisers should keep their passwords and event access codes safe.
- OpenStreetMap/Nominatim results do not contain full menus. TableChoice follows the selected restaurant website to find a menu page or file; organisers can also paste the official menu link or upload a PDF/image.
- Restaurant websites vary, so organisers should review imported item names, descriptions, prices and dietary labels before sharing an event.
- Before large-scale public use, use a dedicated or paid geocoding provider instead of relying only on the public Nominatim service.

## Technical layout

- `app/` — pages, forms and API routes
- `db/` — D1 schema and first-run table setup
- `lib/` — event and menu helpers
- `public/` — icons and visual assets
- `worker/` — Cloudflare Worker entry point
- `wrangler.jsonc` — Cloudflare project configuration

TableChoice is built with Next.js-compatible Vinext, React, Vite, Cloudflare Workers, D1 and Drizzle ORM.
