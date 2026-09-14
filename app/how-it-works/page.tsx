/* eslint-disable @next/next/no-html-link-for-pages */
import type { Metadata } from "next";
import { FileText, Link2, Send, ShieldCheck, Users } from "lucide-react";
import { InfoPage, TrustList } from "../info-shell";

export const metadata: Metadata = { title: "How it works | TableChoice", description: "See how TableChoice turns a restaurant menu into one clean group order." };

export default function HowItWorksPage() {
  return (
    <InfoPage eyebrow="How it works" title="From restaurant menu to one clean order." introduction="TableChoice replaces repeated group-chat messages with a guided choice for every guest and one organised handoff for the venue.">
      <div className="steps-grid">
        <section><span><FileText /></span><small>Step 1</small><h2>Create the event</h2><p>The organiser chooses the restaurant and meal type, attaches every relevant menu, selects the required courses and sets a response deadline.</p></section>
        <section><span><Link2 /></span><small>Step 2</small><h2>Share one link</h2><p>Guests open a link or QR code without making an account. Personalised links can open with each invited guest’s name ready.</p></section>
        <section><span><Users /></span><small>Step 3</small><h2>Guests choose</h2><p>The original menu stays visible beside starter, main, dessert and drink choices. Guests can type, tap detected options or use optional voice controls.</p></section>
        <section><span><Send /></span><small>Step 4</small><h2>Send the final list</h2><p>The organiser tracks responses, reminds missing guests and prepares an email, printable view, PDF or CSV for the restaurant.</p></section>
      </div>
      <section className="trust-section"><div><span className="trust-icon"><ShieldCheck /></span><h2>Designed for real group bookings</h2><p>Guests do not need accounts, private organiser information is kept out of guest event responses and event data has a clear deletion schedule.</p></div><TrustList items={["Original menus remain available while choosing", "Every guest can review and edit before saving", "Serious allergy details are confirmed with the venue", "Events and responses are deleted after the retention period"]} /></section>
      <div className="center-cta"><a className="info-cta" href="/?view=organizer&create=1">Create your first event</a><a className="text-cta" href="/#tablechoice-app">I already have an invitation</a></div>
    </InfoPage>
  );
}
