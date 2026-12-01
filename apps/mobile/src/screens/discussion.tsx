import { useHeaderHeight } from 'expo-router/react-navigation';
import { StyleSheet, View } from 'react-native';

import { Conversation } from '@/components/conversation';
import { colors } from '@/constants/colors';

/** The website's "Discussion BE libre": the volunteers' open conversation, outside the permanences. */
const CHANNEL_ID = '1';

export function Discussion() {
  const headerHeight = useHeaderHeight();
  return (
    <View style={[styles.screen, { paddingTop: headerHeight }]}>
      <Conversation channelId={CHANNEL_ID} writable aboveTabBar emptyText="Aucun message pour l’instant." />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
});
