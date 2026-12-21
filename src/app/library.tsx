import { Redirect, useLocalSearchParams } from "expo-router";
import { Platform } from "react-native";

import {
  NotSetUp,
  Page,
  SignIn,
  TopBar,
  useSession,
} from "@/components/web/account";
import { AccountView } from "@/components/web/account-view";
import { PracticeView } from "@/components/web/practice-view";
import { ScoresView } from "@/components/web/scores-view";
import { SetlistsView } from "@/components/web/setlists-view";
import { supabase } from "@/lib/supabase";

/**
 * The computer website: sign in with the sync account to read your synced scores (with your
 * markings and page edits), download them, and see your practice log. Web only; at
 * <website>/library.
 */
export default function LibraryScreen() {
  if (Platform.OS !== "web") return <Redirect href="/" />;
  return <LibraryPage />;
}

function LibraryPage() {
  const { tab, open } = useLocalSearchParams<{ tab?: string; open?: string }>();
  const { session, checked } = useSession();

  if (!supabase) return <NotSetUp />;
  if (!checked) return <Page />;
  if (!session) return <SignIn title="Your Scores and Practice Log" />;

  const current =
    tab === "practice" || tab === "setlists" || tab === "account" ? tab : "scores";
  return (
    <Page wide>
      <TopBar current={current} email={session.user.email} />
      {current === "practice" ? (
        <PracticeView userId={session.user.id} />
      ) : current === "setlists" ? (
        <SetlistsView userId={session.user.id} />
      ) : current === "account" ? (
        <AccountView userId={session.user.id} email={session.user.email} />
      ) : (
        <ScoresView userId={session.user.id} openId={open} />
      )}
    </Page>
  );
}
