import { Stack } from 'expo-router/stack';
import { Platform } from 'react-native';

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
        // iOS's large title draws over the content, which insets itself; Android's header does not,
        // and transparent it covered the top of every screen
        headerTransparent: Platform.OS === 'ios',
        headerBackButtonDisplayMode: 'minimal',
      }}>
      <Stack.Screen name={screen} options={{ title }} />
    </Stack>
  );
}
