const PRIVATE_IPV4 = /^(?:0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/;

export function publicMenuUrl(value: string | URL) {
  const url = value instanceof URL ? new URL(value.toString()) : new URL(value);
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!/^https?:$/.test(url.protocol)) throw new Error("Use a public http or https menu link.");
  if (!hostname || hostname === "localhost" || hostname.endsWith(".local") || hostname === "::1" || hostname.startsWith("fc") || hostname.startsWith("fd") || hostname.startsWith("fe80") || PRIVATE_IPV4.test(hostname)) {
    throw new Error("Use a public restaurant menu link.");
  }
  url.username = "";
  url.password = "";
  return url;
}

export async function fetchPublicMenu(value: string | URL) {
  let url = publicMenuUrl(value);
  for (let redirect = 0; redirect <= 4; redirect += 1) {
    const response = await fetch(url.toString(), {
      headers: {
        "accept": "text/html,application/xhtml+xml,application/pdf,image/*;q=0.9,*/*;q=0.7",
        "user-agent": "TableChoice menu importer (+https://tablechoice.app)",
      },
      redirect: "manual",
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location || redirect === 4) throw new Error("The restaurant menu redirected too many times.");
      url = publicMenuUrl(new URL(location, url));
      continue;
    }
    if (!response.ok) throw new Error(`The restaurant website returned ${response.status}.`);
    return { response, finalUrl: url };
  }
  throw new Error("The restaurant menu could not be reached.");
}

export async function limitedBytes(response: Response, maximumBytes: number) {
  const declaredLength = Number(response.headers.get("content-length") ?? "0");
  if (declaredLength > maximumBytes) throw new Error("That menu file is too large.");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > maximumBytes) throw new Error("That menu file is too large.");
  return bytes;
}
