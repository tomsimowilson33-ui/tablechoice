import type { Metadata } from "next";
import { InfoPage } from "../info-shell";
import { SUPPORT_EMAIL } from "../../lib/site";

export const metadata: Metadata = { title: "Support | TableChoice", description: "Help with TableChoice events, menus, accounts and meal choices." };

const questions = [
  ["I cannot find my party", "Check the exact party name and meal date in the invitation. If you used a personal link, open that link again. Otherwise ask the organiser to resend the event link."],
  ["The menu preview is blank", "Choose Open full screen above the preview. Some restaurant websites block embedded pages. Your selections remain open in TableChoice when you return."],
  ["A menu choice is missing", "Type the exact choice shown on the original restaurant menu. Automatic menu detection is an aid and may not find every item."],
  ["I need to change my response", "Open the event from Saved on this device, select Edit beside the relevant course, make the change and save all choices again before the deadline."],
  ["I have a serious allergy", "Do not rely only on the website. Contact the event organiser and restaurant directly so the venue can confirm what it can safely provide."],
  ["I want my information deleted", "Ask the organiser to delete the event, or email support with the party name and date. Events and responses are automatically deleted 60 days after the meal date."],
];

export default function SupportPage() {
  return (
    <InfoPage eyebrow="Support" title="Help when you need it." introduction="Most TableChoice problems can be solved without losing the meal choices already entered.">
      <div className="faq-list">{questions.map(([question, answer]) => <details key={question}><summary>{question}</summary><p>{answer}</p></details>)}</div>
      <section className="support-contact"><h2>Still need help?</h2><p>Email <a href={`mailto:${SUPPORT_EMAIL}?subject=TableChoice%20support`}>{SUPPORT_EMAIL}</a>. Include the party name, meal date, device/browser and what happened. Do not send passwords, organiser codes or detailed medical information.</p><a className="info-cta" href={`mailto:${SUPPORT_EMAIL}?subject=TableChoice%20support`}>Email support</a></section>
    </InfoPage>
  );
}

