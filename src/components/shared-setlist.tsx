import * as Clipboard from "expo-clipboard";
import { Directory, File, Paths } from "expo-file-system";
import { useState } from "react";
import { Alert, Share } from "react-native";

import { useLibrary } from "@/lib/library-context";
import {
  type Annotations,
  loadAnnotations,
  saveAnnotations,
  type Setlist,
} from "@/lib/storage";
import { SCORES_BUCKET, supabase } from "@/lib/supabase";
import { uploadScore } from "@/lib/sync";

/**
 * Sharing a setlist with bandmates (table shared_setlists in supabase/setup.sql).
 *
 * Sharing makes a code. The share holds the setlist's name and, for each score, its title,
 * composer and tags, a download link to the PDF that works for 30 days, and (if chosen) the
 * markings. Anyone with the code can add copies to their own library, signed in or not; the
 * code is checked by a database function, so shares can't be listed.
 */

const DAYS = 30;
const CODE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

type SharedScore = {
  title: string;
  composer?: string;
  tags?: string[];
  url: string;
  annotations?: Annotations;
};

type SharedSetlist = { name: string; scores: SharedScore[]; expires_at: number };

function newCode() {
  let code = "";
  for (let i = 0; i < 8; i++)
    code += CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)];
  return code;
}

const showCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;
const cleanCode = (text: string) =>
  text.toUpperCase().replace(/[^A-Z0-9]/g, "");

function setupMessage(message: string) {
  return /shared_setlist|function|does not exist|schema cache/i.test(message)
    ? "Sharing isn’t set up on the server yet. Run the newest supabase/setup.sql in Supabase → SQL Editor."
    : message;
}

/** "Share with Bandmates…" for a setlist. */
export function useShareSetlist() {
  const library = useLibrary();
  const [busy, setBusy] = useState<string | null>(null);

  const make = async (setlist: Setlist, withMarkings: boolean) => {
    if (!supabase) return;
    const { data } = await supabase.auth.getSession();
    const userId = data.session?.user.id;
    if (!userId) {
      Alert.alert(
        "Sign In First",
        "Sharing uses your sync account. Sign in under Settings → Sync, then share again.",
      );
      return;
    }
    const scores = setlist.scoreIds
      .map((id) => library.getScore(id))
      .filter((s) => s !== undefined);
    if (!scores.length) {
      Alert.alert("This setlist is empty", "Add scores to it first.");
      return;
    }
    try {
      const shared: SharedScore[] = [];
      for (const [i, score] of scores.entries()) {
        setBusy(`Preparing “${score.title}” (${i + 1} of ${scores.length})…`);
        const path = `${userId}/${score.id}.pdf`;
        const bucket = supabase.storage.from(SCORES_BUCKET);
        let signed = await bucket.createSignedUrl(path, DAYS * 86400);
        if (signed.error) {
          // Not synced yet: upload it first.
          const uploaded = await uploadScore(userId, score, (message) =>
            setBusy(message),
          );
          if (uploaded === "tooLarge")
            throw new Error(
              `“${score.title}” is too large for your upload limit, so it can’t be shared.`,
            );
          if (uploaded === "failed")
            throw new Error(
              `“${score.title}” couldn’t be compressed to fit your upload limit, so it can’t be shared.`,
            );
          signed = await bucket.createSignedUrl(path, DAYS * 86400);
        }
        if (signed.error || !signed.data) throw new Error(signed.error?.message ?? "No link");
        shared.push({
          title: score.title,
          ...(score.composer ? { composer: score.composer } : {}),
          ...(score.tags?.length ? { tags: score.tags } : {}),
          url: signed.data.signedUrl,
          ...(withMarkings ? { annotations: await loadAnnotations(score.id) } : {}),
        });
      }
      setBusy("Making the code…");
      const now = Date.now();
      let code = "";
      for (let attempt = 0; attempt < 5; attempt++) {
        code = newCode();
        const { error } = await supabase.from("shared_setlists").insert({
          code,
          owner: userId,
          name: setlist.name,
          scores: shared,
          created_at: now,
          expires_at: now + DAYS * 86400 * 1000,
        });
        if (!error) break;
        if (!/duplicate|unique/i.test(error.message)) throw new Error(error.message);
        code = "";
      }
      if (!code) throw new Error("Couldn’t make a code. Try again.");
      setBusy(null);
      const message =
        `Here’s my setlist “${setlist.name}” for Winds Music Reader.\n` +
        `In the app, tap + in the Library → Open a Shared Setlist… and enter: ${showCode(code)}\n` +
        `The code works for ${DAYS} days.`;
      Alert.alert(
        `Code: ${showCode(code)}`,
        `Bandmates tap + in the Library → Open a Shared Setlist… and enter this code. It works for ${DAYS} days.`,
        [
          { text: "Copy Code", onPress: () => Clipboard.setStringAsync(showCode(code)) },
          { text: "Send…", onPress: () => Share.share({ message }) },
          { text: "Done", style: "cancel" },
        ],
      );
    } catch (error) {
      setBusy(null);
      Alert.alert(
        "Couldn’t share the setlist",
        setupMessage(error instanceof Error ? error.message : String(error)),
      );
    }
  };

  const share = (setlist: Setlist) =>
    Alert.alert(
      "Share with Bandmates",
      "They get a copy of each score in this setlist, with a download link that works for 30 days. Only share scores you have the right to share; don’t share pirated or illegally obtained music, and you, not the developer, are responsible for what you share.\n\nInclude your markings?",
      [
        { text: "With My Markings", onPress: () => void make(setlist, true) },
        { text: "Without Markings", onPress: () => void make(setlist, false) },
        { text: "Cancel", style: "cancel" },
      ],
    );

  return { busy, share };
}

