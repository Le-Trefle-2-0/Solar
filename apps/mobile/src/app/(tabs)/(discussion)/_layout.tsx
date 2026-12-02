import { Stack } from 'expo-router/stack';

import { besideSidebar } from '@/components/tab-stack';

// A conversation: the small title, as in the Permanence tab
export default function DiscussionLayout() {
  return (
    <Stack screenLayout={besideSidebar} screenOptions={{ headerTransparent: true, headerBackButtonDisplayMode: 'minimal' }}>
      <Stack.Screen name="discussion" options={{ title: 'Discussion' }} />
    </Stack>
  );
}
