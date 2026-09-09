import { fetchPublicMenu, limitedBytes, publicMenuUrl } from "../../../lib/remote-menu";

const DOCUMENT_LIMIT = 12 * 1024 * 1024;

export async function GET(request: Request) {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "same-site") {
    return Response.json({ error: "That request was blocked. Refresh the page and try again." }, { status: 403 });
  }
  try {
    const rawUrl = new URL(request.url).searchParams.get("url") ?? "";
    const requestedUrl = publicMenuUrl(rawUrl);
    const { response, finalUrl } = await fetchPublicMenu(requestedUrl);
    const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
    const supported = contentType.includes("application/pdf") || contentType.startsWith("image/") || /\.(?:pdf|png|jpe?g|webp)(?:$|\?)/i.test(finalUrl.toString());
    if (!supported) return Response.json({ error: "The discovered menu is not a PDF or supported image." }, { status: 415 });
    const bytes = await limitedBytes(response, DOCUMENT_LIMIT);
    return new Response(bytes, {
      headers: {
        "content-type": contentType || "application/octet-stream",
        "cache-control": "private, max-age=300",
        "content-disposition": "inline; filename=restaurant-menu",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The menu file could not be downloaded.";
    return Response.json({ error: message }, { status: 422 });
  }
}
