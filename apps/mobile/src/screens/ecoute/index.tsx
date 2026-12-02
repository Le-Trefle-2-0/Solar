import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { Stack } from 'expo-router/stack';
import { SymbolView } from 'expo-symbols';
import { Alert, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { PrimaryButton } from '@/components/button';
import { CallBar } from '@/components/call-bar';
import { Conversation } from '@/components/conversation';
import { colors } from '@/constants/colors';
import { api } from '@/lib/api';
import { useEcoutes } from '@/lib/ecoutes';
import { useProtectedScreen } from '@/lib/protect-screen';
import { ecouteTitle } from '@/lib/format';
import { useSession } from '@/lib/session';
import { useViewingChannel } from '@/lib/sound-cues';
import { useCall } from '@/lib/voice/call';

const STATUS: Record<string, string> = {
  waiting: "En attente d'attribution",
  started: 'En cours',
  closed: 'Terminée',
  commented: 'Archivée',
};

/**
 * An écoute's conversation. Full screen on a phone; on a large screen it can also sit beside the
 * list (`onClose`: then it draws its own title bar, and closing goes back to the list's placeholder).
 */
export function Ecoute({ channelId, onClose }: { channelId: string; onClose?: () => void }) {
  useProtectedScreen(`ecoute:${channelId}`);
  const router = useRouter();
  const embedded = !!onClose;
  useViewingChannel(channelId);
  const headerHeight = useHeaderHeight();
  const { me, can } = useSession();
  const { byChannel, refresh } = useEcoutes();
  const ticket = byChannel(channelId);

  const mineTicket = !!ticket && ticket.assignedUserId === me?.id;
  // The server's rule: an open écoute (waiting or in progress), for those who may write in every
  // écoute (a manager announcing the wait before it is assigned), or its volunteer
  const open = !!ticket && (ticket.statusName === 'waiting' || ticket.statusName === 'started');
  const writable = open && (can('tickets.send_message_all') || (mineTicket && can('tickets.send_message')));
  const mayAssign = can('tickets.attribute') && open;
  const mayClose = mineTicket && ticket?.statusName === 'started' && can('tickets.close');
  // Managers: an écoute nobody took in charge (the person left) is archived without a transmission
  const mayArchive = ticket?.statusName === 'waiting' && !ticket.assignedUserId && can('tickets.attribute') && can('tickets.close');
  // The transmission of an ended écoute: its volunteer, or those who may read every écoute
  const mayReport = ticket?.statusName === 'closed' && can('tickets.transmission') && (mineTicket || can('tickets.read_all'));
  // The écoute's information (vigilances, anonymity number…): the server's canAccessTicket
  const mayInfo = !!ticket && (can('tickets.read_all') || (mineTicket && can('tickets.send_message')));

  const openTransmission = () => router.push({ pathname: '/transmission/[channelId]', params: { channelId } });

  // ---- Voice: the écoute's volunteer (or those who may write in every écoute) calls the person ----
  const voice = useCall();
  const room = { type: 'ticket' as const, channelId };
  const inCall = voice.isIn(room);
  const mayCall = ticket?.statusName === 'started' && can('tickets.launch_voice') && (mineTicket || can('tickets.send_message_all'));

  const startCall = async () => {
    if (!ticket) return;
    try {
      // Switches the écoute to voice: the person gets the call button (website) or a link (Discord)
      if (!ticket.voice) await api('/v1/voice/tickets', { body: { channelId } });
      // The call screen opens; it can be closed to go on writing
      if (await voice.start(room, ecouteTitle(ticket.id))) router.push('/appel');
      void refresh();
    } catch {
      Alert.alert("Impossible de lancer l'appel", 'Réessayez dans un instant.');
    }
  };

  const confirmCall = () =>
    ticket?.voice
      ? void startCall()
      : Alert.alert(
        'Passer en appel vocal ?',
        ticket?.source === 'discord'
          ? 'La personne recevra un lien sur Discord pour vous rejoindre.'
          : 'La personne verra un bouton pour vous rejoindre dans sa fenêtre de discussion.',
        [{ text: 'Annuler', style: 'cancel' }, { text: 'Appeler', onPress: () => void startCall() }],
      );

  // Hanging up ends the call for both: the écoute goes on in text
  const endCall = voice.hangUp;

  const personJoined = !!voice.call?.participants.some(p => !p.self);
  const callBanner = inCall && voice.call ? (
    <CallBar
      call={voice.call}
      onMute={voice.setMuted}
      onHangUp={endCall}
      onOpen={() => router.push('/appel')}
      summary={personJoined
        ? 'La personne est en ligne'
        : ticket?.source === 'discord' ? 'En attente de la personne (lien envoyé sur Discord)' : 'En attente de la personne (bouton dans sa fenêtre)'}
    />
  ) : ticket?.voice && open ? (
    <View style={styles.status}>
      <Text style={styles.voice}>{mayCall ? 'Appel vocal en cours.' : 'Appel vocal en cours avec le ou la bénévole.'}</Text>
      {mayCall && <PrimaryButton title="Rejoindre l'appel" onPress={() => void startCall()} />}
    </View>
  ) : undefined;

  const close = () =>
    Alert.alert("Terminer l'écoute ?", 'La personne ne pourra plus écrire. Vous rédigerez ensuite la transmission.', [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Terminer',
        style: 'destructive',
        onPress: async () => {
          try {
            await api('/v1/tickets/close', { body: { channelID: channelId } });
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            await refresh();
            Alert.alert('Écoute terminée', 'Rédigez la transmission tant que l’échange est frais.', [
              { text: 'Plus tard', style: 'cancel' },
              { text: 'Rédiger', style: 'default', onPress: openTransmission },
            ]);
          } catch {
            Alert.alert("Impossible de terminer l'écoute", 'Réessayez dans un instant.');
          }
        },
      },
    ]);

  const archive = async (reason?: string) => {
    try {
      await api('/v1/tickets/close', {
        body: { channelID: channelId, withoutTransmission: true, ...(reason?.trim() ? { reason: reason.trim().slice(0, 500) } : {}) },
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await refresh();
      if (onClose) onClose();
      else router.back();
    } catch {
      Alert.alert("Impossible de fermer l'écoute", 'Réessayez dans un instant.');
    }
  };

  const confirmArchive = () => {
    const title = 'Fermer sans attribution ?';
    const message = "Personne n'a pris cette écoute : elle sera archivée directement, sans transmission, avec votre nom.";
    // iOS asks for the reason in the same alert
    if (Platform.OS === 'ios') {
      Alert.prompt(title, `${message}\n\nMotif (facultatif) :`, [
        { text: 'Annuler', style: 'cancel' },
        { text: 'Fermer', style: 'destructive', onPress: (reason?: string) => void archive(reason) },
      ], 'plain-text', '', 'default');
      return;
    }
    Alert.alert(title, message, [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Fermer', style: 'destructive', onPress: () => void archive() },
    ]);
  };

  // Why there is no composer
  const footer = !ticket
    ? null
    : mayReport
      ? (
        <View style={styles.footerAction}>
          <Text style={styles.footerText}>Écoute terminée : la transmission reste à rédiger.</Text>
          <PrimaryButton title="Rédiger la transmission" onPress={openTransmission} />
        </View>
      )
      : !open
        ? 'Cette écoute est terminée.'
        : ticket.statusName === 'waiting'
          ? mayAssign ? "En attente d'attribution : attribuez-la pour qu'un·e bénévole réponde." : "En attente d'attribution."
          : ticket.spectating
            ? 'Vous observez cette écoute en lecture seule.'
            : !mineTicket
              ? 'Cette écoute est suivie par un·e autre bénévole.'
              : "Votre rôle ne permet pas d'écrire dans les écoutes.";

  const titleView = (leading: boolean) => (
    <View style={styles.headerTitle} accessible accessibilityRole="header">
      <Text style={styles.headerTitleText} numberOfLines={1}>{ticket ? ecouteTitle(ticket.id) : 'Écoute'}</Text>
      {ticket && (
        <Text style={styles.headerSubtitle} numberOfLines={1}>
          {STATUS[ticket.statusName] ?? ticket.statusLabel ?? ticket.statusName}
          {ticket.source === 'discord' ? ' · Discord' : ' · Site'}
        </Text>
      )}
    </View>
  );

  const actionsView = (
    <View style={styles.headerActions}>
      {mayInfo && (
        <Pressable
          onPress={() => router.push({ pathname: '/infos/[channelId]', params: { channelId } })}
          accessibilityRole="button"
          accessibilityLabel="Informations de l'écoute"
          style={styles.headerButton}>
          <SymbolView name={{ ios: 'info.circle', android: 'info' }} size={22} tintColor={colors.label} />
        </Pressable>
      )}
      {mayCall && !inCall && !ticket?.voice && (
        <Pressable onPress={confirmCall} accessibilityRole="button" accessibilityLabel="Appeler la personne" style={styles.headerButton}>
          <SymbolView name={{ ios: 'phone', android: 'call' }} size={22} tintColor={colors.label} />
        </Pressable>
      )}
      {mayAssign && (
        <Pressable
          onPress={() => router.push({ pathname: '/attribuer/[channelId]', params: { channelId } })}
          accessibilityRole="button"
          accessibilityLabel="Attribuer l'écoute"
          style={styles.headerButton}>
          <SymbolView name={{ ios: 'person.badge.plus', android: 'person_add' }} size={22} tintColor={colors.label} />
        </Pressable>
      )}
      {mayArchive && (
        <Pressable onPress={confirmArchive} accessibilityRole="button" accessibilityLabel="Fermer sans attribution" style={styles.headerButton}>
          <SymbolView name={{ ios: 'xmark.circle', android: 'cancel' }} size={22} tintColor={colors.label} />
        </Pressable>
      )}
      {mayReport && (
        <Pressable onPress={openTransmission} accessibilityRole="button" accessibilityLabel="Rédiger la transmission" style={styles.headerButton}>
          <SymbolView name={{ ios: 'square.and.pencil', android: 'edit_note' }} size={22} tintColor={colors.label} />
        </Pressable>
      )}
      {mayClose && (
        <Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Terminer l'écoute" style={styles.headerButton}>
          <SymbolView name={{ ios: 'checkmark.circle', android: 'task_alt' }} size={22} tintColor={colors.label} />
        </Pressable>
      )}
    </View>
  );

  return (
    // The iOS 26 navigation bar is transparent and floats over the content: the screen starts below it
    <View style={[styles.screen, { paddingTop: headerHeight }]}>
      {embedded ? (
        <View style={styles.paneHeader}>
          {titleView(true)}
          {actionsView}
        </View>
      ) : (
        <Stack.Screen
          options={{
            title: ticket ? ecouteTitle(ticket.id) : 'Écoute',
            // Title and status, like a conversation's name and details in Messages
            headerTitle: () => titleView(false),
            headerRight: () => actionsView,
          }}
        />
      )}

      <Conversation
        channelId={channelId}
        writable={writable}
        footer={footer}
        quickReplies
        banner={callBanner}
        aboveTabBar={embedded}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  // Each icon in a 40 pt square (a comfortable target), apart from its neighbours and the
  // edges of the header's capsule
  headerActions: {
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 6,
    alignItems: 'center',
  },
  headerButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    alignItems: 'center',
    maxWidth: 220,
  },
  headerTitleLeading: {
    alignItems: 'flex-start',
    maxWidth: undefined,
    flexShrink: 1,
  },
  // Beside the list, on a large screen: its own title bar, like the navigation bar it replaces
  paneHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    minHeight: 52,
    paddingLeft: 20,
    paddingRight: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.separator,
  },
  headerTitleText: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.label,
  },
  headerSubtitle: {
    fontSize: 12,
    color: colors.secondaryLabel,
  },
  status: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.separator,
  },
  footerAction: {
    gap: 12,
  },
  footerText: {
    fontSize: 15,
    lineHeight: 21,
    color: colors.secondaryLabel,
    textAlign: 'center',
  },
  voice: {
    fontSize: 13,
    color: colors.success,
    textAlign: 'center',
  },
});
