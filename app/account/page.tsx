/* eslint-disable @next/next/no-html-link-for-pages */
import type { Metadata } from "next";
import { getAccountUser } from "../account-auth";
import { InfoPage } from "../info-shell";
import { EVENT_RETENTION_DAYS } from "../../lib/site";
import { DeleteAccountButton } from "./delete-account-button";

export const metadata: Metadata = { title: "Account & data | TableChoice", description: "Manage a TableChoice organiser account and delete its data." };

export default async function AccountPage() {
  const user = await getAccountUser();
  return <InfoPage eyebrow="Account & data" title="Your organiser controls." introduction="See what is retained and permanently remove your organiser data when you no longer need TableChoice.">
    {user ? <>
      <section><h2>Signed in as {user.displayName}</h2><p>{user.email}</p><p>Your events can be edited or deleted from the organiser dashboard. Event details and guest responses are automatically removed {EVENT_RETENTION_DAYS} days after each meal date.</p><a className="info-cta" href="/?view=organizer">Open organiser dashboard</a></section>
      <section className="danger-zone"><h2>Delete organiser account</h2><p>Use this only when you want to remove the account and every event permanently.</p><DeleteAccountButton /></section>
    </> : <section><h2>Sign in first</h2><p>Account and deletion controls are available after signing in to your organiser area.</p><a className="info-cta" href="/?view=organizer&create=1">Go to organiser sign in</a></section>}
  </InfoPage>;
}
