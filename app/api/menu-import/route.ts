import { emptyMenuOptions, menuOptionCount } from "../../../lib/menu";
import { MENU_KINDS, type EventMenu, type MenuKind } from "../../../lib/events";
import { extractMenuOptionsFromHtml as extractHtmlOptions, extractMenuOptionsFromPdf, mergeMenuOptions } from "../../../lib/menu-extraction";
import { fetchPublicMenu, limitedBytes, publicMenuUrl } from "../../../lib/remote-menu";

const HTML_LIMIT = 2_000_000;
const MENU_LINK = /(?:^|[\s/_-])(menus?|food|dining|eat|lunch|dinner|breakfast|brunch|desserts?|sweets?|drinks?|beverages?|wine|cocktails?|bar|high[\s_-]*tea)(?:$|[\s/_.-])/i;

function decodeHtml(text: string) {
  return text
    .replace(/&amp;/gi, "&")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&pound;/gi, "£")
    .replace(/&euro;/gi, "€")
    .replace(/&ndash;|&mdash;/gi, "–")
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)));
}

function inferredMenuKind(label: string, url: URL): MenuKind {
  const text = `${label} ${url.pathname} ${url.search}`.toLowerCase();
  if (/\b(?:drinks?|beverages?|wines?|cocktails?|bar)\b/.test(text)) return "drinks";
  if (/\b(?:desserts?|sweets?)\b/.test(text)) return "dessert";
  if (/\bbreakfast\b/.test(text)) return "breakfast";
  if (/\bbrunch\b/.test(text)) return "brunch";
  if (/\blunch\b/.test(text)) return "lunch";
  if (/\bdinner\b/.test(text)) return "dinner";
  return "food";
}

function menuLabel(label: string, kind: MenuKind) {
  const cleaned = label.replace(/\s+/g, " ").trim().slice(0, 80);
  if (cleaned && !/^(?:view|download|our)?\s*menus?$/i.test(cleaned)) return cleaned;
  const labels: Record<MenuKind, string> = { food: "Food menu", breakfast: "Breakfast menu", brunch: "Brunch menu", lunch: "Lunch menu", dinner: "Dinner menu", dessert: "Dessert menu", drinks: "Drinks menu", other: "Restaurant menu" };
  return labels[kind];
}

function locationTokens(value: string) {
  const afterDash = value.split(/\s[-–—]\s/).pop() ?? value;
  return afterDash.toLowerCase().match(/[a-z]{4,}/g)?.filter((word) => !["restaurant", "street", "road", "australia", "south", "wales"].includes(word)) ?? [];
}

