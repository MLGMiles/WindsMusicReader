import { Image } from "expo-image";
import { useRef, useState } from "react";
import { type GestureResponderEvent, StyleSheet, View } from "react-native";

/** Four corners of the page in a photo (top left, top right, bottom right, bottom left), as fractions. */
export type Corners = [number, number][];

export const WHOLE_PHOTO: Corners = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

const clamp = (n: number) => Math.min(1, Math.max(0, n));

/** Shows a photo with the page's outline; drag the round handles onto the page's corners. */
export function CornerEditor({
  uri,
  aspect,
  corners,
  onChange,
}: {
  uri: string;
  aspect: number;
  corners: Corners;
  onChange: (corners: Corners) => void;
}) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  // The photo, fitted inside the area with room around it for the handles.
  const pad = 24;
  const room = { width: Math.max(1, size.width - pad * 2), height: Math.max(1, size.height - pad * 2) };
  const w = room.width / room.height > aspect ? room.height * aspect : room.width;
  const h = w / aspect;
  const box = { x: (size.width - w) / 2, y: (size.height - h) / 2, w, h };
  const points = corners.map(([x, y]) => [box.x + x * box.w, box.y + y * box.h]);

  return (
    <View
      style={styles.area}
      onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
    >
      {size.width > 0 ? (
        <>
          <Image
            source={{ uri }}
            style={{ position: "absolute", left: box.x, top: box.y, width: box.w, height: box.h }}
            contentFit="fill"
          />
          {points.map((a, i) => {
            const b = points[(i + 1) % 4];
            const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
            const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
            return (
              <View
                key={`edge-${i}`}
                pointerEvents="none"
                style={[
                  styles.edge,
                  {
                    left: (a[0] + b[0]) / 2 - length / 2,
                    top: (a[1] + b[1]) / 2 - 1.5,
                    width: length,
                    transform: [{ rotate: `${angle}rad` }],
                  },
                ]}
              />
            );
          })}
          {corners.map((point, i) => (
            <Handle
              key={`corner-${i}`}
              point={point}
              box={box}
              label={["Top left", "Top right", "Bottom right", "Bottom left"][i]}
              onMove={(next) => onChange(corners.map((c, j) => (j === i ? next : c)))}
            />
          ))}
        </>
      ) : null}
    </View>
  );
}

function Handle({
  point,
  box,
  label,
  onMove,
}: {
  point: [number, number];
  box: { x: number; y: number; w: number; h: number };
  label: string;
  onMove: (point: [number, number]) => void;
}) {
  const start = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const grant = (e: GestureResponderEvent) => {
    start.current = { x: point[0], y: point[1], px: e.nativeEvent.pageX, py: e.nativeEvent.pageY };
  };
  const move = (e: GestureResponderEvent) => {
    const s = start.current;
    if (!s) return;
    onMove([
      clamp(s.x + (e.nativeEvent.pageX - s.px) / box.w),
      clamp(s.y + (e.nativeEvent.pageY - s.py) / box.h),
    ]);
  };
  return (
    <View
      accessibilityLabel={`${label} corner`}
      style={[styles.handle, { left: box.x + point[0] * box.w - 24, top: box.y + point[1] * box.h - 24 }]}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={grant}
      onResponderMove={move}
    >
      <View style={styles.dot} />
    </View>
  );
}

const styles = StyleSheet.create({
  area: { flex: 1, backgroundColor: "#000" },
  edge: { position: "absolute", height: 3, backgroundColor: "#0a84ff" },
  handle: { position: "absolute", width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  dot: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 3,
    borderColor: "#fff",
    backgroundColor: "rgba(10,132,255,0.85)",
  },
});
