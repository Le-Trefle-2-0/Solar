import { Stack } from 'expo-router/stack';

import { besideSidebar } from '@/components/tab-stack';

// A conversation: the small title, like Messages, so the messages get the room
export default function PermanenceLayout() {
  return (
    <Stack screenLayout={besideSidebar} screenOptions={{ headerTransparent: true, headerBackButtonDisplayMode: 'minimal' }}>
      <Stack.Screen name="permanence-chat" options={{ title: 'Permanence' }} />
    </Stack>
  );
}
