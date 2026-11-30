import { useLocalSearchParams } from 'expo-router';

import { EcouteInfo } from '@/screens/ecoute/info';

export default function EcouteInfoRoute() {
  const { channelId } = useLocalSearchParams<{ channelId: string }>();
  return <EcouteInfo channelId={channelId} />;
}
