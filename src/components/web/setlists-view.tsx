import { Link } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { webStyles } from "@/components/web/account";
import { supabase } from "@/lib/supabase";
import {
  createSetlist,
  deleteSetlistOnServer,
  loadSetlists,
  moveItem,
  saveSetlist,
  type WebSetlist,
} from "@/lib/web-data";

/**
 * The website's Setlists tab: make, rename, reorder and delete setlists, add scores to them and
 * open a score from one. Changes reach the devices on their next sync. Web only.
 */
export function SetlistsView({ userId }: { userId: string }) {
  const [setlists, setSetlists] = useState<WebSetlist[] | null>(null);
  const [titles, setTitles] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [lists, scores] = await Promise.all([
          loadSetlists(),
          supabase!.from("scores").select("id,title").eq("deleted", false),
        ]);
        if (scores.error) throw new Error(scores.error.message);
        if (cancelled) return;
        setSetlists(lists.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" })));
        setTitles(
          Object.fromEntries(
            ((scores.data ?? []) as { id: string; title: string }[]).map((s) => [s.id, s.title]),
          ),
        );
      } catch (failure) {
        if (!cancelled) setError(failure instanceof Error ? failure.message : String(failure));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  };

  const change = (id: string, patch: Partial<WebSetlist>) =>
    setSetlists((list) => (list ?? []).map((s) => (s.id === id ? { ...s, ...patch } : s)));

  const open = setlists?.find((s) => s.id === openId);
  if (open) {
    return (
      <SetlistEditor
        key={open.id}
        setlist={open}
        titles={titles}
        busy={busy}
        error={error}
        onBack={() => {
          setError(null);
          setOpenId(null);
        }}
        onSave={(patch) =>
          run(async () => {
            const at = await saveSetlist(open.id, patch);
            change(open.id, { ...patch, updated_at: at });
          })
        }
        onDelete={() =>
          run(async () => {
            await deleteSetlistOnServer(open.id);
            setSetlists((list) => (list ?? []).filter((s) => s.id !== open.id));
            setOpenId(null);
          })
        }
      />
    );
  }

  return (
    <View style={styles.gap}>
      <View style={styles.toolbar}>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="New setlist name"
          style={[webStyles.input, styles.grow]}
          onSubmitEditing={() => void create()}
        />
        <Pressable
          disabled={busy || !name.trim()}
          onPress={() => void create()}
          style={[webStyles.smallButton, styles.primary, (busy || !name.trim()) && { opacity: 0.5 }]}
        >
          <Text style={[webStyles.smallButtonText, { color: "#fff" }]}>Create Setlist</Text>
        </Pressable>
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {!setlists && !error ? <Text style={webStyles.muted}>Loading…</Text> : null}
      {setlists && !setlists.length ? (
        <Text style={webStyles.body}>
          No setlists yet. Make one above, or from a score’s menu in the app.
        </Text>
      ) : null}
      <View style={[webStyles.card, setlists?.length ? null : { display: "none" }]}>
        {(setlists ?? []).map((setlist, index) => (
          <Pressable
            key={setlist.id}
            onPress={() => setOpenId(setlist.id)}
            style={[styles.row, index > 0 && styles.divider]}
          >
            <Text style={styles.title} numberOfLines={1}>
              {setlist.name}
            </Text>
            <Text style={webStyles.muted}>
              {`${setlist.score_ids.length} score${setlist.score_ids.length === 1 ? "" : "s"}`}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );

  async function create() {
    await run(async () => {
      const made = await createSetlist(userId, name);
      setSetlists((list) => [made, ...(list ?? [])]);
      setName("");
      setOpenId(made.id);
    });
  }
}

function SetlistEditor({
  setlist,
  titles,
  busy,
  error,
  onBack,
  onSave,
  onDelete,
}: {
  setlist: WebSetlist;
  titles: Record<string, string>;
  busy: boolean;
  error: string | null;
  onBack: () => void;
  onSave: (patch: { name?: string; score_ids?: string[] }) => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const [name, setName] = useState(setlist.name);
  const ids = setlist.score_ids;
  const available = Object.entries(titles)
    .filter(([id]) => !ids.includes(id))
    .sort((a, b) => a[1].localeCompare(b[1], undefined, { sensitivity: "base" }));

  return (
    <View style={styles.gap}>
      <View style={styles.toolbar}>
        <Pressable onPress={onBack} style={webStyles.smallButton}>
          <Text style={webStyles.smallButtonText}>‹ All Setlists</Text>
        </Pressable>
        <TextInput value={name} onChangeText={setName} style={[webStyles.input, styles.grow]} />
        <Pressable
          disabled={busy || !name.trim() || name.trim() === setlist.name}
          onPress={() => void onSave({ name: name.trim() })}
          style={[
            webStyles.smallButton,
            (busy || !name.trim() || name.trim() === setlist.name) && { opacity: 0.5 },
          ]}
        >
          <Text style={webStyles.smallButtonText}>Rename</Text>
        </Pressable>
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}

      <View style={webStyles.card}>
        {ids.length === 0 ? <Text style={webStyles.muted}>No scores in this setlist yet.</Text> : null}
        {ids.map((id, index) => (
          <View key={`${id}-${index}`} style={[styles.row, index > 0 && styles.divider]}>
            <Text style={styles.number}>{index + 1}</Text>
            <Text style={[styles.title, styles.grow]} numberOfLines={2}>
              {titles[id] ?? "A score that is no longer in your library"}
            </Text>
            <View style={styles.buttons}>
              {titles[id] ? (
                <Link href={`/library?open=${id}`} style={webStyles.link}>
                  Open
                </Link>
              ) : null}
              <Pressable
                disabled={busy || index === 0}
                onPress={() => void onSave({ score_ids: moveItem(ids, index, index - 1) })}
                style={[webStyles.smallButton, index === 0 && { opacity: 0.4 }]}
                accessibilityLabel="Move up"
              >
                <Text style={webStyles.smallButtonText}>↑</Text>
              </Pressable>
              <Pressable
                disabled={busy || index === ids.length - 1}
                onPress={() => void onSave({ score_ids: moveItem(ids, index, index + 1) })}
                style={[webStyles.smallButton, index === ids.length - 1 && { opacity: 0.4 }]}
                accessibilityLabel="Move down"
              >
                <Text style={webStyles.smallButtonText}>↓</Text>
              </Pressable>
              <Pressable
                disabled={busy}
                onPress={() => void onSave({ score_ids: ids.filter((_, i) => i !== index) })}
                style={webStyles.smallButton}
              >
                <Text style={webStyles.smallButtonText}>Remove</Text>
              </Pressable>
            </View>
          </View>
        ))}
      </View>

      {available.length ? (
        <View style={styles.toolbar}>
          <select
            aria-label="Add a score"
            defaultValue=""
            disabled={busy}
            onChange={(event) => {
              const id = event.target.value;
              event.target.value = "";
              if (id) void onSave({ score_ids: [...ids, id] });
            }}
            style={{
              flexGrow: 1,
              padding: 10,
              fontSize: 15,
              borderRadius: 10,
              border: "1px solid #c7c7cc",
              backgroundColor: "#fff",
            }}
          >
            <option value="">Add a score to this setlist…</option>
            {available.map(([id, title]) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </select>
        </View>
      ) : null}

      <View style={styles.toolbar}>
        <View style={styles.grow} />
        <Pressable
          disabled={busy}
          onPress={() => {
            if (window.confirm(`Delete the setlist “${setlist.name}”? Your scores stay.`)) void onDelete();
          }}
          style={[webStyles.smallButton, { backgroundColor: "#ffe5e5" }]}
        >
          <Text style={[webStyles.smallButtonText, { color: "#d0021b" }]}>Delete Setlist</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: 12 },
  toolbar: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 },
  grow: { flexGrow: 1, flex: 1, minWidth: 160 },
  primary: { backgroundColor: "#007aff" },
  error: { color: "#d0021b", fontSize: 14 },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12, paddingVertical: 10 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "#d1d1d6" },
  title: { fontSize: 16, fontWeight: "600", color: "#000" },
  number: { width: 24, textAlign: "right", color: "#6e6e73", fontSize: 14 },
  buttons: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
});
