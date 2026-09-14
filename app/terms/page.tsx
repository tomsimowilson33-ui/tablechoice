import type { Metadata } from "next";
import { InfoPage } from "../info-shell";
import { EVENT_RETENTION_DAYS, SUPPORT_EMAIL } from "../../lib/site";

export const metadata: Metadata = { title: "Terms | TableChoice", description: "The terms for using TableChoice." };

export default function TermsPage() {
  return (
    <InfoPage eyebrow="Terms of use" title="Fair rules for every table." introduction="By using TableChoice, you agree to use it responsibly and understand the limits of a menu-planning service. These terms were last updated 14 September 2026.">
      <section><h2>What TableChoice provides</h2><p>TableChoice helps an organiser collect meal preferences for a group booking and prepare a summary for a restaurant. It does not make or guarantee restaurant reservations, place orders, process restaurant payments or confirm that a venue accepted the submitted choices.</p></section>
      <section><h2>Organiser responsibilities</h2><p>Organisers must provide accurate event details, use official or authorised restaurant menus, keep organiser access details private, review imported menu information and obtain permission before entering another person’s name or email. The organiser is responsible for confirming the final booking, menu availability, prices, deadlines and dietary requirements with the venue.</p></section>
      <section><h2>Guest responsibilities</h2><p>Guests must enter genuine choices for the intended event and should check that their selections match the restaurant’s current menu. Serious allergies or dietary safety requirements must be discussed directly with the organiser and restaurant.</p></section>
      <section><h2>Restaurant information</h2><p>Restaurant names, menus, logos, prices and links belong to their respective owners. TableChoice is not sponsored by or affiliated with a restaurant merely because its public information appears in restaurant search or an organiser attaches its menu. Menus can change and automatic extraction may be incomplete.</p></section>
      <section><h2>Acceptable use</h2><p>Do not misuse the service, attempt to access another organiser’s private responses, upload unlawful or malicious material, impersonate another person, overwhelm the service with automated requests or use TableChoice to harass, deceive or cause harm. Access may be limited or removed to protect users and the service.</p></section>
      <section><h2>Accounts and availability</h2><p>Organisers are responsible for their account and for signing out on shared devices. TableChoice may occasionally be unavailable for maintenance, provider outages or security work. We will take reasonable care in providing the service but cannot promise uninterrupted or error-free operation.</p></section>
      <section><h2>Retention and ending use</h2><p>Organisers can delete events at any time. Events and their guest responses are automatically deleted {EVENT_RETENTION_DAYS} days after the meal date. TableChoice may remove abandoned, unlawful or harmful content sooner.</p></section>
      <section><h2>Charges, cancellations and refunds</h2><p>The currently available beta is free and does not collect card details. Any future paid option will show its full price, billing period and cancellation terms before purchase. Nothing in these terms excludes rights that cannot legally be excluded, including applicable Australian Consumer Law rights. See <a href="/pricing">Pricing & refunds</a> for the current offer.</p></section>
      <section><h2>Under 18</h2><p>Anyone under 18 should have permission from a parent or guardian before purchasing a future paid organiser service or running a business through TableChoice.</p></section>
      <section><h2>Contact</h2><p>Questions about these terms can be sent to <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.</p></section>
    </InfoPage>
  );
}

