import { router, Stack } from "expo-router";

import { SectionOrderList } from "@/components/section-order-list";
import { useLibrary } from "@/lib/library-context";
import { SETTINGS_SECTIONS } from "@/lib/storage";

/** Reorder the sections of Settings. Saved with the other settings, so it follows the account. */
export default function ArrangeSettingsScreen() {
  const library = useLibrary();
  return (
    <>
      <SectionOrderList
        order={library.settings.settingsOrder}
        onChange={(settingsOrder) => library.updateSettings({ settingsOrder })}
      />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          onPress={() => library.updateSettings({ settingsOrder: [...SETTINGS_SECTIONS] })}
        >
          Reset
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button variant="done" onPress={() => router.back()}>
          Done
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
    </>
  );
}
