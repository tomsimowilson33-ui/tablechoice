import type { MenuKind } from "./events";
import { publicMenuUrl } from "./remote-menu";

export type MenuCandidate = {
  url: URL;
  score: number;
  label: string;
  kind: MenuKind;
  isMenu: boolean;
};

export const MENU_LINK = /(?:^|[\s/_-])(menus?|food|dining|eat|lunch|dinner|breakfast|brunch|desserts?|sweets?|drinks?|beverages?|wine|cocktails?|bar|high[\s_-]*tea)(?:$|[\s/_.-])/i;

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

export function inferredMenuKind(label: string, url: URL): MenuKind {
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

export function menuLinks(html: string, base: URL, venueHint = "") {
  const candidates: MenuCandidate[] = [];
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
