import type { Metadata } from "next";
import "./globals.css";
import { SITE_NAME, SITE_URL } from "../lib/site";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "TableChoice | Group meal pre-orders", template: "%s | TableChoice" },
  description: "Collect every guest's starter, main, dessert and hot drink before a group meal.",
  icons: { icon: "/favicon.svg", shortcut: "/favicon.svg" },
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    url: SITE_URL,
    siteName: SITE_NAME,
    title: "TableChoice | Group meal pre-orders",
    description: "Share the restaurant menu, collect every guest's choices and send one clean order to the venue.",
  },
  twitter: {
    card: "summary",
    title: "TableChoice | Group meal pre-orders",
    description: "Share the menu, collect every choice and send one clean group order.",
  },
  robots: { index: true, follow: true },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