function menuLinks(html: string, base: URL, venueHint = "") {
  const candidates: Array<{ url: URL; score: number; label: string; kind: MenuKind; isMenu: boolean }> = [];
  const venueTokens = locationTokens(venueHint);
  for (const match of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = decodeHtml(match[1]).trim();
    const label = decodeHtml(match[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    let url: URL;
    try { url = publicMenuUrl(new URL(href, base)); } catch { continue; }
    const searchable = `${label} ${url.pathname} ${url.search}`;
    const isMenu = MENU_LINK.test(searchable);
    const locationSearchable = `${label} ${url.pathname}`.toLowerCase();
    const isLocation = !isMenu && venueTokens.some((token) => new RegExp(`(?:^|[^a-z])${token}(?:$|[^a-z])`, "i").test(locationSearchable));
    if (!isMenu && !isLocation) continue;
    let score = 1;
    if (/\bmenu\b/i.test(label)) score += 10;
    if (/\.pdf(?:$|\?)/i.test(url.toString())) score += 12;
    if (/\b(?:food|dining|lunch|dinner)\b/i.test(label)) score += 4;
    if (/\b(?:drinks?|beverages?|wine|cocktails?|desserts?|breakfast|brunch)\b/i.test(searchable)) score += 6;
    if (isLocation) score += 15;
    if (url.hostname === base.hostname) score += 3;
    const kind = inferredMenuKind(label, url);
    candidates.push({ url, score, label: isMenu ? menuLabel(label, kind) : label || "Selected location", kind, isMenu });
  }
  return [...new Map(candidates.sort((a, b) => b.score - a.score).map((item) => [item.url.toString(), item])).values()].slice(0, 8);
}

export function discoverMenuUrls(html: string, baseUrl: string) {
  return menuLinks(html, publicMenuUrl(baseUrl)).filter((candidate) => candidate.isMenu).map(({ url }) => url.toString());
}

export function discoverMenuCandidates(html: string, baseUrl: string, venueHint = "") {
  return menuLinks(html, publicMenuUrl(baseUrl), venueHint).map(({ url, label, kind, isMenu }) => ({ url: url.toString(), label, kind, isMenu }));
}

function normalizedMenu(entry: { url: URL; label: string; kind: MenuKind }): EventMenu {
  return { url: entry.url.toString(), label: entry.label, kind: MENU_KINDS.includes(entry.kind) ? entry.kind : "food" };
}

export function extractMenuOptionsFromHtml(html: string) {
  return extractHtmlOptions(html);
}

function isDocument(url: URL, contentType: string) {
  return contentType.includes("application/pdf") || contentType.startsWith("image/") || /\.(?:pdf|png|jpe?g|webp)(?:$|\?)/i.test(url.toString());
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) {
    return Response.json({ error: "That request was blocked. Refresh the page and try again." }, { status: 403 });
  }
  try {
    const { url: rawUrl, venueHint = "" } = (await request.json()) as { url?: string; venueHint?: string };
    if (!rawUrl) return Response.json({ error: "Paste a restaurant website or menu link first." }, { status: 400 });

    const firstUrl = publicMenuUrl(rawUrl);
    const queue: Array<{ url: URL; label: string; kind: MenuKind; discovered: boolean }> = [{ url: firstUrl, label: "Restaurant menu", kind: inferredMenuKind("", firstUrl), discovered: false }];
    const visited = new Set<string>();
    const found = new Map<string, EventMenu>();
    let options = emptyMenuOptions();
    let analysedDocuments = 0;
    for (let attempt = 0; queue.length && attempt < 14; attempt += 1) {
      const queued = queue.shift()!;
      const requestedUrl = queued.url;
      if (visited.has(requestedUrl.toString())) continue;
      visited.add(requestedUrl.toString());

      let fetched: Awaited<ReturnType<typeof fetchPublicMenu>>;
      try { fetched = await fetchPublicMenu(requestedUrl); } catch { continue; }
      const contentType = (fetched.response.headers.get("content-type") ?? "").toLowerCase();
      if (isDocument(fetched.finalUrl, contentType)) {
        const menu = normalizedMenu({ ...queued, url: fetched.finalUrl });
        found.set(menu.url, menu);
        const isPdf = contentType.includes("application/pdf") || /\.pdf(?:$|\?)/i.test(fetched.finalUrl.toString());
        if (isPdf && analysedDocuments < 4) {
          analysedDocuments += 1;
          try {
            const documentBytes = await limitedBytes(fetched.response, 8 * 1024 * 1024);
            options = mergeMenuOptions(options, await extractMenuOptionsFromPdf(documentBytes, menu.kind));
          } catch { /* The original menu remains attached even if its text cannot be extracted. */ }
        }
        continue;
      }
      if (!contentType.includes("html") && !contentType.includes("text")) continue;

      const bytes = await limitedBytes(fetched.response, HTML_LIMIT);
      const html = new TextDecoder().decode(bytes);
      const pageOptions = extractHtmlOptions(html, queued.kind);
      options = mergeMenuOptions(options, pageOptions);
      const candidates = menuLinks(html, fetched.finalUrl, venueHint.slice(0, 240));
      const looksLikeMenuPage = queued.discovered || MENU_LINK.test(`${fetched.finalUrl.pathname} ${fetched.finalUrl.search}`) || menuOptionCount(pageOptions) > 0;
      if (looksLikeMenuPage) {
        const menu = normalizedMenu({ ...queued, url: fetched.finalUrl });
        found.set(menu.url, menu);
      }
      for (const candidate of candidates) {
        if (!visited.has(candidate.url.toString()) && !queue.some((item) => item.url.toString() === candidate.url.toString())) queue.push({ ...candidate, discovered: candidate.isMenu });
      }
    }

    const menus = [...found.values()].slice(0, 12);
    if (menus.length) return Response.json({ menus, sourceUrl: menus[0].url, documentUrl: menus.length === 1 && /\.(?:pdf|png|jpe?g|webp)(?:$|\?)/i.test(menus[0].url) ? menus[0].url : undefined, options, previewOnly: menuOptionCount(options) === 0 });
    return Response.json({ error: "TableChoice could not find a menu page on that website. Paste the direct Menu link, or upload the restaurant’s PDF or image." }, { status: 422 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return Response.json({ error: message || "That menu could not be read. Check the link or upload the menu file." }, { status: 422 });
  }
}
