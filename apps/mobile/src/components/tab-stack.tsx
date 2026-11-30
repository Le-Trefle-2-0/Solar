import { Stack } from 'expo-router/stack';

/** The native navigation stack of one tab, with the large iOS title. */
export function TabStack({ screen, title }: { screen: string; title: string }) {
  return (
    <Stack
      screenOptions={{
        headerLargeTitleEnabled: true,
        headerTransparent: true,
        headerBackButtonDisplayMode: 'minimal',
      }}>
      <Stack.Screen name={screen} options={{ title }} />
    </Stack>
  );
}
