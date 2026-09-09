const CATEGORY_ALIASES: Record<string, string[]> = {
  starters: ["starter", "starters", "small plates", "to start"],
  mains: ["main", "mains", "main course", "main courses"],
  desserts: ["dessert", "desserts", "pudding", "puddings", "sweet"],
  hotDrinks: ["tea & coffee", "tea and coffee", "hot drinks", "coffee"],
};

function blockedHostname(hostname: string) {
  const host = hostname.toLowerCase();
  return host === "localhost" || host === "::1" || host.endsWith(".local") || /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host);
}

function decode(text: string) {
  return text.replace(/&amp;/gi, "&").replace(/&nbsp;/gi, " ").replace(/&#39;|&apos;/gi, "'").replace(/&quot;/gi, '"').replace(/&pound;/gi, "£").replace(/&ndash;|&mdash;/gi, "–").replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

function extractOptions(html: string) {
  const clean = html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<svg[\s\S]*?<\/svg>/gi, " ").replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/section|\/article)>/gi, "\n").replace(/<[^>]+>/g, " ");
  const lines = decode(clean).split(/\n+/).map((line) => line.replace(/\s+/g, " ").trim()).filter((line) => line.length >= 3 && line.length <= 140);
  const result: Record<string, string[]> = { starters: [], mains: [], desserts: [], hotDrinks: [] };
  let active: keyof typeof result | null = null;
  for (const line of lines) {
    const heading = line.toLowerCase().replace(/[:|]+$/g, "").trim();
    const category = Object.entries(CATEGORY_ALIASES).find(([, aliases]) => aliases.some((alias) => heading === alias || heading.startsWith(`${alias} `)))?.[0] as keyof typeof result | undefined;
    if (category) { active = category; continue; }
    if (!active) continue;
    if (/^(menu|home|book|contact|privacy|opening|allergen|download|view|find us|sign up)/i.test(line)) continue;
    if (/^(£?\d+[.:]?\d*|v|vg|gf)$/i.test(line)) continue;
    if (!result[active].includes(line)) result[active].push(line);
    if (result[active].length >= 30) active = null;
  }
  return result;
}

export async function POST(request: Request) {
  try {
    const { url: rawUrl } = (await request.json()) as { url?: string };
    if (!rawUrl) return Response.json({ error: "Paste a menu link first." }, { status: 400 });
    const url = new URL(rawUrl);
    if (!/^https?:$/.test(url.protocol) || blockedHostname(url.hostname)) return Response.json({ error: "Use a public restaurant menu link." }, { status: 400 });
    const response = await fetch(url.toString(), { headers: { "user-agent": "TableChoice menu importer" }, redirect: "follow" });
    if (!response.ok) throw new Error("fetch failed");
    const contentType = response.headers.get("content-type") ?? "";
    if (contentType.includes("pdf")) return Response.json({ error: "That menu is a PDF. Paste its meal names into the boxes below for this version." }, { status: 422 });
    const html = (await response.text()).slice(0, 2_000_000);
    const options = extractOptions(html);
    const count = Object.values(options).reduce((sum, values) => sum + values.length, 0);
    if (count < 3) return Response.json({ error: "The menu is hidden inside the website, so it couldn't be read automatically. You can paste the choices below." }, { status: 422 });
    return Response.json({ options });
  } catch {
    return Response.json({ error: "That menu couldn't be read. Check the link or enter the choices manually." }, { status: 422 });
  }
}
