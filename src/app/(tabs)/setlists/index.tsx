import { Color, Link, router, Stack } from "expo-router";
import { Alert, FlatList, Pressable, Text } from "react-native";

import { EmptyState } from "@/components/empty-state";
import { ListRow, Separator } from "@/components/score-row";
import { useLibrary } from "@/lib/library-context";
import type { Setlist } from "@/lib/storage";
import { SymbolView } from "expo-symbols";

export default function SetlistsScreen() {
  const library = useLibrary();

  const create = () =>
    Alert.prompt("New Setlist", "Name this setlist, e.g. “Spring Concert”.", (name) => {
      if (!name.trim()) return;
      const id = library.createSetlist(name.trim());
      router.push({ pathname: "/setlists/[id]", params: { id } });
    });

  const rename = (setlist: Setlist) =>
    Alert.prompt(
      "Rename Setlist",
      undefined,
      (name) => name.trim() && library.renameSetlist(setlist.id, name.trim()),
      "plain-text",
      setlist.name
    );

  const remove = (setlist: Setlist) =>
    Alert.alert(`Delete “${setlist.name}”?`, "The scores stay in your library.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => library.deleteSetlist(setlist.id) },
    ]);

  return (
    <>
      <FlatList
        data={library.setlists}
        keyExtractor={(s) => s.id}
        contentInsetAdjustmentBehavior="automatic"
        ItemSeparatorComponent={Separator}
        contentContainerStyle={library.setlists.length === 0 ? { flexGrow: 1 } : undefined}
        ListEmptyComponent={
          library.loaded ? (
            <EmptyState
              icon="list.number"
              title="No Setlists"
              message="Group scores in performance order. Turning past the last page of one score opens the next."
              actionLabel="New Setlist"
              onAction={create}
            />
          ) : undefined
        }
        renderItem={({ item }) => (
          <Link href={{ pathname: "/setlists/[id]", params: { id: item.id } }} asChild>
            <Link.Trigger>
              <Pressable style={({ pressed }) => pressed && { opacity: 0.6 }}>
                <ListRow
                  title={item.name}
                  subtitle={`${item.scoreIds.length} score${item.scoreIds.length === 1 ? "" : "s"}`}
                  leading={<SymbolView name="list.number" size={20} tintColor={Color.ios.systemBlue} />}
                  trailing={<Text style={{ color: Color.ios.tertiaryLabel, fontSize: 17 }}>›</Text>}
                />
              </Pressable>
            </Link.Trigger>
            <Link.Menu>
              <Link.MenuAction title="Rename" icon="pencil" onPress={() => rename(item)} />
              <Link.MenuAction title="Delete" icon="trash" destructive onPress={() => remove(item)} />
            </Link.Menu>
          </Link>
        )}
      />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button icon="plus" onPress={create} />
      </Stack.Toolbar>
    </>
  );
}
