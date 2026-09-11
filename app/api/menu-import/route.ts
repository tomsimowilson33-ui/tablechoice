import { emptyMenuOptions, menuItemValue, menuOptionCount, normalizeMenuItem, parseMenuText, type MenuOptions } from "../../../lib/menu";
import { fetchPublicMenu, limitedBytes, publicMenuUrl } from "../../../lib/remote-menu";

const HTML_LIMIT = 2_000_000;
const MENU_LINK = /(?:^|[\s/_-])(menus?|food|dining|eat|lunch|dinner|breakfast|dessert)(?:$|[\s/_.-])/i;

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

function menuLinks(html: string, base: URL) {
  const candidates: Array<{ url: URL; score: number }> = [];
  for (const match of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = decodeHtml(match[1]).trim();
    const label = decodeHtml(match[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    let url: URL;
    try { url = publicMenuUrl(new URL(href, base)); } catch { continue; }
    const searchable = `${label} ${url.pathname} ${url.search}`;
    if (!MENU_LINK.test(searchable)) continue;
    let score = 1;
    if (/\bmenu\b/i.test(label)) score += 10;
    if (/\.pdf(?:$|\?)/i.test(url.toString())) score += 12;
    if (/\b(?:food|dining|lunch|dinner)\b/i.test(label)) score += 4;
    if (url.hostname === base.hostname) score += 3;
    candidates.push({ url, score });
  }
  return [...new Map(candidates.sort((a, b) => b.score - a.score).map((item) => [item.url.toString(), item])).values()].slice(0, 8);
}

export function discoverMenuUrls(html: string, baseUrl: string) {
  return menuLinks(html, publicMenuUrl(baseUrl)).map(({ url }) => url.toString());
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
    const { url: rawUrl } = (await request.json()) as { url?: string };
    if (!rawUrl) return Response.json({ error: "Paste a restaurant website or menu link first." }, { status: 400 });

    const queue = [publicMenuUrl(rawUrl)];
    const visited = new Set<string>();
    let bestMenuPage: string | null = null;
    for (let attempt = 0; queue.length && attempt < 7; attempt += 1) {
      const requestedUrl = queue.shift()!;
      if (visited.has(requestedUrl.toString())) continue;
      visited.add(requestedUrl.toString());

      let fetched: Awaited<ReturnType<typeof fetchPublicMenu>>;
      try { fetched = await fetchPublicMenu(requestedUrl); } catch { continue; }
      const contentType = (fetched.response.headers.get("content-type") ?? "").toLowerCase();
      if (isDocument(fetched.finalUrl, contentType)) {
        return Response.json({ documentUrl: fetched.finalUrl.toString(), sourceUrl: fetched.finalUrl.toString() });
      }
      if (!contentType.includes("html") && !contentType.includes("text")) continue;

      const bytes = await limitedBytes(fetched.response, HTML_LIMIT);
      const html = new TextDecoder().decode(bytes);
      const options = extractMenuOptionsFromHtml(html);
      if (menuOptionCount(options) >= 3 && options.mains.length > 0) {
        return Response.json({ options, sourceUrl: fetched.finalUrl.toString() });
      }

      const candidates = menuLinks(html, fetched.finalUrl);
      if (!bestMenuPage && candidates[0]) bestMenuPage = candidates[0].url.toString();
      for (const candidate of candidates) {
        if (!visited.has(candidate.url.toString()) && !queue.some((queued) => queued.toString() === candidate.url.toString())) queue.push(candidate.url);
      }
    }

    if (bestMenuPage) return Response.json({ sourceUrl: bestMenuPage, options: emptyMenuOptions(), previewOnly: true });
    return Response.json({ error: "TableChoice could not find a menu page on that website. Paste the direct Menu link, or upload the restaurant’s PDF or image." }, { status: 422 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return Response.json({ error: message || "That menu could not be read. Check the link or upload the menu file." }, { status: 422 });
  }
}
