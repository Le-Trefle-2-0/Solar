import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Row, Section } from '@/components/grouped';
import { colors, SOLAR_GREEN } from '@/constants/colors';
import { readable } from '@/lib/layout';
import { api, ApiError } from '@/lib/api';
import { useEcoutes } from '@/lib/ecoutes';
import { ecouteTitle } from '@/lib/format';

const MAX = 10_000;

/** A field of the form: its label above, the text below, growing with it. */
function Field({ label, value, onChange, placeholder, required }: {
  label: string;
  value: string;
  onChange: (text: string) => void;
  placeholder: string;
  required?: boolean;
}) {
  return (
    <Section title={required ? `${label} *` : label}>
      <View style={styles.field}>
        <TextInput
          style={styles.input}
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor={colors.tertiaryLabel}
          multiline
          maxLength={MAX}
          scrollEnabled={false}
          accessibilityLabel={label}
        />
      </View>
    </Section>
  );
}

/**
 * The transmission of an ended écoute, as on the website: what it was about, what was observed,
 * anything else to pass on, and its categories. Sending it archives the écoute.
 */
export function Transmission({ channelId }: { channelId: string }) {
  const router = useRouter();
  const { byChannel, refresh } = useEcoutes();
  const ticket = byChannel(channelId);

  const [problematic, setProblematic] = useState('');
  const [observations, setObservations] = useState('');
  const [info, setInfo] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [categories, setCategories] = useState<string[] | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let active = true;
    api<{ categories: string[] }>('/v1/settings/ticket-categories')
      .then(res => {
        if (active) setCategories(res.categories ?? []);
      })
      .catch(() => {
        if (active) setCategories([]);
      });
    return () => {
      active = false;
    };
  }, []);

  const dirty = !!(problematic.trim() || observations.trim() || info.trim() || chosen.length);
  const missing = [
    !problematic.trim() && 'la problématique',
    !observations.trim() && 'les observations',
    !chosen.length && 'au moins une catégorie',
  ].filter(Boolean) as string[];

  const toggle = (category: string) => {
    void Haptics.selectionAsync();
    setChosen(prev => (prev.includes(category) ? prev.filter(c => c !== category) : [...prev, category]));
  };

  const cancel = () => {
    if (!dirty) return router.back();
    Alert.alert('Abandonner la transmission ?', 'Ce que vous avez écrit sera perdu. Vous pourrez la rédiger plus tard depuis la liste des écoutes.', [
      { text: 'Continuer', style: 'cancel' },
      { text: 'Abandonner', style: 'destructive', onPress: () => router.back() },
    ]);
  };

  const send = async () => {
    if (missing.length) {
      Alert.alert('Transmission incomplète', `Il manque ${missing.join(', ')}.`);
      return;
    }
    setSending(true);
    try {
      await api('/v1/tickets/transmission', {
        body: {
          channelID: channelId,
          problematic: problematic.trim(),
          observations: observations.trim(),
          ...(info.trim() ? { info: info.trim() } : {}),
          categories: chosen,
        },
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await refresh();
      // Back to the list: the écoute is archived
      router.dismissAll();
    } catch (e) {
      const notWaiting = e instanceof ApiError && e.status === 409;
      Alert.alert(
        "La transmission n'a pas été envoyée",
        notWaiting ? "Cette écoute n'attend plus de transmission." : e instanceof ApiError && e.status === 403 ? "Vous n'avez pas accès à cette écoute." : 'Vérifiez votre connexion et réessayez. Votre texte est conservé.',
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[styles.content, readable]}
      contentInsetAdjustmentBehavior="automatic"
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive">
      <Stack.Screen
        options={{
          title: ticket ? `Transmission · ${ecouteTitle(ticket.id)}` : 'Transmission',
          // Text written is not lost by a swipe: closing asks first
          gestureEnabled: !dirty,
          headerLeft: () => (
            <Pressable onPress={cancel} accessibilityRole="button" hitSlop={8}>
              <Text style={styles.headerButton}>Annuler</Text>
            </Pressable>
          ),
          headerRight: () =>
            sending ? <ActivityIndicator /> : (
              <Pressable onPress={() => void send()} accessibilityRole="button" hitSlop={8} accessibilityHint="Archive l'écoute">
                <Text style={[styles.headerButton, styles.headerButtonStrong, missing.length > 0 && { opacity: 0.4 }]}>Envoyer</Text>
              </Pressable>
            ),
        }}
      />

      <Field
        label="Problématique de l'écoute"
        required
        value={problematic}
        onChange={setProblematic}
        placeholder="Ce dont la personne voulait parler"
      />
      <Field
        label="Observations générales"
        required
        value={observations}
        onChange={setObservations}
        placeholder="Comment l'échange s'est passé, ce que vous avez remarqué"
      />
      <Field
        label="Informations supplémentaires"
        value={info}
        onChange={setInfo}
        placeholder="Facultatif"
      />

      <Section title="Catégories *" footer="Une ou plusieurs, correspondant à l'échange.">
        {categories === null ? (
          <View style={styles.loading}><ActivityIndicator /></View>
        ) : categories.map(category => {
          const on = chosen.includes(category);
          return (
            <Row
              key={category}
              title={category}
              onPress={() => toggle(category)}
              chevron={false}
              accessibilityHint={on ? 'Sélectionnée' : undefined}
              accessory={on ? <SymbolView name={{ ios: 'checkmark', android: 'check' }} size={18} tintColor={SOLAR_GREEN} /> : undefined}
            />
          );
        })}
      </Section>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingBottom: 32,
  },
  headerButton: {
    fontSize: 17,
    color: colors.label,
  },
  headerButtonStrong: {
    fontWeight: '600',
  },
  field: {
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  input: {
    minHeight: 88,
    fontSize: 17,
    lineHeight: 22,
    color: colors.label,
    paddingVertical: 8,
    textAlignVertical: 'top',
  },
  loading: {
    padding: 16,
  },
});
