import { Stack } from "expo-router/stack";

export default function PracticeStack() {
  return (
    <Stack>
      <Stack.Screen
        name="index"
        options={{ title: "Practice Log", headerLargeTitleEnabled: true }}
      />
    </Stack>
  );
}
