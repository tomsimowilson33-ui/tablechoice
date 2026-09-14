import type { MetadataRoute } from "next";
import { SITE_URL } from "../lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: "*", allow: ["/", "/how-it-works", "/pricing", "/privacy", "/terms", "/support"], disallow: ["/api/", "/account"] },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
