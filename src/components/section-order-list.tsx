import { SymbolView } from "expo-symbols";
import { Color } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { SETTINGS_SECTION_NAMES, type SettingsSectionId } from "@/lib/storage";

export type SectionOrderListProps = {
  order: SettingsSectionId[];
  onChange: (order: SettingsSectionId[]) => void;
};

/** Everywhere but iOS: up and down buttons on each row. */
export function SectionOrderList({ order, onChange }: SectionOrderListProps) {
  const move = (index: number, by: number) => {
    const next = [...order];
    const [item] = next.splice(index, 1);
    next.splice(index + by, 0, item);
    onChange(next);
  };
  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content}>
      <View style={styles.card}>
        {order.map((id, index) => (
          <View key={id} style={[styles.row, index > 0 && styles.divider]}>
            <Text style={styles.name}>{SETTINGS_SECTION_NAMES[id]}</Text>
            <ArrowButton
              icon="chevron.up"
              label={`Move ${SETTINGS_SECTION_NAMES[id]} up`}
              disabled={index === 0}
              onPress={() => move(index, -1)}
            />
            <ArrowButton
              icon="chevron.down"
              label={`Move ${SETTINGS_SECTION_NAMES[id]} down`}
              disabled={index === order.length - 1}
              onPress={() => move(index, 1)}
            />
          </View>
        ))}
      </View>
      <Text style={styles.footer}>
        Use the arrows to put the sections you use most at the top.
      </Text>
    </ScrollView>
  );
}

function ArrowButton({
  icon,
  label,
  disabled,
  onPress,
}: {
  icon: "chevron.up" | "chevron.down";
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      style={({ pressed }) => [styles.arrow, (pressed || disabled) && { opacity: disabled ? 0.25 : 0.5 }]}
    >
      <SymbolView name={icon} size={16} tintColor={Color.ios.systemBlue} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 8 },
  card: {
    backgroundColor: Color.ios.secondarySystemGroupedBackground,
    borderRadius: 12,
    borderCurve: "continuous",
  },
  row: { flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingRight: 6, minHeight: 48, gap: 4 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Color.ios.separator },
  name: { flex: 1, fontSize: 17, color: Color.ios.label },
  arrow: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  footer: { fontSize: 13, color: Color.ios.secondaryLabel, marginHorizontal: 16 },
});
