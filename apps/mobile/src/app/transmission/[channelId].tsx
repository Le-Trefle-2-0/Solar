import { useLocalSearchParams } from 'expo-router';

import { Transmission } from '@/screens/transmission';

export default function TransmissionRoute() {
  const { channelId } = useLocalSearchParams<{ channelId: string }>();
  return <Transmission channelId={channelId} />;
}
