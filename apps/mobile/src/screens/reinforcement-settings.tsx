import { DateTimePicker } from '@expo/ui/community/datetime-picker';
import { useState } from 'react';
import { ActionSheetIOS, Alert, Platform, StyleSheet, Switch, View } from 'react-native';

import { PrimaryButton } from '@/components/button';
import { Row, Section } from '@/components/grouped';
import { SOLAR_GREEN } from '@/constants/colors';

/** The pauses offered, besides a date of one's choosing. */
const PAUSES: { label: string; ms: number }[] = [
  { label: '3 heures', ms: 3 * 60 * 60_000 },
  { label: '24 heures', ms: 24 * 60 * 60_000 },
  { label: '3 jours', ms: 3 * 24 * 60 * 60_000 },
  { label: '7 jours', ms: 7 * 24 * 60 * 60_000 },
];
const MAX_PAUSE_MS = 365 * 24 * 60 * 60_000;

/** The end of a pause starting now, as the API takes it. */
const endIn = (ms: number) => new Date(Date.now() + ms).toISOString();

const until = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

export type ReinforcementPrefs = { reinforcementCalls: boolean; reinforcementPausedUntil: string | null; reinforcementVoice?: boolean };

/**
 * The reinforcement calls: a manager short of volunteers during a permanence calls everyone who
 * may take écoutes. Each volunteer takes them or not, says whether a voice reinforcement suits too
 * (`canVoice`: those who may take voice écoutes), and may pause them for some time off.
 */
export function ReinforcementSettings({ prefs, canVoice = false, change }: {
  prefs: ReinforcementPrefs;
  canVoice?: boolean;
  change: (changes: { reinforcementCalls?: boolean; reinforcementPausedUntil?: string | null; reinforcementVoice?: boolean }) => Promise<void>;
}) {
  const [picking, setPicking] = useState(false);
  const [choosing, setChoosing] = useState(false);
  // The clock, read once: the screen is short-lived
  const [now] = useState(() => Date.now());
  const [date, setDate] = useState(() => new Date(Date.now() + 24 * 60 * 60_000));
  const paused = prefs.reinforcementPausedUntil && new Date(prefs.reinforcementPausedUntil).getTime() > now
    ? new Date(prefs.reinforcementPausedUntil)
    : null;

  const pauseFor = (ms: number) => void change({ reinforcementPausedUntil: endIn(ms) });
  const pauseUntil = (d: Date) => {
    setPicking(false);
    if (d.getTime() <= Date.now()) {
      Alert.alert('Date passée', 'Choisissez une fin de pause dans le futur.');
      return;
    }
    void change({ reinforcementPausedUntil: d.toISOString() });
  };

  const choosePause = () => {
    const options = [...PAUSES.map(p => p.label), 'Choisir une date…', ...(paused ? ['Reprendre maintenant'] : [])];
    const pick = (i: number) => {
      if (i < PAUSES.length) pauseFor(PAUSES[i].ms);
      else if (i === PAUSES.length) setPicking(true);
      else if (paused && i === PAUSES.length + 1) void change({ reinforcementPausedUntil: null });
    };
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        { title: 'Mettre les appels en pause', options: [...options, 'Annuler'], cancelButtonIndex: options.length, destructiveButtonIndex: paused ? options.length - 1 : undefined },
        i => {
          if (i < options.length) pick(i);
        },
      );
    } else {
      // Android's dialogs hold three buttons at most: the choices open under the row instead
      setChoosing(c => !c);
    }
  };
  const androidChoices = [
    ...PAUSES.map((p, i) => ({ label: `Pendant ${p.label}`, onPress: () => pauseFor(PAUSES[i].ms) })),
    { label: 'Jusqu’à une date…', onPress: () => setPicking(true) },
    ...(paused ? [{ label: 'Reprendre maintenant', onPress: () => void change({ reinforcementPausedUntil: null }) }] : []),
  ];

  return (
    <Section
      title="Appels à renfort"
      footer="Quand une permanence manque de bénévoles, la personne qui la coordonne peut appeler du renfort : vous recevez alors une notification, même si l’application de bureau est ouverte.">
      <Row
        title="Recevoir les appels à renfort"
        accessory={<Switch value={prefs.reinforcementCalls} onValueChange={v => void change({ reinforcementCalls: v })} trackColor={{ true: SOLAR_GREEN }} accessibilityLabel="Recevoir les appels à renfort" />}
      />
      {prefs.reinforcementCalls && canVoice && (
        <Row
          title="Disponible pour un renfort vocal"
          subtitle="Recevoir aussi les appels à renfort vocal, pour prendre des écoutes en vocal"
          accessory={<Switch value={!!prefs.reinforcementVoice} onValueChange={v => void change({ reinforcementVoice: v })} trackColor={{ true: SOLAR_GREEN }} accessibilityLabel="Disponible pour un renfort vocal" />}
        />
      )}
      {prefs.reinforcementCalls && (
        <Row
          title="Pause"
          subtitle={paused ? `Jusqu’au ${until.format(paused)}` : 'Pour quelques heures, ou un congé'}
          detail={paused ? 'En pause' : 'Aucune'}
          onPress={choosePause}
        />
      )}
      {choosing && Platform.OS === 'android' && androidChoices.map(c => (
        <Row
          key={c.label}
          title={c.label}
          chevron={false}
          onPress={() => {
            setChoosing(false);
            c.onPress();
          }}
        />
      ))}
      {picking && Platform.OS === 'ios' && (
        <View style={styles.picker}>
          <DateTimePicker
            value={date}
            mode="datetime"
            display="inline"
            locale="fr-FR"
            minimumDate={new Date(now)}
            maximumDate={new Date(now + MAX_PAUSE_MS)}
            accentColor={SOLAR_GREEN}
            onValueChange={(_e, d) => setDate(d)}
          />
          <PrimaryButton title="Mettre en pause jusque-là" onPress={() => pauseUntil(date)} />
        </View>
      )}
      {picking && Platform.OS === 'android' && (
        <DateTimePicker
          value={date}
          mode="date"
          presentation="dialog"
          minimumDate={new Date(now)}
          maximumDate={new Date(now + MAX_PAUSE_MS)}
          onChange={(e, d) => {
            if (e.type !== 'set' || !d) return setPicking(false);
            // A day chosen: the pause lasts until its end
            const end = new Date(d);
            end.setHours(23, 59, 0, 0);
            pauseUntil(end);
          }}
          onDismiss={() => setPicking(false)}
        />
      )}
    </Section>
  );
}

const styles = StyleSheet.create({
  picker: {
    paddingHorizontal: 12,
    paddingBottom: 12,
    gap: 8,
  },
});
