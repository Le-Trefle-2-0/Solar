import { Stack } from 'expo-router/stack';

import { SideInsets } from '@/components/side-insets';

/** Each screen of a tab, beside the iPad's sidebar rather than under it. */
export const besideSidebar = ({ children }: { children: React.ReactNode }) => <SideInsets>{children}</SideInsets>;

/** The native navigation stack of one tab, with the large iOS title. */
export function TabStack({ screen, title }: { screen: string; title: string }) {
  return (
    <Stack
      screenLayout={besideSidebar}
      screenOptions={{
        headerLargeTitleEnabled: true,
        headerTransparent: true,
        headerBackButtonDisplayMode: 'minimal',
      }}>
      <Stack.Screen name={screen} options={{ title }} />
    </Stack>
  );
}
