import { useLocalSearchParams } from 'expo-router';

import { PermanenceDetail } from '@/screens/planning/event';

export default function PermanenceRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PermanenceDetail id={id} />;
}
