import { ColorPicker, Host } from "@expo/ui/swift-ui";

/** The system color picker: a round color well that opens the full iOS color panel. */
export function ColorWell({
  color,
  onChange,
}: {
  color: string;
  onChange: (color: string) => void;
}) {
  return (
    <Host matchContents colorScheme="dark">
      <ColorPicker
        selection={color}
        onSelectionChange={(value) => onChange(value.slice(0, 7))}
      />
    </Host>
  );
}
