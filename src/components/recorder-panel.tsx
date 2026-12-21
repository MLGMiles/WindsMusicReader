import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import * as Sharing from "expo-sharing";
import { SymbolView } from "expo-symbols";
import { useEffect, useRef, useState } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import {
  addRecording,
  clockTime,
  deleteRecording,
  loadRecordings,
  type Recording,
  recordingFile,
  recordingLabel,
} from "@/lib/recordings";

/**
 * The Record tool window: record yourself while the score is open, then listen back, share or
 * delete. Recordings belong to the score and stay on this device.
 */
export function RecorderPanel({
  score,
}: {
  width: number;
  height: number;
  score: { id: string; title: string } | null;
}) {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recState = useAudioRecorderState(recorder, 250);
  const player = useAudioPlayer(null, { updateInterval: 250 });
  const playStatus = useAudioPlayerStatus(player);
  const [list, setList] = useState<Recording[]>([]);
  const [playing, setPlaying] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const startedAt = useRef(0);

  const scoreId = score?.id ?? "";
  useEffect(() => {
    let cancelled = false;
    loadRecordings().then((all) => {
      if (!cancelled) setList(all.filter((r) => r.scoreId === scoreId).reverse());
    });
    return () => {
      cancelled = true;
    };
  }, [scoreId]);

  // Back to playback-only audio when the window closes mid-recording.
  useEffect(
    () => () => {
      setAudioModeAsync({ allowsRecording: false }).catch(() => {});
    },
    [],
  );

  const start = async () => {
    setError(null);
    const permission = await requestRecordingPermissionsAsync();
    if (!permission.granted) {
      setError(
        "Microphone access is off. Turn it on in the Settings app → Winds Music Reader.",
      );
      return;
    }
    player.pause();
    setPlaying(null);
    try {
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      startedAt.current = Date.now();
      recorder.record();
    } catch (e) {
      setError(`Couldn’t start recording: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const stop = async () => {
    const seconds = recorder.currentTime || recState.durationMillis / 1000;
    try {
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      const uri = recorder.uri;
      if (!uri || !score) return;
      const saved = await addRecording(uri, {
        scoreId: score.id,
        scoreTitle: score.title,
        at: startedAt.current || Date.now(),
        seconds,
      });
      setList((current) => [saved, ...current]);
    } catch (e) {
      setError(`Couldn’t save the recording: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const play = (recording: Recording) => {
    if (playing === recording.id) {
      if (playStatus.playing) player.pause();
      else player.play();
      return;
    }
    player.replace({ uri: recordingFile(recording).uri });
    player.play();
    setPlaying(recording.id);
  };

  const share = async (recording: Recording) => {
    if (!(await Sharing.isAvailableAsync())) return;
    await Sharing.shareAsync(recordingFile(recording).uri, {
      mimeType: "audio/mp4",
      UTI: "public.mpeg-4-audio",
      dialogTitle: `${recording.scoreTitle} – ${recordingLabel(recording)}`,
    });
  };

  const remove = (recording: Recording) =>
    Alert.alert("Delete Recording?", recordingLabel(recording), [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          if (playing === recording.id) {
            player.pause();
            setPlaying(null);
          }
          await deleteRecording(recording.id);
          setList((current) => current.filter((r) => r.id !== recording.id));
        },
      },
    ]);

  const recording = recState.isRecording;
  return (
    <View style={styles.panel}>
      <View style={styles.recordRow}>
        <Pressable
          onPress={recording ? stop : start}
          disabled={!score}
          accessibilityLabel={recording ? "Stop recording" : "Start recording"}
          style={({ pressed }) => [
            styles.recordButton,
            pressed && { opacity: 0.7 },
          ]}
        >
          <View style={recording ? styles.stopSquare : styles.recordDot} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.time}>
            {recording ? clockTime(recState.durationMillis / 1000) : "Ready"}
          </Text>
          <Text style={styles.hint} numberOfLines={2}>
            {recording ? "Recording… tap to stop" : "Tap the red button to record"}
          </Text>
        </View>
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <ScrollView style={styles.list} contentContainerStyle={{ gap: 6 }}>
        {list.length === 0 ? (
          <Text style={styles.hint}>No recordings of this score yet.</Text>
        ) : null}
        {list.map((r) => {
          const active = playing === r.id;
          const progress =
            active && playStatus.duration
              ? playStatus.currentTime / playStatus.duration
              : 0;
          return (
            <View key={r.id} style={styles.item}>
              <Pressable
                onPress={() => play(r)}
                hitSlop={6}
                accessibilityLabel={active && playStatus.playing ? "Pause" : "Play"}
              >
                <SymbolView
                  name={active && playStatus.playing ? "pause.circle.fill" : "play.circle.fill"}
                  size={28}
                  tintColor="#fff"
                />
              </Pressable>
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={styles.itemTitle} numberOfLines={1}>
                  {recordingLabel(r)}
                </Text>
                {active ? (
                  <View style={styles.track}>
                    <View
                      style={[
                        styles.fill,
                        { width: `${Math.min(100, progress * 100)}%` },
                      ]}
                    />
                  </View>
                ) : (
                  <Text style={styles.hint}>{clockTime(r.seconds)}</Text>
                )}
              </View>
              <Pressable onPress={() => share(r)} hitSlop={6} accessibilityLabel="Share">
                <SymbolView name="square.and.arrow.up" size={18} tintColor="#fff" />
              </Pressable>
              <Pressable onPress={() => remove(r)} hitSlop={6} accessibilityLabel="Delete">
                <SymbolView name="trash" size={18} tintColor="#ff6961" />
              </Pressable>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { flex: 1, padding: 12, gap: 10 },
  recordRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  recordButton: {
    width: 54,
    height: 54,
    borderRadius: 27,
    borderWidth: 3,
    borderColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
  },
  recordDot: { width: 38, height: 38, borderRadius: 19, backgroundColor: "#ff3b30" },
  stopSquare: { width: 22, height: 22, borderRadius: 4, backgroundColor: "#ff3b30" },
  time: { color: "#fff", fontSize: 24, fontWeight: "600", fontVariant: ["tabular-nums"] },
  hint: { color: "rgba(255,255,255,0.65)", fontSize: 13 },
  error: { color: "#ff6961", fontSize: 13 },
  list: { flex: 1 },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "rgba(255,255,255,0.08)",
    borderRadius: 10,
    padding: 8,
  },
  itemTitle: { color: "#fff", fontSize: 14, fontWeight: "500" },
  track: { height: 4, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.2)" },
  fill: { height: 4, borderRadius: 2, backgroundColor: "#fff" },
});
