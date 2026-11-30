import { useLocalSearchParams } from 'expo-router';

import { Ecoute } from '@/screens/ecoute';

export default function EcouteRoute() {
  const { channelId } = useLocalSearchParams<{ channelId: string }>();
  return <Ecoute channelId={channelId} />;
}
