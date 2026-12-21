import { Host, List, ListItem, Switch, Text } from '@expo/ui';
import * as Application from 'expo-application';
import { useFocusEffect, useRouter } from 'expo-router';
import * as Updates from 'expo-updates';
import { useCallback, useState } from 'react';
import { Alert, Platform, useColorScheme } from 'react-native';

import { colors } from '@/constants/colors';
import { useAppLock } from '@/lib/app-lock';
import { SERVER_URL } from '@/lib/config';
import { useSession } from '@/lib/session';
import { THEME_LABELS, useThemeChoice, type ThemeChoice } from '@/lib/theme';
import { fetchAdminOverview, type AdminOverview } from '@/screens/admin';

function Row({ label, value }: { label: string; value: string }) {
  return (
    <ListItem trailing={<Text>{value}</Text>}>
      <Text>{label}</Text>
    </ListItem>
  );
}

const shortDate = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/**
 * Which over-the-air update runs, and for which native runtime: what tells, at a glance, whether
 * the last published update reached this device. A tap looks for a newer one and restarts on it.
 */
function UpdateRows() {
  const [checking, setChecking] = useState(false);
  if (!Updates.isEnabled) return <Row label="Mise à jour" value="Désactivées (développement)" />;
  const running = Updates.isEmbeddedLaunch || !Updates.updateId
    ? 'Celle de la version installée'
    : `${Updates.updateId.slice(0, 8)}${Updates.createdAt ? ` · ${shortDate.format(Updates.createdAt)}` : ''}`;

  const check = async () => {
    if (checking) return;
    setChecking(true);
    try {
      const { isAvailable } = await Updates.checkForUpdateAsync();
      if (!isAvailable) {
        Alert.alert('Solar est à jour', 'Aucune mise à jour plus récente pour cette version de l’application.');
        return;
      }
      await Updates.fetchUpdateAsync();
      Alert.alert('Mise à jour téléchargée', 'Solar redémarre pour l’appliquer.', [
        { text: 'Plus tard', style: 'cancel' },
        { text: 'Redémarrer', onPress: () => void Updates.reloadAsync() },
      ]);
    } catch (e) {
      Alert.alert('Vérification impossible', e instanceof Error ? e.message : String(e));
    } finally {
      setChecking(false);
    }
  };

  return (
    <ListItem
      onPress={() => void check()}
      supportingText={`${Updates.channel ?? '—'} · runtime ${Updates.runtimeVersion?.slice(0, 7) ?? '—'}`}
      trailing={<Text>{checking ? 'Recherche…' : running}</Text>}>
      <Text>Mise à jour</Text>
    </ListItem>
  );
}

// A native grouped list (SwiftUI on iOS, Compose on Android), like the system's own settings
export default function ParametresScreen() {
  const router = useRouter();
  const { me, roles, signOut } = useSession();
  const lock = useAppLock();
  const theme = useThemeChoice();
  // The native list follows the app's appearance, not only the phone's (Paramètres › Apparence)
  const scheme = useColorScheme();
  // The administration row only for members whose role opens some of it (read again on coming back)
  const [admin, setAdmin] = useState<AdminOverview | null>(null);
  useFocusEffect(useCallback(() => {
    fetchAdminOverview().then(setAdmin, () => setAdmin(null));
  }, []));
  const hasAdmin = !!admin && (admin.pages.length > 0 || admin.documentsToReview !== null);

  // The three choices, as the website's; tapping outside keeps the current one
  const chooseTheme = () =>
    Alert.alert('Apparence', 'Clair, sombre, ou comme le téléphone.', [
      ...(Object.keys(THEME_LABELS) as ThemeChoice[]).map(c => ({
        text: c === theme.choice ? `${THEME_LABELS[c]} ✓` : THEME_LABELS[c],
        onPress: () => theme.setChoice(c),
      })),
      // Android shows three buttons at most: there, tapping outside cancels
      ...(Platform.OS === 'ios' ? [{ text: 'Annuler', style: 'cancel' as const }] : []),
    ], { cancelable: true });

  const confirmSignOut = () =>
    Alert.alert('Se déconnecter ?', 'Vous devrez vous reconnecter pour utiliser Solar sur cet appareil.', [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Se déconnecter', style: 'destructive', onPress: () => void signOut() },
    ]);

  return (
    <Host style={{ flex: 1 }} colorScheme={scheme ?? undefined}>
      <List>
        <Row label="Nom" value={me?.name ?? '—'} />
        <Row label="Adresse e-mail" value={me?.email ?? '—'} />
        <Row label={roles.length > 1 ? 'Rôles' : 'Rôle'} value={roles.join(', ') || '—'} />
        <ListItem onPress={() => router.push('/dossier')} supportingText="Identité, pièce d’identité, casier judiciaire, documents signés">
          <Text>Dossier administratif</Text>
        </ListItem>
        {hasAdmin && (
          <ListItem
            onPress={() => router.push('/administration')}
            supportingText={admin?.documentsToReview ? `${admin.documentsToReview} dossier${admin.documentsToReview > 1 ? 's' : ''} à vérifier` : 'Bénévoles, recrutement, statistiques…'}
            trailing={admin?.documentsToReview ? <Text>{String(admin.documentsToReview)}</Text> : undefined}>
            <Text>Administration</Text>
          </ListItem>
        )}
        <ListItem onPress={() => router.push('/notifications')} supportingText="Messages, écoutes, rappels de permanence">
          <Text>Notifications</Text>
        </ListItem>
        {theme.supported && <ListItem
          onPress={chooseTheme}
          supportingText={theme.choice === 'auto' ? 'Suit le réglage du téléphone' : undefined}
          trailing={<Text>{THEME_LABELS[theme.choice]}</Text>}>
          <Text>Apparence</Text>
        </ListItem>}
        <ListItem onPress={() => router.push('/sons')} supportingText="Écouter les sons de l’application">
          <Text>Sons</Text>
        </ListItem>
        {lock.available && (
          <ListItem
            supportingText={`Demander ${lock.method} en revenant dans Solar après plus d’une minute`}
            trailing={<Switch value={lock.enabled} onValueChange={on => void lock.setEnabled(on)} />}>
            <Text>{`Verrouiller avec ${lock.method}`}</Text>
          </ListItem>
        )}
        <Row label="Version" value={`${Application.nativeApplicationVersion ?? '—'} (${Application.nativeBuildVersion ?? '—'})`} />
        <UpdateRows />
        <Row label="Serveur" value={SERVER_URL.replace(/^https?:\/\//, '')} />
        <ListItem onPress={confirmSignOut} colors={{ contentColor: colors.danger }}>
          <Text>Se déconnecter</Text>
        </ListItem>
        <ListItem onPress={() => router.push('/supprimer-compte')} supportingText="Effacer vos données et fermer votre accès" colors={{ contentColor: colors.danger }}>
          <Text>Supprimer mon compte</Text>
        </ListItem>
      </List>
    </Host>
  );
}
