import { Stack } from 'expo-router/stack';

import { Audience } from '@/screens/audience';

/** The public site's visits, from Administration › Audience du site. */
export default function AudienceRoute() {
  return (
    <>
      <Stack.Screen options={{ title: 'Audience du site', headerLargeTitleEnabled: false }} />
      <Audience />
    </>
  );
}
