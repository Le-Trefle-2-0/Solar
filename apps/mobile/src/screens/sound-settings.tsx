import { Stack } from 'expo-router/stack';
import { ScrollView, StyleSheet } from 'react-native';

import { Row, Section } from '@/components/grouped';
import { colors } from '@/constants/colors';
import { readable } from '@/lib/layout';
import { playSound, SOUND_EVENTS } from '@/lib/sounds';

const GROUPS = [
  { title: 'Écoutes', ids: ['ticketOpened', 'ticketAssigned', 'ticketMessage'] },
  { title: 'Planning', ids: ['permanenceStart'] },
  { title: 'Appels', ids: ['voiceJoin', 'voiceLeave', 'voiceMute', 'voiceUnmute'] },
];

/** The app's sounds, to hear them: the same as on the website, with nothing to set. */
export function SoundSettings() {
  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" style={{ backgroundColor: colors.background }} contentContainerStyle={[styles.content, readable]}>
      <Stack.Screen options={{ title: 'Sons', headerLargeTitleEnabled: false }} />
      {GROUPS.map((group, i) => (
        <Section
          key={group.title}
          title={group.title}
          footer={i === GROUPS.length - 1
            ? 'Touchez un son pour l’écouter. Ils ne jouent que lorsque Solar est ouvert, suivent le volume du téléphone et se taisent en mode silencieux, sauf pendant un appel.'
            : undefined}>
          {SOUND_EVENTS.filter(e => group.ids.includes(e.id)).map(e => (
            <Row
              key={e.id}
              title={e.label}
              icon={{ ios: 'speaker.wave.2', android: 'volume_up' }}
              onPress={() => void playSound(e.sound)}
              chevron={false}
              accessibilityHint="Fait entendre ce son"
            />
          ))}
        </Section>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingTop: 8,
    paddingBottom: 32,
  },
});
