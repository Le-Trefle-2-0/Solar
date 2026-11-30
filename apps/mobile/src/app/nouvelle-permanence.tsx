import { useLocalSearchParams } from 'expo-router';

import { NewPermanence } from '@/screens/planning/new-permanence';

export default function NewPermanenceRoute() {
  const { day } = useLocalSearchParams<{ day?: string }>();
  return <NewPermanence day={day} />;
}
