import { Host, List, Section, Text } from "@expo/ui/swift-ui";
import { environment } from "@expo/ui/swift-ui/modifiers";

import type { SectionOrderListProps } from "@/components/section-order-list";
import { SETTINGS_SECTION_NAMES, type SettingsSectionId } from "@/lib/storage";

/** iOS: a native list in edit mode, so each row has a drag handle. */
export function SectionOrderList({ order, onChange }: SectionOrderListProps) {
  const move = (from: number[], to: number) => {
    const moving = from.map((i) => order[i]);
    const kept = order.filter((_, i) => !from.includes(i));
    const insertAt = to - from.filter((i) => i < to).length;
    kept.splice(insertAt, 0, ...moving);
    onChange(kept);
  };
  return (
    <Host style={{ flex: 1 }}>
      <List modifiers={[environment("editMode", "active")]}>
        <Section footer={<Text>Drag the handles to put the sections you use most at the top.</Text>}>
          <List.ForEach
            data={order}
            keyExtractor={(id: SettingsSectionId) => id}
            recycling={false}
            onMove={move}
          >
            {({ item }) => <Text>{SETTINGS_SECTION_NAMES[item]}</Text>}
          </List.ForEach>
        </Section>
      </List>
    </Host>
  );
}
