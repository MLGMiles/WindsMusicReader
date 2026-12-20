import { SymbolView } from "expo-symbols";
import { type ReactNode, useRef } from "react";
import {
  type GestureResponderEvent,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { WindowFrame } from "@/lib/tools-context";

export const WINDOW_BG = "rgba(28, 28, 30, 0.95)";
const TITLE_HEIGHT = 36;

type Props = {
  title: string;
  /** How solid the window's background is, 0.3 to 1 (Settings → Tool Windows). */
  opacity?: number;
  frame: WindowFrame;
  /** Where the window sits while docked (its top-right corner follows the top bar). */
  dockedTop: number;
  minWidth: number;
  minHeight: number;
  onChange: (frame: WindowFrame) => void;
  onClose: () => void;
  children: (size: { width: number; height: number }) => ReactNode;
};

/**
 * A tool window over the score. Docked, it sits under the top bar on the right; popped out,
 * it can be dragged by its title bar and resized from its bottom-right corner.
 */
export function FloatingWindow(props: Props) {
  const { frame } = props;
  const screen = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const maxWidth = screen.width - insets.left - insets.right - 16;
  const maxHeight = screen.height - insets.top - insets.bottom - 16;
  const width = Math.max(props.minWidth, Math.min(frame.width, maxWidth));
  const height = Math.max(props.minHeight, Math.min(frame.height, maxHeight));
  const left = frame.floating
    ? Math.min(
        Math.max(insets.left, frame.x),
        screen.width - insets.right - width,
      )
    : screen.width - insets.right - width - 8;
  const top = frame.floating
    ? Math.min(
        Math.max(insets.top, frame.y),
        screen.height - insets.bottom - TITLE_HEIGHT,
      )
    : props.dockedTop;

  // Where the window was when a drag or resize started (only read inside touch handlers).
  const start = useRef({ pageX: 0, pageY: 0, left: 0, top: 0, width: 0, height: 0 });
  const begin = (e: GestureResponderEvent) => {
    start.current = {
      pageX: e.nativeEvent.pageX,
      pageY: e.nativeEvent.pageY,
      left,
      top,
      width,
      height,
    };
  };
  const delta = (e: GestureResponderEvent) => ({
    dx: e.nativeEvent.pageX - start.current.pageX,
    dy: e.nativeEvent.pageY - start.current.pageY,
  });

  const moveHandlers = {
    onStartShouldSetResponder: () => true,
    onMoveShouldSetResponder: () => true,
    onResponderTerminationRequest: () => false,
    onResponderGrant: begin,
    onResponderMove: (e: GestureResponderEvent) => {
      const { dx, dy } = delta(e);
      // Dragging a docked window pops it out.
      props.onChange({
        floating: true,
        width: start.current.width,
        height: start.current.height,
        x: start.current.left + dx,
        y: start.current.top + dy,
      });
    },
  };

  const resizeHandlers = {
    onStartShouldSetResponder: () => true,
    onMoveShouldSetResponder: () => true,
    onResponderTerminationRequest: () => false,
    onResponderGrant: begin,
    onResponderMove: (e: GestureResponderEvent) => {
      const { dx, dy } = delta(e);
      props.onChange({
        floating: true,
        x: start.current.left,
        y: start.current.top,
        width: Math.max(props.minWidth, start.current.width + dx),
        height: Math.max(props.minHeight, start.current.height + dy),
      });
    },
  };

  const toggleDock = () =>
    props.onChange(
      frame.floating
        ? { ...frame, floating: false }
        : { ...frame, floating: true, x: left - 40, y: top + 40 },
    );

  return (
    <View
      style={[
        styles.window,
        {
          left,
          top,
          width,
          height,
          backgroundColor: `rgba(28, 28, 30, ${Math.min(1, Math.max(0.3, props.opacity ?? 0.95))})`,
        },
      ]}
      accessibilityLabel={`${props.title} window`}
    >
      <View style={styles.titleBar} {...moveHandlers}>
        <SymbolView
          name="line.3.horizontal"
          size={13}
          tintColor="rgba(255,255,255,0.45)"
        />
        <Text style={styles.title} numberOfLines={1}>
          {props.title}
        </Text>
        <Pressable
          onPress={toggleDock}
          hitSlop={8}
          accessibilityLabel={
            frame.floating ? `Dock ${props.title}` : `Pop out ${props.title}`
          }
          style={styles.titleButton}
        >
          <SymbolView
            name={frame.floating ? "pip.enter" : "pip.exit"}
            size={15}
            tintColor="#fff"
          />
        </Pressable>
        <Pressable
          onPress={props.onClose}
          hitSlop={8}
          accessibilityLabel={`Close ${props.title}`}
          style={[styles.titleButton, styles.closeButton]}
        >
          <SymbolView name="xmark" size={13} weight="bold" tintColor="#fff" />
        </Pressable>
      </View>
      <View style={styles.body}>
        {props.children({ width, height: height - TITLE_HEIGHT })}
      </View>
      <View
        style={styles.resizeHandle}
        {...resizeHandlers}
        accessibilityLabel={`Resize ${props.title}`}
      >
        <SymbolView
          name="arrow.down.right.and.arrow.up.left"
          size={12}
          tintColor="rgba(255,255,255,0.5)"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  window: {
    position: "absolute",
    backgroundColor: WINDOW_BG,
    borderRadius: 16,
    borderCurve: "continuous",
    overflow: "hidden",
    boxShadow: "0 8px 30px rgba(0,0,0,0.45)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.15)",
  },
  titleBar: {
    height: TITLE_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    backgroundColor: "rgba(255,255,255,0.06)",
  },
  title: { flex: 1, color: "#fff", fontSize: 14, fontWeight: "600" },
  titleButton: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.12)",
  },
  closeButton: { backgroundColor: "#ff3b30" },
  body: { flex: 1 },
  resizeHandle: {
    position: "absolute",
    right: 0,
    bottom: 0,
    width: 30,
    height: 30,
    alignItems: "center",
    justifyContent: "center",
  },
});
