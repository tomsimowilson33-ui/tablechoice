/* eslint-disable @next/next/no-html-link-for-pages */
import type { Metadata } from "next";
import { InfoPage, TrustList } from "../info-shell";
import { SUPPORT_EMAIL } from "../../lib/site";

export const metadata: Metadata = { title: "Pricing & refunds | TableChoice", description: "Simple TableChoice beta and planned launch pricing." };

export default function PricingPage() {
  return (
    <InfoPage eyebrow="Pricing & refunds" title="Start free. Pay only when it proves useful." introduction="TableChoice is currently in its public beta. No card is required and there are no automatic charges.">
      <div className="pricing-grid">
        <section className="price-card featured"><span className="price-badge">Available now</span><h2>Free beta</h2><p className="price"><strong>A$0</strong></p><TrustList items={["Create and share group events", "Attach restaurant websites, PDFs and images", "Guest reminders, QR links and progress", "Venue-ready email, CSV and PDF exports"]} /><a className="info-cta" href="/?view=organizer&create=1">Create a free event</a></section>
        <section className="price-card"><span className="price-badge muted">Planned after beta</span><h2>Single event</h2><p className="price"><strong>A$9</strong><span> per event</span></p><TrustList items={["For occasional group organisers", "Price shown before purchase", "No subscription or automatic renewal", "The free beta remains free for events created during beta"]} /></section>
        <section className="price-card"><span className="price-badge muted">Planned after beta</span><h2>Organiser Pro</h2><p className="price"><strong>A$19</strong><span> per month</span></p><TrustList items={["For frequent organisers", "Monthly billing shown before purchase", "Cancel future renewals at any time", "No paid plan starts without clear consent"]} /></section>
      </div>
      <section><h2>Cancellation and refund policy</h2><p>No payment is collected during the free beta, so there is currently nothing to cancel and no charge to refund. Before paid plans become available, this page will be updated with the exact purchase and cancellation process.</p><p>For future single-event purchases, a cancellation request made before the event has been used will be reviewed promptly. Subscription cancellation will stop future renewals while preserving access through the paid period. Refunds and remedies will always be provided where required by Australian Consumer Law. If you ever see an unexpected TableChoice charge, contact <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.</p></section>
      <aside className="legal-note"><strong>No surprise billing</strong><p>Planned prices are not active purchases. TableChoice will never convert a free organiser to a paid plan automatically.</p></aside>
    </InfoPage>
  );
}
