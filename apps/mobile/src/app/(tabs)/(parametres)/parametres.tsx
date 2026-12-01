import { Host, List, ListItem, Switch, Text } from '@expo/ui';
import * as Application from 'expo-application';
import { useRouter } from 'expo-router';
import { Alert } from 'react-native';

import { colors } from '@/constants/colors';
import { useAppLock } from '@/lib/app-lock';
import { SERVER_URL } from '@/lib/config';
import { useSession } from '@/lib/session';

function Row({ label, value }: { label: string; value: string }) {
  return (
    <ListItem trailing={<Text>{value}</Text>}>
      <Text>{label}</Text>
    </ListItem>
  );
}

// A native grouped list (SwiftUI on iOS, Compose on Android), like the system's own settings
export default function ParametresScreen() {
  const router = useRouter();
  const { me, roles, signOut } = useSession();
  const lock = useAppLock();

  const confirmSignOut = () =>
    Alert.alert('Se déconnecter ?', 'Vous devrez vous reconnecter pour utiliser Solar sur cet appareil.', [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Se déconnecter', style: 'destructive', onPress: () => void signOut() },
    ]);

  return (
    <Host style={{ flex: 1 }}>
      <List>
        <Row label="Nom" value={me?.name ?? '—'} />
        <Row label="Adresse e-mail" value={me?.email ?? '—'} />
        <Row label={roles.length > 1 ? 'Rôles' : 'Rôle'} value={roles.join(', ') || '—'} />
        <ListItem onPress={() => router.push('/notifications')} supportingText="Messages, écoutes, rappels de permanence">
          <Text>Notifications</Text>
        </ListItem>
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
        <Row label="Serveur" value={SERVER_URL.replace(/^https?:\/\//, '')} />
        <ListItem onPress={confirmSignOut} colors={{ contentColor: colors.danger }}>
          <Text>Se déconnecter</Text>
        </ListItem>
      </List>
    </Host>
  );
}
