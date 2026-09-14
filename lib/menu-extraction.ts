import type { MenuKind } from "./events";
import { emptyMenuOptions, menuItemValue, normalizeMenuItem, parseMenuEditorLine, parseMenuText, type MenuItem, type MenuOptions } from "./menu";

const MENU_PDF_LIMIT = 8 * 1024 * 1024;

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
  if (["AUD", "USD", "NZD", "CAD"].includes(String(currency))) return "$";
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

export function mergeMenuOptions(...menus: MenuOptions[]) {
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

function loosePricedItems(text: string) {
  const items: MenuItem[] = [];
  const seen = new Set<string>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.normalize("NFKC").replace(/[\uFFFD\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim();
    if (line.length < 3 || line.length > 180 || !/(?:\$|£|€)\s*\d|\s\d{1,3}(?:[.,]\d{1,2})?\s*$/.test(line)) continue;
    const item = parseMenuEditorLine(line);
    if (!item?.price || item.name.length < 2) continue;
    const identity = menuItemValue(item).toLowerCase();
    if (seen.has(identity)) continue;
    seen.add(identity);
    items.push(item);
    if (items.length >= 80) break;
  }
  return items;
}

function applyMenuKindFallback(options: MenuOptions, text: string, kind: MenuKind) {
  const loose = loosePricedItems(text);
  if (!loose.length) return options;
  if (kind === "drinks" && !options.hotDrinks.length) return mergeMenuOptions(options, { ...emptyMenuOptions(), hotDrinks: loose });
  if (kind === "dessert" && !options.desserts.length) return mergeMenuOptions(options, { ...emptyMenuOptions(), desserts: loose });
  const foodCount = options.starters.length + options.mains.length + options.desserts.length;
  if (["food", "breakfast", "brunch", "lunch", "dinner", "other"].includes(kind) && foodCount === 0) return mergeMenuOptions(options, { ...emptyMenuOptions(), mains: loose });
  return options;
}

export function extractMenuOptionsFromHtml(html: string, kind: MenuKind = "food") {
  const text = visibleText(html);
  return applyMenuKindFallback(mergeMenuOptions(parseMenuText(jsonLdMenuText(html)), parseMenuText(text)), text, kind);
}

export async function extractMenuOptionsFromPdf(bytes: Uint8Array, kind: MenuKind = "food") {
  if (!bytes.byteLength || bytes.byteLength > MENU_PDF_LIMIT) return emptyMenuOptions();
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(bytes, { maxImageSize: 16_777_216 });
  try {
    if (pdf.numPages > 20) return emptyMenuOptions();
    const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Menu text extraction timed out.")), 7_000));
    const result = await Promise.race([extractText(pdf, { mergePages: true }), timeout]);
    const text = Array.isArray(result.text) ? result.text.join("\n") : result.text;
    return applyMenuKindFallback(parseMenuText(text), text, kind);
  } finally {
    const destroy = (pdf as unknown as { destroy?: () => Promise<void> }).destroy;
    if (destroy) await destroy.call(pdf).catch(() => undefined);
  }
}
