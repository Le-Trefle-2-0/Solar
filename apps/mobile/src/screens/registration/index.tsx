import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { Stack, useNavigation, usePreventRemove, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator, Alert, KeyboardAvoidingView, Linking, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';

import { PrimaryButton, TextButton } from '@/components/button';
import { Row, Section } from '@/components/grouped';
import { colors } from '@/constants/colors';
import { SERVER_URL } from '@/lib/config';
import { documentFromFile, documentFromScan, type PreparedDocument } from '@/lib/documents';
import { readable } from '@/lib/layout';
import { useProtectedScreen } from '@/lib/protect-screen';
import { useSession } from '@/lib/session';
import { clearDocumentsFolder, uploadDocument, web } from '@/lib/web';
import { clearTemporaryFiles, isScanAvailable, scanDocument } from '../../../modules/document-scanner/src';

/** GET /api/mobile/registration (apps/web/app/api/mobile/registration/route.ts) */
interface DocumentState {
  needed: boolean;
  status: string;
  rejectReason: string | null;
}
type ProfileField = 'firstName' | 'lastName' | 'birthDate' | 'phoneNumber' | 'addressNumber' | 'addressStreet' | 'addressPostalCode' | 'addressCity';
export interface Registration {
  hasAccess: boolean;
  documents: {
    status: string;
    show: boolean;
    isRenewal: boolean;
    deadline: string | null;
    dismissible: boolean;
    showIdentity: boolean;
    profile: Record<ProfileField, string>;
    idCard: DocumentState;
    casier: DocumentState;
  };
  agreements: {
    documents: { id: string; title: string; version: number; fileId: string }[];
    privacyVersion: string | null;
    privacyPath: string;
  } | null;
}

/** Something to do: the file to (re)send, or documents to sign. */
export const registrationPending = (r: Registration) => r.documents.show || !!r.agreements;

type DocKey = 'idCard' | 'casier';

/**
 * France Identité has no public link to its « Créer un justificatif » screen: its store page,
 * which opens the app when installed (as on the website).
 */
const FRANCE_IDENTITE_APP = Platform.select({
  ios: 'https://apps.apple.com/fr/app/france-identite/id1590142959',
  default: 'https://play.google.com/store/apps/details?id=fr.gouv.franceidentite',
});
const CASIER_URL = 'https://casier-judiciaire.justice.gouv.fr/';

const longDay = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

/** JJ/MM/AAAA as typed, to AAAA-MM-JJ; null when not a real past date. */
function isoBirthDate(typed: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(typed.trim());
  if (!m) return null;
  const [, d, mo, y] = m;
  const date = new Date(Date.UTC(+y, +mo - 1, +d));
  if (date.getUTCDate() !== +d || date.getUTCMonth() !== +mo - 1 || date > new Date() || +y < 1900) return null;
  return `${y}-${mo}-${d}`;
}
const typedBirthDate = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split('-').reverse().join('/') : '');
/** Slashes added while typing the digits */
function maskBirthDate(text: string) {
  const digits = text.replace(/\D/g, '').slice(0, 8);
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join('/');
}

const FIELDS: { key: ProfileField; label: string; placeholder: string; options?: Partial<React.ComponentProps<typeof TextInput>> }[] = [
  { key: 'firstName', label: 'Prénom', placeholder: 'Prénom', options: { autoComplete: 'given-name', textContentType: 'givenName' } },
  { key: 'lastName', label: 'Nom', placeholder: 'Nom', options: { autoComplete: 'family-name', textContentType: 'familyName' } },
  { key: 'birthDate', label: 'Date de naissance', placeholder: 'JJ/MM/AAAA', options: { keyboardType: 'number-pad', autoComplete: 'birthdate-full' } },
  { key: 'phoneNumber', label: 'Téléphone', placeholder: '06 12 34 56 78', options: { keyboardType: 'phone-pad', autoComplete: 'tel', textContentType: 'telephoneNumber' } },
  { key: 'addressNumber', label: 'N°', placeholder: '12' },
  { key: 'addressStreet', label: 'Rue', placeholder: 'Rue de la Paix', options: { autoComplete: 'street-address', textContentType: 'streetAddressLine1' } },
  { key: 'addressPostalCode', label: 'Code postal', placeholder: '75001', options: { keyboardType: 'number-pad', autoComplete: 'postal-code', textContentType: 'postalCode' } },
  { key: 'addressCity', label: 'Ville', placeholder: 'Paris', options: { textContentType: 'addressCity' } },
];

