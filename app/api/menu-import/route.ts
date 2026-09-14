import { emptyMenuOptions, menuOptionCount } from "../../../lib/menu";
import { MENU_KINDS, type EventMenu, type MenuKind } from "../../../lib/events";
import { extractMenuOptionsFromHtml as extractHtmlOptions, extractMenuOptionsFromPdf, mergeMenuOptions } from "../../../lib/menu-extraction";
import { fetchPublicMenu, limitedBytes, publicMenuUrl } from "../../../lib/remote-menu";
import { inferredMenuKind, menuLinks, MENU_LINK } from "../../../lib/menu-discovery";
import { consumeRequestLimit, getAccountUser, requestBodyTooLarge, sameOriginRequest } from "../../account-auth";

const HTML_LIMIT = 2_000_000;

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
  if (!sameOriginRequest(request)) return Response.json({ error: "That request was blocked. Refresh the page and try again." }, { status: 403 });
  if (requestBodyTooLarge(request, 16 * 1024)) return Response.json({ error: "That menu request is too large." }, { status: 413 });
  try {
    const user = await getAccountUser();
    if (!user) return Response.json({ error: "Sign in before importing a restaurant menu." }, { status: 401 });
    if (!(await consumeRequestLimit(request, `menu-import:${user.id}`, 20, 60 * 60 * 1000))) return Response.json({ error: "Too many menu imports were requested. Wait an hour and try again." }, { status: 429 });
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
