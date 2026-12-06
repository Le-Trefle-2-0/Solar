import { Stack } from 'expo-router/stack';

import { besideSidebar } from '@/components/tab-stack';

// The list with the large title, as in Écoutes; a conversation with the small one, as in the Permanence tab
export default function DiscussionLayout() {
  return (
    <Stack screenLayout={besideSidebar} screenOptions={{ headerTransparent: true, headerBackButtonDisplayMode: 'minimal' }}>
      <Stack.Screen name="discussion" options={{ title: 'Discussions', headerLargeTitleEnabled: true }} />
      <Stack.Screen name="salon/[channelId]" options={{ title: 'Discussion' }} />
    </Stack>
  );
}
