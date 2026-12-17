import { Stack } from 'expo-router/stack';

import { Stats } from '@/screens/stats';

/** The statistics from Administration, on phones (tablets have their own tab). */
export default function StatsRoute() {
  return (
    <>
      <Stack.Screen options={{ title: 'Statistiques', headerLargeTitleEnabled: false }} />
      <Stats />
    </>
  );
}
