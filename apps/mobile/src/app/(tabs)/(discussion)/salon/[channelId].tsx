import { useLocalSearchParams } from 'expo-router';

import { SharedConversation } from '@/screens/discussion';

export default function SharedConversationRoute() {
  const { channelId } = useLocalSearchParams<{ channelId: string }>();
  return <SharedConversation channelId={channelId} />;
}