/** "Open a Shared Setlist…": enter a code, and the scores and setlist are added. */
export function useOpenSharedSetlist() {
  const library = useLibrary();
  const [busy, setBusy] = useState<string | null>(null);

  const load = async (codeText: string) => {
    const code = cleanCode(codeText);
    if (!supabase || code.length !== 8) {
      Alert.alert("Check the code", "A setlist code has 8 letters and numbers, like ABCD-2345.");
      return;
    }
    try {
      setBusy("Finding the setlist…");
      const { data, error } = await supabase.rpc("get_shared_setlist", { share_code: code });
      if (error) throw new Error(error.message);
      const share = data as SharedSetlist | null;
      if (!share) {
        setBusy(null);
        Alert.alert("Code Not Found", "Check the code. Codes stop working after 30 days.");
        return;
      }
      const dir = new Directory(Paths.cache, "shared");
      if (!dir.exists) dir.create({ intermediates: true });
      const ids: string[] = [];
      const failed: string[] = [];
      for (const [i, item] of share.scores.entries()) {
        setBusy(`Downloading “${item.title}” (${i + 1} of ${share.scores.length})…`);
        try {
          const target = new File(dir, `${Date.now()}-${i}.pdf`);
          const file = await File.downloadFileAsync(item.url, target);
          const id = await library.addScoreFile(file.uri, item.title);
          if (file.exists) file.delete();
          if (item.composer || item.tags?.length)
            library.setScoreMeta(id, { composer: item.composer, tags: item.tags });
          if (item.annotations && Object.keys(item.annotations).length) {
            await saveAnnotations(id, item.annotations);
            library.markAnnotationsChanged(id);
          }
          ids.push(id);
        } catch {
          failed.push(item.title);
        }
      }
      if (ids.length) {
        const setlistId = library.createSetlist(share.name);
        library.setSetlistScores(setlistId, ids);
      }
      setBusy(null);
      Alert.alert(
        ids.length ? `Added “${share.name}”` : "Nothing was added",
        [
          ids.length ? `${ids.length} score${ids.length === 1 ? "" : "s"} added to your library and a new setlist.` : "",
          failed.length ? `Couldn’t download: ${failed.join(", ")}. The link may have expired.` : "",
        ]
          .filter(Boolean)
          .join("\n\n"),
      );
    } catch (error) {
      setBusy(null);
      Alert.alert(
        "Couldn’t open the setlist",
        setupMessage(error instanceof Error ? error.message : String(error)),
      );
    }
  };

  const open = () =>
    Alert.prompt(
      "Open a Shared Setlist",
      "Enter the code a bandmate sent you, like ABCD-2345.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Open", onPress: (text?: string) => void load(text ?? "") },
      ],
      "plain-text",
      "",
      "default",
    );

  return { busy, open };
}
