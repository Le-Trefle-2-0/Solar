import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { PrimaryButton, TextButton } from '@/components/button';
import { EmptyState, Row, Section } from '@/components/grouped';
import { colors } from '@/constants/colors';
import { formatAgo } from '@/lib/format';
import { readable } from '@/lib/layout';
import { useProtectedScreen } from '@/lib/protect-screen';
import { ApiError } from '@/lib/api';
import { web } from '@/lib/web';

/** GET /api/mobile/admin/documents (apps/web/app/api/mobile/admin/documents/route.ts) */
interface ReviewDocument {
  status: string;
  fileId: string | null;
  rejectReason: string | null;
}
interface Review {
  id: string;
  name: string;
  email: string;
  role: string | null;
  firstName: string | null;
  lastName: string | null;
  birthDate: string | null;
  phoneNumber: string | null;
  address: string | null;
  sentAt: string | null;
  isRenewal: boolean;
  idCard: ReviewDocument;
  casier: ReviewDocument;
}

/** The roles as people read them (stored "A,B"), without the hidden default one */
const roleNames = (role: string | null) =>
  (role ?? '').split(',').map(r => r.trim()).filter(r => r && r !== 'none').join(', ');

type DocKey = 'idCard' | 'casier';
const DOC_LABEL: Record<DocKey, string> = { idCard: 'Pièce d’identité', casier: 'Casier judiciaire' };

/** A document sent and not yet validated or refused */
const pending = (r: Review) => [r.idCard, r.casier].some(d => d.status === 'submitted' && !!d.fileId);
const fetchReviews = () => web<{ users: Review[] }>('/api/mobile/admin/documents').then(r => r.users);
const fullName = (r: Review) => [r.firstName, r.lastName].filter(Boolean).join(' ') || r.name;
const birthDay = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** The volunteers' files waiting for review, oldest first (Bénévoles on the website). */
export function ReviewsScreen() {
  useProtectedScreen('admin-reviews');
  const router = useRouter();
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setReviews(await fetchReviews());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Solar n’a pas pu répondre.');
    }
  }, []);

  useFocusEffect(useCallback(() => {
    void load();
  }, [load]));

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, readable]}
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => {
        setRefreshing(true);
        await load();
        setRefreshing(false);
      }} />}>
      <Stack.Screen options={{ title: 'Dossiers à vérifier' }} />
      {!reviews && !error && <ActivityIndicator style={{ marginTop: 48 }} />}
      {error && <EmptyState title="Liste indisponible" message={error} />}
      {reviews?.length === 0 && <EmptyState title="Tout est à jour" message="Aucun dossier n’attend de vérification." />}
      {!!reviews?.length && (
        <Section footer="Les plus anciens en premier.">
          {reviews.map(r => (
            <Row
              key={r.id}
              title={fullName(r)}
              subtitle={[r.isRenewal ? 'Renouvellement' : 'Première inscription', roleNames(r.role)].filter(Boolean).join(' · ')}
              detail={r.sentAt ? formatAgo(r.sentAt) : undefined}
              onPress={() => router.push({ pathname: '/dossiers/[userId]', params: { userId: r.id } })}
            />
          ))}
        </Section>
      )}
    </ScrollView>
  );
}

/** One document of a file: see it, validate it, or refuse it with a reason the volunteer reads. */
function DocumentReview({ review, kind, onDone }: { review: Review; kind: DocKey; onDone: () => Promise<void> }) {
  const router = useRouter();
  const doc = review[kind];
  const [refusing, setRefusing] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const act = async (body: Record<string, unknown>) => {
    setBusy(true);
    try {
      await web(`/api/mobile/admin/documents/${encodeURIComponent(review.id)}`, { body });
      setRefusing(false);
      setReason('');
      await onDone();
    } catch (e) {
      Alert.alert('Action impossible', e instanceof Error ? e.message : String(e));
      await onDone();
    } finally {
      setBusy(false);
    }
  };

  const status = doc.status === 'validated' ? 'Validé' : doc.status === 'rejected' ? `Refusé : ${doc.rejectReason ?? ''}` : doc.fileId ? 'À vérifier' : 'Pas encore envoyé';
  const reviewable = doc.status === 'submitted' && !!doc.fileId;

  return (
    <Section title={DOC_LABEL[kind]}>
      <Row title="État" detail={status} />
      {doc.fileId && (
        <Row
          title="Voir le document"
          icon={{ ios: 'doc.viewfinder', android: 'document_scanner' }}
          onPress={() => router.push({ pathname: '/document', params: { fileId: doc.fileId!, title: `${DOC_LABEL[kind]} · ${fullName(review)}` } })}
        />
      )}
      {reviewable && !refusing && (
        <View style={styles.actions}>
          {busy ? <ActivityIndicator /> : (
            <>
              <PrimaryButton title="Valider" onPress={() => void act({ action: 'validate', type: kind, examined: { [kind]: doc.fileId } })} />
              <TextButton title="Refuser…" destructive onPress={() => setRefusing(true)} />
            </>
          )}
        </View>
      )}
      {reviewable && refusing && (
        <View style={styles.actions}>
          <TextInput
            value={reason}
            onChangeText={setReason}
            placeholder="Raison du refus, lue par le bénévole"
            placeholderTextColor={colors.tertiaryLabel}
            multiline
            maxLength={500}
            autoFocus
            style={styles.reason}
            accessibilityLabel="Raison du refus"
          />
          {busy ? <ActivityIndicator /> : (
            <>
              <PrimaryButton
                title="Refuser le document"
                destructive
                disabled={!reason.trim()}
                onPress={() => void act({ action: 'reject', type: kind, reason: reason.trim(), examinedFileId: doc.fileId })}
              />
              <TextButton title="Annuler" onPress={() => setRefusing(false)} />
            </>
          )}
        </View>
      )}
    </Section>
  );
}

