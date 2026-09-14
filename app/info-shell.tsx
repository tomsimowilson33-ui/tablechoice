/* eslint-disable @next/next/no-html-link-for-pages */
import type { ReactNode } from "react";
import { Check, ChefHat } from "lucide-react";
import { SITE_NAME } from "../lib/site";

export function PublicHeader() {
  return (
    <header className="public-header">
      <a className="public-brand" href="/">
        <span className="brand-mark"><ChefHat size={21} /></span>
        <span>{SITE_NAME}</span>
      </a>
      <nav aria-label="Main navigation">
        <a href="/how-it-works">How it works</a>
        <a href="/pricing">Pricing</a>
        <a href="/support">Support</a>
        <a className="public-header-cta" href="/?view=organizer&create=1">Create an event</a>
      </nav>
    </header>
  );
}

export function PublicFooter() {
  return (
    <footer className="public-footer">
      <div><strong>{SITE_NAME}</strong><span>Group meal pre-orders, sorted.</span></div>
      <nav aria-label="Legal and support links">
        <a href="/privacy">Privacy</a>
        <a href="/terms">Terms</a>
        <a href="/pricing">Pricing & refunds</a>
        <a href="/support">Support</a>
      </nav>
      <span>© {new Date().getUTCFullYear()} TableChoice</span>
    </footer>
  );
}

export function InfoPage({ eyebrow, title, introduction, children }: { eyebrow: string; title: string; introduction: string; children: ReactNode }) {
  return (
    <main className="public-page">
      <PublicHeader />
      <article className="info-page">
        <header className="info-hero">
          <p className="eyebrow">{eyebrow}</p>
          <h1>{title}</h1>
          <p>{introduction}</p>
        </header>
        <div className="info-content">{children}</div>
      </article>
      <PublicFooter />
    </main>
  );
}

export function TrustList({ items }: { items: string[] }) {
  return <ul className="trust-list">{items.map((item) => <li key={item}><Check size={18} />{item}</li>)}</ul>;
}
