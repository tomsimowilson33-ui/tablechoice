import { TableChoiceApp } from "./table-choice-app";
import { getAccountUser } from "./account-auth";

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: { searchParams: Promise<{ view?: string; create?: string; event?: string }> }) {
  const user = await getAccountUser();
  const params = await searchParams;
  const defaultTab = params.view === "organizer" ? "organizer" : "guest";
  const showPublicIntro = !params.view && !params.create && !params.event;
  return <TableChoiceApp organizerUser={user ? { displayName: user.displayName, email: user.email } : null} defaultTab={defaultTab} startInCreate={params.create === "1"} showPublicIntro={showPublicIntro} today={new Date().toISOString().slice(0, 10)} />;
}
