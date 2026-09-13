import { emptyMenuOptions, menuItemValue, normalizeMenuItem, parseMenuText, type MenuOptions } from "../../../lib/menu";
import { MENU_KINDS, type EventMenu, type MenuKind } from "../../../lib/events";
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

function visibleText(html: string) {
  return decodeHtml(
    html
      .replace(/<!--([\s\S]*?)-->/g, " ")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
      .replace(/<(?:br|hr)\s*\/?>/gi, "\n")
      .replace(/<\/(?:p|div|li|h[1-6]|section|article|tr|td|dt|dd)>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .split(/\n+/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

function currencySymbol(currency: unknown) {
  if (currency === "GBP") return "£";
  if (currency === "EUR") return "€";
  if (currency === "AUD" || currency === "USD" || currency === "NZD" || currency === "CAD") return "$";
  return "";
}

function offerPrice(offer: unknown) {
  const offers = Array.isArray(offer) ? offer : [offer];
  for (const entry of offers) {
    if (!entry || typeof entry !== "object") continue;
    const source = entry as Record<string, unknown>;
    const specification = source.priceSpecification && typeof source.priceSpecification === "object" ? source.priceSpecification as Record<string, unknown> : null;
    const price = source.price ?? specification?.price;
    const currency = source.priceCurrency ?? specification?.priceCurrency;
    if (typeof price === "number" || typeof price === "string") return `${currencySymbol(currency)}${String(price).trim()}`;
  }
  return "";
}

function jsonLdMenuText(html: string) {
  const lines: string[] = [];
  const scripts = html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);

  function visit(value: unknown, section = "") {
    if (Array.isArray(value)) {
      for (const item of value) visit(item, section);
      return;
    }
    if (!value || typeof value !== "object") return;
    const node = value as Record<string, unknown>;
    const types = Array.isArray(node["@type"]) ? node["@type"] : [node["@type"]];
    const isSection = types.some((type) => type === "MenuSection");
    const isItem = types.some((type) => type === "MenuItem");
    const nextSection = isSection && typeof node.name === "string" ? node.name : section;

    if (isSection && nextSection) lines.push(nextSection);
    if (isItem && typeof node.name === "string") {
      const price = offerPrice(node.offers);
      lines.push(`${node.name}${price ? ` ${price}` : ""}`);
      if (typeof node.description === "string") lines.push(node.description);
      return;
    }

    for (const key of ["hasMenuSection", "hasMenuItem", "hasMenu", "mainEntity", "@graph"]) {
      if (node[key]) visit(node[key], nextSection);
    }
  }

  for (const match of scripts) {
    try { visit(JSON.parse(decodeHtml(match[1]))); } catch { /* Ignore invalid third-party metadata. */ }
  }
  return lines.join("\n");
}

function mergeOptions(...menus: MenuOptions[]) {
  const merged = emptyMenuOptions();
  for (const key of Object.keys(merged) as Array<keyof MenuOptions>) {
    const seen = new Set<string>();
    for (const menu of menus) {
      for (const value of menu[key]) {
        const item = normalizeMenuItem(value);
        if (!item) continue;
        const identity = menuItemValue(item).toLowerCase();
        if (seen.has(identity)) continue;
        seen.add(identity);
        merged[key].push(item);
        if (merged[key].length >= 80) break;
      }
    }
  }
  return merged;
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
  return mergeOptions(parseMenuText(jsonLdMenuText(html)), parseMenuText(visibleText(html)));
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
        continue;
      }
      if (!contentType.includes("html") && !contentType.includes("text")) continue;

      const bytes = await limitedBytes(fetched.response, HTML_LIMIT);
      const html = new TextDecoder().decode(bytes);
      const candidates = menuLinks(html, fetched.finalUrl, venueHint.slice(0, 240));
      const looksLikeMenuPage = queued.discovered || MENU_LINK.test(`${fetched.finalUrl.pathname} ${fetched.finalUrl.search}`) || extractMenuOptionsFromHtml(html).mains.length > 0;
      if (looksLikeMenuPage) {
        const menu = normalizedMenu({ ...queued, url: fetched.finalUrl });
        found.set(menu.url, menu);
      }
      for (const candidate of candidates) {
        if (!visited.has(candidate.url.toString()) && !queue.some((item) => item.url.toString() === candidate.url.toString())) queue.push({ ...candidate, discovered: candidate.isMenu });
      }
    }

    const menus = [...found.values()].slice(0, 12);
    if (menus.length) return Response.json({ menus, sourceUrl: menus[0].url, documentUrl: menus.length === 1 && /\.(?:pdf|png|jpe?g|webp)(?:$|\?)/i.test(menus[0].url) ? menus[0].url : undefined, options: emptyMenuOptions(), previewOnly: true });
    return Response.json({ error: "TableChoice could not find a menu page on that website. Paste the direct Menu link, or upload the restaurant’s PDF or image." }, { status: 422 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return Response.json({ error: message || "That menu could not be read. Check the link or upload the menu file." }, { status: 422 });
  }
}