function Field({ label, error, ...input }: { label: string; error?: string } & React.ComponentProps<typeof TextInput>) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        {...input}
        accessibilityLabel={label}
        placeholderTextColor={colors.tertiaryLabel}
        style={[styles.input, error ? { borderColor: colors.danger } : null]}
      />
      {error && <Text style={styles.fieldError}>{error}</Text>}
    </View>
  );
}

function Pill({ title, onPress, icon }: { title: string; onPress: () => void; icon?: string }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.pill, pressed && { opacity: 0.6 }]}>
      <Text style={styles.pillText}>{icon ? `${icon} ${title}` : title}</Text>
    </Pressable>
  );
}

/** One document to send: scanned, or chosen among the phone's files (a PDF, a photo). */
function DocumentSlot({ title, state, prepared, error, busy, onScan, onPick, onView, onRemove, help }: {
  title: string;
  state: DocumentState;
  prepared: PreparedDocument | null;
  error?: string;
  busy: boolean;
  onScan: (() => void) | null;
  onPick: () => void;
  onView: () => void;
  onRemove: () => void;
  help: React.ReactNode;
}) {
  if (!state.needed) {
    return (
      <View style={styles.slot}>
        <Text style={styles.slotTitle}>{title}</Text>
        <Text style={styles.done}>
          {state.status === 'validated' ? '✓ Validé' : '✓ Envoyé, en cours de vérification'}
        </Text>
      </View>
    );
  }
  return (
    <View style={[styles.slot, error ? { borderColor: colors.danger } : null]}>
      <Text style={styles.slotTitle}>{title}</Text>
      {state.status === 'rejected' && state.rejectReason && (
        <Text style={styles.rejected}>Refusé : {state.rejectReason}</Text>
      )}
      {help}
      {busy ? (
        <ActivityIndicator style={{ marginVertical: 12 }} />
      ) : prepared ? (
        <View style={styles.prepared}>
          <Text style={styles.preparedLabel} numberOfLines={1}>📄 {prepared.label}</Text>
          <View style={styles.pills}>
            <Pill title="Voir" onPress={onView} />
            <Pill title="Remplacer" onPress={onScan ?? onPick} />
            <Pill title="Retirer" onPress={onRemove} />
          </View>
        </View>
      ) : (
        <View style={styles.pills}>
          {onScan && <Pill icon="📷" title="Scanner" onPress={onScan} />}
          <Pill icon="📁" title="Choisir un fichier" onPress={onPick} />
        </View>
      )}
      {error && <Text style={styles.fieldError}>{error}</Text>}
    </View>
  );
}

/**
 * The volunteer's administrative registration, from the phone (as the website's dialog and its
 * signatures): first the file (identity, ID card, criminal record), scanned with the phone or
 * chosen among its files, watermarked and sent as PDF; then, once the account has access, the
 * association's documents to sign. Also reachable while the API refuses the account for its
 * documents (the sign-in screen opens it).
 */
