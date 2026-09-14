import { emptyMenuOptions, menuOptionCount } from "../../../lib/menu";
import { MENU_KINDS, type EventMenu, type MenuKind } from "../../../lib/events";
import { extractMenuOptionsFromHtml as extractHtmlOptions, extractMenuOptionsFromPdf, mergeMenuOptions } from "../../../lib/menu-extraction";
import { fetchPublicMenu, limitedBytes, publicMenuUrl } from "../../../lib/remote-menu";
import { inferredMenuKind, isMenuDirectoryPage, menuContentSignals, menuLinks, menuPageLabel, MENU_LINK } from "../../../lib/menu-discovery";
import { consumeRequestLimit, getAccountUser, requestBodyTooLarge, sameOriginRequest } from "../../account-auth";

const HTML_LIMIT = 2_000_000;
const MAX_FETCHES = 24;
const MAX_DOCUMENTS = 8;
const MAX_MENUS = 12;

type QueueItem = { url: URL; label: string; kind: MenuKind; menuSignal: boolean };

function normalizedMenu(entry: { url: URL; label: string; kind: MenuKind }): EventMenu {
  return { url: entry.url.toString(), label: entry.label.slice(0, 80), kind: MENU_KINDS.includes(entry.kind) ? entry.kind : "food" };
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
    if (!(await consumeRequestLimit(request, "menu-import:" + user.id, 20, 60 * 60 * 1000))) return Response.json({ error: "Too many menu imports were requested. Wait an hour and try again." }, { status: 429 });
    const { url: rawUrl, venueHint = "" } = (await request.json()) as { url?: string; venueHint?: string };
    if (!rawUrl) return Response.json({ error: "Paste a restaurant website or menu link first." }, { status: 400 });

    const firstUrl = publicMenuUrl(rawUrl);
    const queue: QueueItem[] = [{ url: firstUrl, label: "Restaurant menu", kind: inferredMenuKind("", firstUrl), menuSignal: MENU_LINK.test(firstUrl.pathname + " " + firstUrl.search) }];
    const visited = new Set<string>();
    const found = new Map<string, EventMenu>();
    let options = emptyMenuOptions();
    let analysedDocuments = 0;

    function enqueue(item: QueueItem) {
      const key = item.url.toString();
      if (visited.has(key)) return;
      const existing = queue.find((queued) => queued.url.toString() === key);
      if (!existing) return void queue.push(item);
      if (item.menuSignal && !existing.menuSignal) Object.assign(existing, item);
    }

    for (let attempt = 0; queue.length && attempt < MAX_FETCHES; attempt += 1) {
      const queued = queue.shift()!;
      if (visited.has(queued.url.toString())) continue;
      visited.add(queued.url.toString());
      let fetched: Awaited<ReturnType<typeof fetchPublicMenu>>;
      try { fetched = await fetchPublicMenu(queued.url); } catch { continue; }
      const contentType = (fetched.response.headers.get("content-type") ?? "").toLowerCase();

      if (isDocument(fetched.finalUrl, contentType)) {
        const verified = queued.menuSignal || MENU_LINK.test(fetched.finalUrl.pathname + " " + fetched.finalUrl.search) || queued.url.toString() === firstUrl.toString();
        if (!verified) continue;
        const label = menuPageLabel("", queued.label, fetched.finalUrl);
        const menu = normalizedMenu({ url: fetched.finalUrl, label, kind: inferredMenuKind(label, fetched.finalUrl) });
        found.set(menu.url, menu);
        if ((contentType.includes("application/pdf") || /\.pdf(?:$|\?)/i.test(fetched.finalUrl.toString())) && analysedDocuments < MAX_DOCUMENTS) {
          analysedDocuments += 1;
          try {
            const bytes = await limitedBytes(fetched.response, 8 * 1024 * 1024);
            options = mergeMenuOptions(options, await extractMenuOptionsFromPdf(bytes, menu.kind));
          } catch { /* A verified PDF remains available for exact preview. */ }
        }
        continue;
      }
      if (!contentType.includes("html") && !contentType.includes("text")) continue;

      const html = new TextDecoder().decode(await limitedBytes(fetched.response, HTML_LIMIT));
      const label = menuPageLabel(html, queued.label, fetched.finalUrl);
      const kind = inferredMenuKind(label, fetched.finalUrl);
      const pageOptions = extractHtmlOptions(html, kind);
      const count = menuOptionCount(pageOptions);
      const signals = menuContentSignals(html);
      const direct = MENU_LINK.test(label + " " + fetched.finalUrl.pathname + " " + fetched.finalUrl.search);
      const candidates = menuLinks(html, fetched.finalUrl, venueHint.slice(0, 240));
      // Menu-directory pages often repeat headings and descriptions for every
      // downloadable menu. Parsing that navigation as dishes creates bogus voice
      // choices such as "View" or "Reservations", so prefer the real child menus.
      const menuDirectory = !signals.schemaMenu && isMenuDirectoryPage(candidates, fetched.finalUrl);
      const verified = !menuDirectory && (signals.schemaMenu || (count > 0 && (queued.menuSignal || direct || signals.sectionCount > 0)) || (queued.menuSignal && signals.sectionCount > 0 && signals.priceCount > 0));
      if (verified) {
        const menu = normalizedMenu({ url: fetched.finalUrl, label, kind });
        found.set(menu.url, menu);
        options = mergeMenuOptions(options, pageOptions);
      }
      for (const candidate of candidates) {
        enqueue({ url: candidate.url, label: candidate.label, kind: candidate.kind, menuSignal: candidate.isMenu });
      }
    }

    const menus = [...found.values()].slice(0, MAX_MENUS);
    if (menus.length) return Response.json({
      menus,
      sourceUrl: menus[0].url,
      documentUrl: menus.length === 1 && /\.(?:pdf|png|jpe?g|webp)(?:$|\?)/i.test(menus[0].url) ? menus[0].url : undefined,
      options,
      previewOnly: menuOptionCount(options) === 0,
    });
    return Response.json({ error: "TableChoice could not verify a real menu on that website. Paste a direct menu link, or upload the restaurant's PDF or image." }, { status: 422 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return Response.json({ error: message || "That menu could not be read. Check the link or upload the menu file." }, { status: 422 });
  }
}
