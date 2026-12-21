import { Redirect, useLocalSearchParams } from "expo-router";
import { Platform } from "react-native";

import {
  NotSetUp,
  Page,
  SignIn,
  TopBar,
  useSession,
} from "@/components/web/account";
import { PracticeView } from "@/components/web/practice-view";
import { ScoresView } from "@/components/web/scores-view";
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
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const { session, checked } = useSession();

  if (!supabase) return <NotSetUp />;
  if (!checked) return <Page />;
  if (!session) return <SignIn title="Your Scores and Practice Log" />;

  const practice = tab === "practice";
  return (
    <Page wide>
      <TopBar
        current={practice ? "practice" : "scores"}
        email={session.user.email}
      />
      {practice ? (
        <PracticeView userId={session.user.id} />
      ) : (
        <ScoresView userId={session.user.id} />
      )}
    </Page>
  );
}
