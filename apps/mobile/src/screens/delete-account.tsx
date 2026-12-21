import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { PrimaryButton } from '@/components/button';
import { colors } from '@/constants/colors';
import { readable } from '@/lib/layout';
import { useSession } from '@/lib/session';
import { ApiError } from '@/lib/api';
import { web } from '@/lib/web';

/** What the member types, as on the website (apps/web/app/actions/users.ts) */
const WORD = 'SUPPRIMER';

/**
 * Deleting one's own account, from the app (App Store guideline 5.1.1(v)): what goes and what
 * stays, the word to type, then DELETE /api/mobile/account. The account closes at once, as when a
 * manager removes it; the phone is then signed out.
 */
export function DeleteAccount() {
  const { me, signOut } = useSession();
  const [word, setWord] = useState('');
  const [deleting, setDeleting] = useState(false);
  const ready = word.trim().toUpperCase() === WORD;

  const remove = async () => {
    setDeleting(true);
    try {
      await web('/api/mobile/account', { method: 'DELETE', body: { confirmation: word } });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert('Compte supprimé', 'Votre compte Solar est supprimé. Merci pour tout ce que vous avez donné.');
      // The server already closed the sessions: this only forgets them on the phone
      await signOut().catch(() => undefined);
    } catch (e) {
      setDeleting(false);
      Alert.alert('Suppression impossible', e instanceof ApiError ? e.message : 'Solar n’a pas pu répondre. Réessayez.');
    }
  };

  const confirm = () =>
    Alert.alert('Supprimer votre compte ?', 'Cela ne peut pas être annulé.', [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Supprimer', style: 'destructive', onPress: () => void remove() },
    ]);

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={styles.flex} contentContainerStyle={[styles.content, readable]} keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="automatic">
        <Text style={styles.lead}>
          {me?.email ? `Le compte ${me.email} sera supprimé tout de suite, sur tous vos appareils.` : 'Votre compte sera supprimé tout de suite, sur tous vos appareils.'}
        </Text>

        <View style={styles.card}>
          <Text style={styles.heading}>Ce qui est effacé</Text>
          <Text style={styles.item}>• Votre nom, vos coordonnées et votre photo</Text>
          <Text style={styles.item}>• Votre pièce d’identité et votre extrait de casier judiciaire</Text>
          <Text style={styles.item}>• Vos connexions, appareils, clés d’accès et inscriptions aux permanences à venir</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.heading}>Ce qui est gardé</Text>
          <Text style={styles.item}>
            • Le registre des anciens bénévoles (nom, dates d’arrivée et de départ) et les documents que vous avez signés, 5 ans, comme
            l’association y est tenue
          </Text>
          <Text style={styles.item}>• Vos messages dans les écoutes, sous le nom « Compte supprimé », pour le suivi des personnes écoutées</Text>
        </View>

        <Text style={styles.label}>{`Pour confirmer, tapez ${WORD}`}</Text>
        <TextInput
          value={word}
          onChangeText={setWord}
          autoCapitalize="characters"
          autoCorrect={false}
          placeholder={WORD}
          placeholderTextColor={colors.tertiaryLabel}
          accessibilityLabel={`Tapez ${WORD} pour confirmer`}
          style={styles.input}
          editable={!deleting}
        />
        <PrimaryButton title="Supprimer mon compte" destructive disabled={!ready} loading={deleting} onPress={confirm} />
        <Text style={styles.footnote}>
          Si vous faites une pause, vous pouvez aussi simplement vous déconnecter, ou demander à un·e responsable de suspendre votre accès.
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, gap: 16 },
  lead: { fontSize: 17, color: colors.label },
  card: { backgroundColor: colors.card, borderRadius: 12, borderCurve: 'continuous', padding: 16, gap: 6 },
  heading: { fontSize: 15, fontWeight: '600', color: colors.label },
  item: { fontSize: 15, color: colors.secondaryLabel },
  label: { fontSize: 15, color: colors.label, marginTop: 4 },
  input: {
    backgroundColor: colors.card,
    borderRadius: 10,
    borderCurve: 'continuous',
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 17,
    color: colors.label,
  },
  footnote: { fontSize: 13, color: colors.secondaryLabel },
});
