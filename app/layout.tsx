import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "TableChoice | Group meal pre-orders",
  description: "Collect every guest's starter, main, dessert and hot drink before a group meal.",
  icons: { icon: "/favicon.svg", shortcut: "/favicon.svg" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
