import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

import { PrimaryButton } from '@/components/button';
import { EmptyState, Row, Section } from '@/components/grouped';
import { colors } from '@/constants/colors';
import { readable } from '@/lib/layout';
import { api, ApiError } from '@/lib/api';
import { formatShortDay } from '@/lib/format';
import { useProtectedScreen } from '@/lib/protect-screen';

/** GET /v1/tickets/:channelId/info */
interface TicketInfo {
  source: string;
  anonymityNumber: string;
  vigilances: { id: string; category: string; note: string | null; createdAt: string }[];
  /** Managers: who may not take this person in charge yet (30-day rule) */
  ineligible: { id: string; name: string; until: string }[] | null;
  reveal: { available: boolean; allowed: boolean };
}

/**
 * The écoute's information, as on the website: the person's anonymity number, the vigilances
 * noted in earlier écoutes, for managers who may not take them in charge, and in an emergency
 * their Discord id (the reason is written in the transcript, which the person never sees).
 */
export function EcouteInfo({ channelId }: { channelId: string }) {
  useProtectedScreen(`info:${channelId}`);
  const [info, setInfo] = useState<TicketInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);

  const load = useCallback(() => {
    api<TicketInfo>(`/v1/tickets/${encodeURIComponent(channelId)}/info`)
      .then(res => {
        setInfo(res);
        setError(null);
      })
      .catch(e => setError(e instanceof ApiError && e.status === 403 ? "Vous n'avez pas accès à cette écoute." : 'Impossible de charger les informations.'));
  }, [channelId]);

  useEffect(load, [load]);

  const reveal = async (reason: string) => {
    if (reason.trim().length < 10) {
      Alert.alert('Motif trop court', 'Décrivez l’urgence en quelques mots (10 caractères au moins).');
      return;
    }
    setRevealing(true);
    try {
      const res = await api<{ discordUserId: string }>(`/v1/tickets/${encodeURIComponent(channelId)}/reveal`, { body: { reason: reason.trim() } });
      setRevealed(res.discordUserId);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    } catch {
      Alert.alert('Identifiant non révélé', 'Réessayez dans un instant.');
    } finally {
      setRevealing(false);
    }
  };

  const askReveal = () => {
    const title = 'Révéler l’identifiant Discord ?';
    const message = 'En cas d’urgence uniquement. Votre nom et le motif seront notés dans la transcription (la personne ne le voit pas).';
    if (Platform.OS === 'ios') {
      Alert.prompt(title, `${message}\n\nMotif de l’urgence :`, [
        { text: 'Annuler', style: 'cancel' },
        { text: 'Révéler', style: 'destructive', onPress: (reason?: string) => void reveal(reason ?? '') },
      ], 'plain-text');
    } else {
      Alert.alert(title, `${message}\n\nLa révélation se fait sur le site pour le moment.`);
    }
  };

  if (error) return <EmptyState title="Erreur" message={error} />;
  if (!info) return <View style={styles.loading}><ActivityIndicator /></View>;

  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={[styles.content, readable]}>
      <Section footer="À indiquer dans un signalement : il identifie la personne sans révéler qui elle est.">
        <Row title="Numéro d’anonymat" detail={info.anonymityNumber} />
        <Row title="Origine" detail={info.source === 'web' ? 'Site' : 'Discord'} />
      </Section>

      <Section title="Vigilances" footer={info.vigilances.length ? 'Notées lors d’écoutes précédentes avec cette personne.' : undefined}>
        {info.vigilances.length === 0 ? (
          <Row title="Aucune vigilance pour cette personne" />
        ) : info.vigilances.map(v => (
          <Row key={v.id} title={v.category} subtitle={v.note ?? undefined} detail={formatShortDay(v.createdAt)} />
        ))}
      </Section>

      {info.ineligible && (
        <Section
          title="Ne peuvent pas la prendre en charge"
          footer="Règle des 30 jours : un·e bénévole qui a déjà écouté cette personne ne peut pas la reprendre avant cette date.">
          {info.ineligible.length === 0 ? (
            <Row title="Tout le monde peut la prendre en charge" />
          ) : info.ineligible.map(u => (
            <Row key={u.id} title={u.name} detail={`jusqu’au ${formatShortDay(u.until)}`} />
          ))}
        </Section>
      )}

      {info.reveal.allowed && info.reveal.available && (
        <Section title="Urgence">
          <View style={styles.reveal}>
            {revealed ? (
              <>
                <Text style={styles.revealLabel}>Identifiant Discord</Text>
                <Text style={styles.revealValue} selectable>{revealed}</Text>
                <Text style={styles.revealNote}>Noté dans la transcription avec votre nom et le motif.</Text>
              </>
            ) : (
              <PrimaryButton title="Révéler l’identifiant Discord" onPress={askReveal} loading={revealing} />
            )}
          </View>
        </Section>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  loading: {
    padding: 32,
  },
  content: {
    paddingTop: 16,
    paddingBottom: 32,
  },
  reveal: {
    padding: 16,
    gap: 6,
  },
  revealLabel: {
    fontSize: 13,
    color: colors.secondaryLabel,
  },
  revealValue: {
    fontSize: 22,
    fontWeight: '600',
    color: colors.label,
    fontVariant: ['tabular-nums'],
  },
  revealNote: {
    fontSize: 13,
    color: colors.secondaryLabel,
  },
});
