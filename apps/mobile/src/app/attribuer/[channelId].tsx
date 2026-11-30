import { useLocalSearchParams } from 'expo-router';

import { Assign } from '@/screens/assign';

export default function AssignRoute() {
  const { channelId } = useLocalSearchParams<{ channelId: string }>();
  return <Assign channelId={channelId} />;
}