export function RegistrationScreen() {
  useProtectedScreen('registration');
  const router = useRouter();
  const navigation = useNavigation();
  const session = useSession();
  const [data, setData] = useState<Registration | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [profile, setProfile] = useState<Record<ProfileField, string> | null>(null);
  const [errors, setErrors] = useState<Partial<Record<ProfileField | DocKey, string>>>({});
  const [prepared, setPrepared] = useState<Partial<Record<DocKey, PreparedDocument>>>({});
  const [preparing, setPreparing] = useState<DocKey | null>(null);
  const [sending, setSending] = useState(false);
  const [signatureName, setSignatureName] = useState('');
  const [signing, setSigning] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const canScan = isScanAvailable();

  const load = useCallback(() => web<Registration>('/api/mobile/registration').then(
    next => {
      setData(next);
      setLoadError(null);
      setProfile(current => current ?? { ...next.documents.profile, birthDate: typedBirthDate(next.documents.profile.birthDate) });
    },
    (e: unknown) => setLoadError(e instanceof Error ? e.message : 'Solar n’a pas pu répondre.'),
  ), []);

  useEffect(() => {
    void load();
    // Scanned pages and PDFs are identity documents: nothing stays on the phone
    return () => {
      clearDocumentsFolder();
      clearTemporaryFiles();
    };
  }, [load]);

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const prepare = async (key: DocKey, make: () => Promise<PreparedDocument | null>) => {
    setPreparing(key);
    try {
      const doc = await make();
      if (doc) {
        prepared[key]?.file.delete();
        setPrepared(p => ({ ...p, [key]: doc }));
        setErrors(e => ({ ...e, [key]: undefined }));
      }
    } catch (e) {
      Alert.alert('Document non ajouté', e instanceof Error ? e.message : String(e));
    } finally {
      setPreparing(null);
      clearTemporaryFiles();
    }
  };

  const scan = (key: DocKey) => () =>
    void prepare(key, async () => {
      // Front and back of a card, or the pages of the criminal record
      const pages = await scanDocument(key === 'idCard' ? 4 : 6);
      return pages ? documentFromScan(pages) : null;
    });

  const pick = (key: DocKey) => () =>
    void prepare(key, async () => {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'image/jpeg', 'image/png'],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled || !result.assets[0]) return null;
      const asset = result.assets[0];
      try {
        return await documentFromFile(asset.uri, asset.name);
      } finally {
        // The picker's copy is the original, without the watermark: it does not stay on the phone
        try {
          new File(asset.uri).delete();
        } catch {
          // Already gone
        }
      }
    });

  const view = (key: DocKey) => () => {
    const doc = prepared[key];
    if (doc) router.push({ pathname: '/document', params: { uri: doc.file.uri, title: key === 'idCard' ? 'Pièce d’identité' : 'Casier judiciaire' } });
  };

  const remove = (key: DocKey) => () => {
    prepared[key]?.file.delete();
    setPrepared(p => ({ ...p, [key]: undefined }));
  };

  const send = async () => {
    if (!data || !profile) return;
    const docs = data.documents;
    const next: typeof errors = {};
    for (const f of FIELDS) if (!profile[f.key].trim()) next[f.key] = `${f.label} requis`;
    const birthDate = isoBirthDate(profile.birthDate);
    if (profile.birthDate.trim() && !birthDate) next.birthDate = 'Date invalide (JJ/MM/AAAA)';
    if (docs.idCard.needed && !prepared.idCard) next.idCard = 'Pièce d’identité requise';
    if (docs.casier.needed && !prepared.casier) next.casier = 'Extrait de casier judiciaire requis';
    setErrors(next);
    if (Object.values(next).some(Boolean)) {
      Alert.alert('Dossier incomplet', 'Complétez les champs et ajoutez les documents indiqués en rouge.');
      return;
    }
    setSending(true);
    try {
      const idCardFileId = prepared.idCard ? await uploadDocument(prepared.idCard.file) : undefined;
      const casierFileId = prepared.casier ? await uploadDocument(prepared.casier.file) : undefined;
      await web('/api/mobile/registration/documents', {
        body: { ...profile, birthDate, idCardFileId, casierFileId },
      });
      clearDocumentsFolder();
      setPrepared({});
      // The API lets the account in again once its file is sent
      await session.refresh();
      await load();
      Alert.alert('Dossier envoyé', 'Merci ! Votre dossier sera vérifié par l’équipe.');
    } catch (e) {
      Alert.alert('Envoi impossible', e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  };

  const sign = async () => {
    if (!data?.agreements) return;
    if (signatureName.trim().length < 3) {
      Alert.alert('Signature', 'Saisissez votre nom complet pour signer.');
      return;
    }
    setSigning(true);
    try {
      await web('/api/mobile/registration/agreements', {
        body: {
          documentIds: data.agreements.documents.map(d => d.id),
          privacyVersion: data.agreements.privacyVersion,
          signatureName: signatureName.trim(),
        },
      });
      setSignatureName('');
      await load();
      Alert.alert('Documents signés', 'Merci ! Une copie vous a été envoyée par e-mail.');
    } catch (e) {
      Alert.alert('Signature impossible', e instanceof Error ? e.message : String(e));
      await load();
    } finally {
      setSigning(false);
    }
  };

  const docs = data?.documents;
  const pending = !!data && registrationPending(data);
  const canLeave = !data || !pending || (docs?.show ? docs.dismissible : true);
  // Android's back button too: the file cannot be put off when the website does not allow it
  usePreventRemove(!canLeave && !leaving, () => undefined);
  // Outside the signed-in screens: when the session ends (signed out, expired), the screens beneath
  // are gone and there is nothing to go back to, so the app's start takes over
  const close = useCallback(() => {
    // This screen's own stack: router.canGoBack() also counts other navigators' history, and
    // '/' leads nowhere once signed out
    if (navigation.canGoBack()) navigation.goBack();
    else router.replace(session.status === 'signedIn' ? '/' : '/sign-in');
  }, [navigation, router, session.status]);
  // Signed out from here: back to the sign-in screen once the session is gone
  useEffect(() => {
    if (leaving && session.status !== 'signedIn' && !session.accessError) close();
  }, [leaving, session.status, session.accessError, close]);
  const title = docs?.show && docs.isRenewal ? 'Renouvellement' : 'Dossier administratif';

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen
        options={{
          title,
          // Not to be put off: the website's dialog cannot be closed either
          gestureEnabled: canLeave,
          // Android sets the title right after it, with no space of its own
          headerLeft: () => (canLeave ? (
            <View style={styles.headerLeft}><TextButton title={pending ? 'Plus tard' : 'Fermer'} onPress={close} /></View>
          ) : null),
        }}
      />
      <ScrollView
        contentContainerStyle={[styles.content, readable]}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
        {!data && !loadError && <ActivityIndicator style={{ marginTop: 48 }} />}
        {loadError && !data && (
          <View style={styles.block}>
            <Text style={styles.intro}>{loadError}</Text>
            <PrimaryButton title="Réessayer" onPress={() => void load()} />
          </View>
        )}

        {/* The documents to sign come first once the account has access, as on the website */}
        {data?.agreements && (
          <Section title="Documents à signer" footer="Lisez chaque document, puis signez-les ensemble en saisissant votre nom complet.">
            {data.agreements.documents.map(d => (
              <Row
                key={d.id}
                title={d.title}
                subtitle={d.version > 1 ? `Version ${d.version}` : undefined}
                icon={{ ios: 'doc.text', android: 'description' }}
                onPress={() => router.push({ pathname: '/document', params: { fileId: d.fileId, title: d.title } })}
              />
            ))}
            {data.agreements.privacyVersion && (
              <Row
                title="La notice de confidentialité des bénévoles"
                icon={{ ios: 'hand.raised', android: 'privacy_tip' }}
                onPress={() => void WebBrowser.openBrowserAsync(`${SERVER_URL}${data.agreements!.privacyPath}`)}
              />
            )}
          </Section>
        )}
        {data?.agreements && (
          <View style={styles.block}>
            <Field
              label="Votre nom complet, en signature"
              placeholder="Prénom Nom"
              value={signatureName}
              onChangeText={setSignatureName}
              autoComplete="name"
              textContentType="name"
              returnKeyType="done"
            />
            <PrimaryButton title="Signer" onPress={() => void sign()} loading={signing} />
          </View>
        )}

        {docs?.show && profile && (
          <>
            <Text style={styles.intro}>
              {docs.isRenewal
                ? `Il est temps de renouveler vos documents administratifs annuels. Vous avez jusqu’au ${docs.deadline ? longDay.format(new Date(docs.deadline)) : '—'} pour le faire avant que votre accès ne soit restreint.`
                : 'Pour accéder à Solar, envoyez vos informations administratives. Vos documents sont filigranés « Le Trèfle 2.0 » avant de quitter votre téléphone.'}
            </Text>

            {docs.showIdentity && (
              <Section title="Identité">
                <View style={styles.form}>
                  {FIELDS.map(f => (
                    <Field
                      key={f.key}
                      label={f.label}
                      placeholder={f.placeholder}
                      value={profile[f.key]}
                      error={errors[f.key]}
                      onChangeText={text => {
                        setProfile(p => p && { ...p, [f.key]: f.key === 'birthDate' ? maskBirthDate(text) : text });
                        if (errors[f.key]) setErrors(e => ({ ...e, [f.key]: undefined }));
                      }}
                      {...f.options}
                    />
                  ))}
                </View>
              </Section>
            )}

            <Section title="Documents">
              <View style={styles.form}>
                <DocumentSlot
                  title="Pièce d’identité (recto et verso)"
                  state={docs.idCard}
                  prepared={prepared.idCard ?? null}
                  error={errors.idCard}
                  busy={preparing === 'idCard'}
                  onScan={canScan ? scan('idCard') : null}
                  onPick={pick('idCard')}
                  onView={view('idCard')}
                  onRemove={remove('idCard')}
                  help={
                    <View style={styles.help}>
                      <Text style={styles.helpTitle}>Attestation France Identité</Text>
                      <Text style={styles.helpText}>
                        Évitez d’envoyer une copie de votre carte : créez une attestation à usage unique.{'\n'}
                        1. Ouvrez l’application France Identité et choisissez « Créer un justificatif d’identité ».{'\n'}
                        2. Destinataire : Le Trèfle 2.0 ; motif : adhésion bénévole.{'\n'}
                        3. Enregistrez le PDF, puis choisissez-le ici.
                      </Text>
                      <TextButton title="Ouvrir France Identité" onPress={() => void Linking.openURL(FRANCE_IDENTITE_APP)} />
                    </View>
                  }
                />
                <DocumentSlot
                  title="Casier judiciaire (bulletin n°3)"
                  state={docs.casier}
                  prepared={prepared.casier ?? null}
                  error={errors.casier}
                  busy={preparing === 'casier'}
                  onScan={canScan ? scan('casier') : null}
                  onPick={pick('casier')}
                  onView={view('casier')}
                  onRemove={remove('casier')}
                  help={
                    <View style={styles.help}>
                      <Text style={styles.helpText}>
                        Le bulletin n°3 se demande en ligne, gratuitement, sur le site du ministère de la Justice.
                      </Text>
                      <TextButton title="Demander en ligne" onPress={() => void WebBrowser.openBrowserAsync(CASIER_URL)} />
                    </View>
                  }
                />
              </View>
            </Section>

            <View style={styles.block}>
              <PrimaryButton title={sending ? 'Envoi en cours…' : 'Envoyer mon dossier'} onPress={() => void send()} loading={sending} />
              {!docs.dismissible && !data?.hasAccess && (
                <TextButton title="Se déconnecter" destructive onPress={() => {
                  setLeaving(true);
                  void session.signOut();
                }} />
              )}
            </View>
          </>
        )}

        {data && !pending && docs && (
          <Section title="Votre dossier">
            <Row title="Pièce d’identité" detail={statusLabel(docs.idCard.status)} />
            <Row title="Casier judiciaire" detail={statusLabel(docs.casier.status)} />
          </Section>
        )}
        {data && !pending && (
          <Text style={styles.intro}>
            {docs?.status === 'validated' ? 'Votre dossier est complet et validé. Merci !' : 'Votre dossier est envoyé : l’équipe le vérifie.'}
          </Text>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const statusLabel = (status: string) =>
  ({ validated: 'Validé', submitted: 'En vérification', rejected: 'Refusé', missing: 'À envoyer' } as Record<string, string>)[status] ?? status;

const styles = StyleSheet.create({
  headerLeft: { marginRight: Platform.OS === 'android' ? 16 : 0 },
  screen: { flex: 1, backgroundColor: colors.background },
  content: { paddingTop: 16, paddingBottom: 48 },
  intro: { marginHorizontal: 20, marginBottom: 16, fontSize: 15, lineHeight: 21, color: colors.secondaryLabel },
  block: { marginHorizontal: 16, marginBottom: 24, gap: 12 },
  form: { padding: 12, gap: 12 },
  field: { gap: 4 },
  fieldLabel: { fontSize: 13, fontWeight: '600', color: colors.secondaryLabel },
  input: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.separator,
    backgroundColor: colors.background,
    color: colors.label,
    fontSize: 16,
  },
  fieldError: { fontSize: 13, color: colors.danger },
  slot: { gap: 8, padding: 12, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.separator },
  slotTitle: { fontSize: 16, fontWeight: '600', color: colors.label },
  done: { fontSize: 15, color: colors.success },
  rejected: { fontSize: 14, color: colors.danger },
  help: { gap: 2 },
  helpTitle: { fontSize: 13, fontWeight: '600', color: colors.label },
  helpText: { fontSize: 13, lineHeight: 18, color: colors.secondaryLabel },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: colors.background,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.separator,
  },
  pillText: { fontSize: 15, fontWeight: '500', color: colors.label },
  prepared: { gap: 8 },
  preparedLabel: { fontSize: 15, color: colors.label },
});
