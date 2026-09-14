import type { MenuKind } from "./events";
import { publicMenuUrl } from "./remote-menu";

export type MenuCandidate = {
  url: URL;
  score: number;
  label: string;
  kind: MenuKind;
  isMenu: boolean;
};

const GENERIC_LABEL = /^(?:read more|learn more|find out more|discover|explore|details?|view|view more|download|open|click here|menus?|our menus?|restaurant menu|food|dining)$/i;
const NON_MENU_ACTION = /\b(?:book(?:ing)?|reserve|reservation|contact|about|careers?|jobs?|gift cards?|functions?|events?|private dining|weddings?|news|press|subscribe|sign up|order online)\b/i;
export const MENU_LINK = /(?:^|[\s/_-])(?:menus?|breakfast(?:[\s_-]*menu)?|brunch(?:[\s_-]*menu)?|lunch(?:[\s_-]*menu)?|dinner(?:[\s_-]*menu)?|desserts?(?:[\s_-]*menu)?|sweets?(?:[\s_-]*menu)?|drinks?(?:[\s_-]*menu)?|beverages?(?:[\s_-]*menu)?|wine[\s_-]*(?:menus?|lists?)|cocktail[\s_-]*(?:menus?|lists?)|high[\s_-]*tea(?:[\s_-]*menu)?|tasting[\s_-]*menu|set[\s_-]*menu|prix[\s_-]*fixe|pre[\s_-]*theatre|a[\s_-]*la[\s_-]*carte|food[\s_-]*menu|dining[\s_-]*menu|bar[\s_-]*menu)(?:$|[\s/_.-])/i;

function decodeHtml(text: string) {
  return text
    .replace(/&amp;/gi, "&").replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&#39;|&apos;/gi, "'").replace(/&quot;/gi, '"')
    .replace(/&gt;/gi, ">").replace(/&lt;/gi, "<")
    .replace(/&pound;/gi, "£").replace(/&euro;/gi, "€")
    .replace(/&ndash;|&mdash;/gi, "–")
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)));
}

