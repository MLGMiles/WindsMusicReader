import { Stack } from "expo-router/stack";

export default function SetlistsStack() {
  return (
    <Stack>
      <Stack.Screen name="index" options={{ title: "Setlists", headerLargeTitleEnabled: true }} />
      <Stack.Screen name="[id]" options={{ title: "" }} />
    </Stack>
  );
}