/** One volunteer's file: their identity, and each document to validate or refuse. */
export function ReviewScreen() {
  useProtectedScreen('admin-review');
  const router = useRouter();
  const { userId } = useLocalSearchParams<{ userId: string }>();
  const [review, setReview] = useState<Review | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      // Whatever its state: one document refused, the other is still to review
      const { user } = await web<{ user: Review }>(`/api/mobile/admin/documents/${encodeURIComponent(userId)}`);
      setReview(user);
      setError(null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setReview(null);
      else setError(e instanceof Error ? e.message : 'Solar n’a pas pu répondre.');
    }
  }, [userId]);

  useFocusEffect(useCallback(() => {
    void load();
  }, [load]));

  const validateAll = async () => {
    if (!review) return;
    try {
      await web(`/api/mobile/admin/documents/${encodeURIComponent(review.id)}`, {
        body: { action: 'validate', type: 'all', examined: { idCard: review.idCard.fileId, casier: review.casier.fileId } },
      });
      Alert.alert('Dossier validé', `Le dossier de ${fullName(review)} est complet.`);
      router.back();
    } catch (e) {
      Alert.alert('Validation impossible', e instanceof Error ? e.message : String(e));
      await load();
    }
  };

  const both = review && review.idCard.status === 'submitted' && review.casier.status === 'submitted' && review.idCard.fileId && review.casier.fileId;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={[styles.content, readable]} contentInsetAdjustmentBehavior="automatic" keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: review ? fullName(review) : 'Dossier' }} />
      {review === undefined && !error && <ActivityIndicator style={{ marginTop: 48 }} />}
      {error && <EmptyState title="Dossier indisponible" message={error} />}
      {review === null && <EmptyState title="Compte introuvable" message="Ce compte n’existe plus." />}
      {review && !pending(review) && <EmptyState title="Dossier traité" message="Aucun document de ce dossier n’attend de vérification." />}
      {review && (
        <>
          <Section title={review.isRenewal ? 'Renouvellement' : 'Première inscription'}>
            <Row title="Nom" detail={fullName(review)} />
            {review.birthDate && <Row title="Naissance" detail={birthDay.format(new Date(review.birthDate))} />}
            {review.phoneNumber && <Row title="Téléphone" detail={review.phoneNumber} />}
            {review.address && <Row title="Adresse" subtitle={review.address} />}
            <Row title="E-mail" subtitle={review.email} />
            {review.sentAt && <Row title="Envoyé" detail={formatAgo(review.sentAt)} />}
          </Section>
          <Text style={styles.hint}>Vérifiez que le nom, la date de naissance et l’adresse correspondent aux documents.</Text>
          <DocumentReview review={review} kind="idCard" onDone={load} />
          <DocumentReview review={review} kind="casier" onDone={load} />
          {both && (
            <View style={styles.actions}>
              <PrimaryButton title="Tout valider" onPress={() => void validateAll()} />
            </View>
          )}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { paddingTop: 8, paddingBottom: 40 },
  hint: { marginHorizontal: 20, marginBottom: 16, fontSize: 13, color: colors.secondaryLabel },
  actions: { padding: 12, gap: 8 },
  reason: {
    minHeight: 80,
    padding: 12,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.separator,
    color: colors.label,
    fontSize: 16,
    textAlignVertical: 'top',
  },
});