function plainText(value: string) {
  return decodeHtml(value.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

function attributeValue(attributes: string, name: string) {
  const match = attributes.match(new RegExp("\\b" + name + "\\s*=\\s*(?:([\"'])(.*?)\\1|([^\\s>]+))", "i"));
  return decodeHtml((match?.[2] ?? match?.[3] ?? "").trim());
}

function fileLabel(url: URL) {
  return decodeURIComponent(url.pathname.split("/").filter(Boolean).pop() ?? "")
    .replace(/\.(?:pdf|png|jpe?g|webp|html?)$/i, "")
    .replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
}

function nearbyHeading(html: string, index: number) {
  const before = html.slice(Math.max(0, index - 1600), index);
  const matches = [...before.matchAll(/<(?:h[1-6]|figcaption)\b[^>]*>([\s\S]*?)<\/(?:h[1-6]|figcaption)>/gi)];
  return matches.length ? plainText(matches[matches.length - 1][1]).slice(0, 100) : "";
}

function usableLabel(value: string) {
  const cleaned = value.replace(/\s+/g, " ").trim().slice(0, 100);
  const action = cleaned.replace(/[>›»→↗]+/g, " ").replace(/\s+/g, " ").trim();
  return cleaned && !GENERIC_LABEL.test(action) ? cleaned : "";
}

function fallbackLabel(kind: MenuKind) {
  const labels: Record<MenuKind, string> = { food: "Food menu", breakfast: "Breakfast menu", brunch: "Brunch menu", lunch: "Lunch menu", dinner: "Dinner menu", dessert: "Dessert menu", drinks: "Drinks menu", other: "Restaurant menu" };
  return labels[kind];
}

export function inferredMenuKind(label: string, url: URL): MenuKind {
  const text = (label + " " + url.pathname + " " + url.search).toLowerCase();
  if (/\b(?:bar food|appeti[sz]ers?|starters?|snacks?)\b/.test(text)) return "food";
  if (/\b(?:drinks?|beverages?|wines?|cocktails?|bar menu)\b/.test(text)) return "drinks";
  if (/\b(?:desserts?|sweets?)\b/.test(text)) return "dessert";
  if (/\bbreakfast\b/.test(text)) return "breakfast";
  if (/\bbrunch\b/.test(text)) return "brunch";
  if (/\blunch\b/.test(text)) return "lunch";
  if (/\bdinner\b|\bpre[-\s]?theatre\b/.test(text)) return "dinner";
  return "food";
}

function locationTokens(value: string) {
  const end = value.split(/\s[-–—]\s/).pop() ?? value;
  return end.toLowerCase().match(/[a-z]{4,}/g)?.filter((word) => !["restaurant", "street", "road", "australia", "south", "wales"].includes(word)) ?? [];
}

export function menuPageLabel(html: string, fallback: string, url: URL) {
  const metadata = [
    ...[...html.matchAll(/<meta\b[^>]*(?:property|name)=["'](?:og:title|twitter:title)["'][^>]*content=["']([^"']+)["'][^>]*>/gi)].map((match) => plainText(match[1])),
    ...[...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((match) => plainText(match[1])),
    ...[...html.matchAll(/<title\b[^>]*>([\s\S]*?)<\/title>/gi)].map((match) => plainText(match[1])),
  ].filter(Boolean);
  const explicit = metadata.find((value) => MENU_LINK.test(value));
  if (explicit) return explicit.slice(0, 80);
  const existing = usableLabel(fallback);
  if (existing) return existing.slice(0, 80);
  const namedPage = metadata.map(usableLabel).find(Boolean);
  if (namedPage) return namedPage.slice(0, 80);
  const filename = usableLabel(fileLabel(url));
  return (filename || fallbackLabel(inferredMenuKind(filename || fallback, url))).slice(0, 80);
}

export function menuContentSignals(html: string) {
  const clean = html.replace(/<!--([\s\S]*?)-->/g, " ").replace(/<script(?![^>]+application\/ld\+json)[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ");
  const text = plainText(clean);
  const schemaMenu = /"@type"\s*:\s*(?:"Menu(?:"|Item"|Section")|\[\s*"Menu)/i.test(html);
  const sectionCount = [...html.matchAll(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/gi)]
    .map((match) => plainText(match[1]))
    .filter((heading) => /\b(?:starters?|appeti[sz]ers?|entrees?|mains?|main courses?|desserts?|sweets?|drinks?|beverages?|wines?|cocktails?|breakfast|brunch|lunch|dinner)\b/i.test(heading)).length;
  const priceCount = (text.match(/(?:(?:A|AU|NZ|US)?\$|£|€)\s*\d{1,3}(?:[.,]\d{1,2})?|\b\d{1,3}[.,]\d{2}\b/g) ?? []).length;
  return { schemaMenu, sectionCount, priceCount };
}

export function menuLinks(html: string, base: URL, venueHint = "") {
  const candidates: MenuCandidate[] = [];
  const venueTokens = locationTokens(venueHint);
  for (const match of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const attributes = match[1];
    const href = attributeValue(attributes, "href");
    if (!href || /^(?:mailto:|tel:|javascript:|#)/i.test(href)) continue;
    let url: URL;
    try { url = publicMenuUrl(new URL(href, base)); } catch { continue; }
    const visible = plainText(match[2]);
    const aria = attributeValue(attributes, "aria-label");
    const title = attributeValue(attributes, "title");
    const context = nearbyHeading(html, match.index ?? 0);
    const filename = fileLabel(url);
    const evidence = [visible, aria, title, context, filename, url.pathname, url.search].filter(Boolean).join(" ");
    const anchorEvidence = [visible, aria, title].filter(Boolean).join(" ");
    const explicitAnchor = MENU_LINK.test(anchorEvidence);
    const explicitUrl = MENU_LINK.test(url.pathname + " " + url.search);
    const explicitContext = MENU_LINK.test(context);
    const rejected = NON_MENU_ACTION.test(visible + " " + aria + " " + title + " " + url.pathname);
    // A nearby menu heading is useful for generic actions such as "View", but it
    // must never turn an explicit non-menu action (for example Reservations or
    // Contact) into a menu. Those links need menu evidence in their own label or URL.
    const isMenu = MENU_LINK.test(evidence) && (!rejected || explicitAnchor || explicitUrl);
    const locationText = (visible + " " + aria + " " + title + " " + context + " " + url.pathname).toLowerCase();
    const isLocation = !isMenu && venueTokens.some((token) => new RegExp("(?:^|[^a-z])" + token + "(?:$|[^a-z])", "i").test(locationText));
    if (!isMenu && !isLocation) continue;

    const signalLabel = [visible, aria, title, context, filename].find((value) => value && MENU_LINK.test(value)) ?? "";
    const kind = inferredMenuKind(signalLabel, url);
    let label = usableLabel(visible) || usableLabel(aria) || usableLabel(title);
    if (!label) label = usableLabel(context) || usableLabel(filename);
    if (!label) label = isMenu ? fallbackLabel(kind) : "Selected location";
    let score = isMenu ? 20 : 4;
    if (explicitAnchor) score += 18;
    if (explicitUrl) score += 12;
    if (explicitContext) score += 8;
    if (/\.(?:pdf|png|jpe?g|webp)(?:$|\?)/i.test(url.toString())) score += 10;
    if (url.hostname === base.hostname) score += 3;
    if (rejected && !explicitAnchor && !explicitUrl) score -= 20;
    candidates.push({ url, score, label: label.slice(0, 80), kind, isMenu });
  }
  const unique = new Map<string, MenuCandidate>();
  for (const item of candidates.sort((a, b) => b.score - a.score)) {
    const previous = unique.get(item.url.toString());
    if (!previous || item.score > previous.score) unique.set(item.url.toString(), item);
  }
  return [...unique.values()].slice(0, 24);
}

export function isMenuDirectoryPage(candidates: MenuCandidate[], currentUrl: URL) {
  const current = publicMenuUrl(currentUrl).toString();
  return candidates.filter((candidate) => candidate.isMenu && candidate.url.toString() !== current).length >= 2;
}

export function discoverMenuUrls(html: string, baseUrl: string) {
  return menuLinks(html, publicMenuUrl(baseUrl)).filter((candidate) => candidate.isMenu).map(({ url }) => url.toString());
}

export function discoverMenuCandidates(html: string, baseUrl: string, venueHint = "") {
  return menuLinks(html, publicMenuUrl(baseUrl), venueHint).map(({ url, label, kind, isMenu }) => ({ url: url.toString(), label, kind, isMenu }));
}
