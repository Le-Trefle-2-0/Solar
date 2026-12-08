import * as Haptics from 'expo-haptics';
import { useIsFocused } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  ActionSheetIOS,
  ActivityIndicator,
  Alert,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, SOLAR_GREEN } from '@/constants/colors';
import { api, ApiError } from '@/lib/api';
import { formatDay, sameDay } from '@/lib/format';
import { useKeyCommand } from '@/lib/key-commands';
import { centeringInset, readable } from '@/lib/layout';
import { useSession } from '@/lib/session';
import { isSharedRoom, useSharedChannels } from '@/lib/shared-channels';
import { useSocket } from '@/lib/socket';
import { authorLabel, type Message, type Reaction } from '@/lib/types';
import { mentionsToText } from '@/lib/mentions';
import { roleColorOf, type RoleLook } from '@/lib/role-colors';
import { EmojiPicker } from '@/components/emoji-picker';
import { MessageActions } from '@/components/message-actions';
import { SwipeToReply } from '@/components/swipe-to-reply';
import { MessageBubble } from '@/screens/ecoute/message-bubble';

const PAGE = 50;
const TYPING_SHOWN_MS = 4000;
const TYPING_SENT_EVERY_MS = 2500;

/** Whether the keyboard is up: the composer then sits on it, not above the tab bar or home indicator. */
function useKeyboardShown() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setShown(true));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setShown(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return shown;
}

/**
 * A channel's messages, live, with the composer when `writable` (otherwise `footer` says why):
 * an écoute, or a permanence's channel. The parent places it below its navigation bar.
 */
export function Conversation({ channelId, writable, footer, banner, emptyText = 'Aucun message pour le moment.', aboveTabBar = false, quickReplies = false }: {
  /** The ⚡ button: the team's ready-made messages (écoutes) */
  quickReplies?: boolean;
  channelId: string;
  writable: boolean;
  /** Why there is no composer: text, or text with an action */
  footer?: ReactNode;
  /** Shown above the messages. */
  banner?: ReactNode;
  emptyText?: string;
  /** In a tab: the floating tab bar needs some air between it and the composer */
  aboveTabBar?: boolean;
}) {
  // In a tab, this includes the tab bar: each tab measures its own safe area
  const insets = useSafeAreaInsets();
  const keyboardShown = useKeyboardShown();
  const { me, can } = useSession();
  const { socket } = useSocket();
  const { permanence: sharedPermanence, setShown } = useSharedChannels();
  // A shared channel (Discussions, Permanence) on screen: it never shows as unread meanwhile
  const focused = useIsFocused();
  useEffect(() => {
    setShown(channelId, focused);
    return () => setShown(channelId, false);
  }, [channelId, focused, setShown]);
  // Their rooms are the unread marks' too: closing the conversation does not leave them
  const stayInRoom = useRef(false);
  useEffect(() => {
    stayInRoom.current = isSharedRoom(channelId, sharedPermanence?.channelId);
  }, [channelId, sharedPermanence?.channelId]);

  const [messages, setMessages] = useState<Message[]>([]); // oldest first
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  /** The conversation's own width (a column on iPad): the composer's content stays under the messages. */
  const [width, setWidth] = useState(0);
  const [typing, setTyping] = useState<string | null>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingSent = useRef(0);
  /** The message being answered, shown above the composer */
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  /** The message whose long-press menu is open */
  const [actionsFor, setActionsFor] = useState<Message | null>(null);
  /** The message getting a reaction from the full emoji picker */
  const [pickerFor, setPickerFor] = useState<Message | null>(null);
  const input =useRef<ComponentRef<typeof TextInput>>(null);
  /** Members' names, for the mentions written on the website ("<@id>" shown as "@Name") */
  const [names, setNames] = useState<ReadonlyMap<string, string>>(() => new Map());
  /** Roles' colours: a member's name takes their highest coloured role's, as on the website */
  const [roles, setRoles] = useState<RoleLook[]>([]);

  useEffect(() => {
    let active = true;
    api<{ members?: { id: string; username: string }[] }>(`/v1/channel/${encodeURIComponent(channelId)}/members`)
      .then(res => {
        if (active) setNames(new Map((res.members ?? []).map(m => [m.id, m.username])));
      })
      .catch(() => undefined);
    api<{ roles?: RoleLook[] }>('/v1/admin/roles')
      .then(res => {
        if (active && Array.isArray(res.roles)) setRoles(res.roles);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [channelId]);

  // ---- Messages: the latest page, then older ones on demand ----
  useEffect(() => {
    let active = true;
    api<Message[]>(`/v1/messages/${encodeURIComponent(channelId)}?limit=${PAGE}`)
      .then(page => {
        if (!active) return;
        setMessages(page);
        setHasMore(page.length === PAGE);
        setLoadError(null);
      })
      .catch(e => {
        if (active) setLoadError(e instanceof ApiError && e.status === 403 ? "Vous n'avez pas accès à cette conversation." : 'Impossible de charger les messages.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [channelId]);

  const loadOlder = async () => {
    if (!hasMore || loadingMore || messages.length === 0) return;
    setLoadingMore(true);
    try {
      const page = await api<Message[]>(`/v1/messages/${encodeURIComponent(channelId)}?limit=${PAGE}&before=${messages[0].timestamp}`);
      setMessages(prev => [...page.filter(m => !prev.some(p => p.id === m.id)), ...prev]);
      setHasMore(page.length === PAGE);
    } catch {
      // Scrolling up again retries
    } finally {
      setLoadingMore(false);
    }
  };

  // Read: the unread mark goes away on the website too
  const markRead = useCallback(() => {
    void api(`/v1/channel/${encodeURIComponent(channelId)}/read`, { method: 'POST', body: {} }).catch(() => undefined);
  }, [channelId]);

  useEffect(() => {
    if (messages.length) markRead();
  }, [messages.length, markRead]);

  // ---- Realtime: join the channel's room, follow its messages ----
  useEffect(() => {
    if (!socket) return;
    const listen = () => socket.emit('listen', { id: channelId }, () => undefined);
    listen();
    const onMessage = (incoming: Message) => {
      if (incoming?.channel?.id !== channelId) return;
      // Older relays named a live message's author as username only (the API says name)
      const raw = incoming.author as (Message['author'] & { username?: string }) | null;
      const m: Message = raw && !raw.name && raw.username ? { ...incoming, author: { ...raw, name: raw.username } } : incoming;
      setMessages(prev => (prev.some(p => p.id === m.id) ? prev : [...prev, m]));
      if (m.author?.id !== me?.id) setTyping(null);
    };
    const onDelete = (p: { messageID: number }) => setMessages(prev => prev.filter(m => m.id !== p.messageID));
    // Every message up to upTo deleted at once by a manager (#330)
    const onPurged = (p: { channelId: string; upTo: number }) => {
      if (p?.channelId === channelId) setMessages(prev => prev.filter(m => m.id > p.upTo));
    };
    const onEdit = (p: { messageID: number; content: string }) =>
      setMessages(prev => prev.map(m => (m.id === p.messageID ? { ...m, content: p.content, edited: true } : m)));
    const onTyping = (p: { id: string; user?: { id: string; name?: string } }) => {
      if (p?.id !== channelId || p.user?.id === me?.id) return;
      setTyping(p.user?.id?.startsWith('guest') || !p.user?.name ? 'La personne' : p.user.name);
      if (typingTimer.current) clearTimeout(typingTimer.current);
      typingTimer.current = setTimeout(() => setTyping(null), TYPING_SHOWN_MS);
    };
    const onReactionAdd = (p: { messageID: number; reaction: Reaction }) =>
      setMessages(prev => prev.map(m => (m.id === p.messageID && !m.reactions?.some(r => r.id === p.reaction.id)
        ? { ...m, reactions: [...(m.reactions ?? []), p.reaction] }
        : m)));
    const onReactionRemove = (p: { messageID: number; reactionID: string }) =>
      setMessages(prev => prev.map(m => (m.id === p.messageID ? { ...m, reactions: m.reactions?.filter(r => r.id !== p.reactionID) } : m)));
    socket.on('connect', listen);
    socket.on('message', onMessage);
    socket.on('messageDelete', onDelete);
    socket.on('channelPurged', onPurged);
    socket.on('messageEdit', onEdit);
    socket.on('typingIndicator', onTyping);
    socket.on('reactionAdd', onReactionAdd);
    socket.on('reactionRemove', onReactionRemove);
    return () => {
      if (!stayInRoom.current) socket.emit('leave', { id: channelId });
      socket.off('connect', listen);
      socket.off('message', onMessage);
      socket.off('messageDelete', onDelete);
      socket.off('channelPurged', onPurged);
      socket.off('messageEdit', onEdit);
      socket.off('typingIndicator', onTyping);
      socket.off('reactionAdd', onReactionAdd);
      socket.off('reactionRemove', onReactionRemove);
      if (typingTimer.current) clearTimeout(typingTimer.current);
    };
  }, [socket, channelId, me?.id]);

  // ---- Sending ----
  const onChangeDraft = (text: string) => {
    setDraft(text);
    const now = Date.now();
    if (socket && text && now - lastTypingSent.current > TYPING_SENT_EVERY_MS) {
      lastTypingSent.current = now;
      socket.emit('typing', { id: channelId });
    }
  };

  const send = async () => {
    const content = draft.trim();
    if (!content || sending) return;
    setSending(true);
    try {
      const res = await api<{ message: Message }>('/v1/messages', {
        body: { channelId, content, ...(replyTo ? { replyID: replyTo.id } : {}) },
      });
      setDraft('');
      setReplyTo(null);
      setMessages(prev => (prev.some(p => p.id === res.message.id) ? prev : [...prev, res.message]));
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch (e) {
      const closed = e instanceof ApiError && e.code === 'ticket_closed';
      Alert.alert('Message non envoyé', closed ? "L'écoute est terminée." : 'Vérifiez votre connexion et réessayez.');
    } finally {
      setSending(false);
    }
  };

  // ⌘↩ with a hardware keyboard, while there is something to send
  useKeyCommand('send', () => void send(), writable && !!draft.trim());

  // ---- Quick replies: put in the composer, to adjust before sending ----
  const pickQuickReply = async () => {
    let replies: string[] = [];
    try {
      replies = (await api<{ replies: string[] }>('/v1/settings/quick-replies')).replies ?? [];
    } catch {
      Alert.alert('Réponses rapides indisponibles', 'Vérifiez votre connexion et réessayez.');
      return;
    }
    if (!replies.length) {
      Alert.alert('Aucune réponse rapide', 'Elles se définissent dans les paramètres du site.');
      return;
    }
    const insert = (text: string) => {
      setDraft(prev => (prev.trim() ? `${prev.trimEnd()} ${text}` : text));
      input.current?.focus();
    };
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        { title: 'Réponses rapides', message: 'Le texte va dans le message : ajustez-le avant d’envoyer.', options: [...replies, 'Annuler'], cancelButtonIndex: replies.length },
        i => {
          if (i < replies.length) insert(replies[i]);
        },
      );
    } else {
      Alert.alert('Réponses rapides', undefined, [
        ...replies.slice(0, 3).map(r => ({ text: r.length > 40 ? `${r.slice(0, 40)}…` : r, onPress: () => insert(r) })),
        { text: 'Annuler', style: 'cancel' as const },
      ]);
    }
  };

  // ---- Answering and reacting (only where one may write) ----
  const reply = useCallback((m: Message) => {
    setActionsFor(null);
    setReplyTo(m);
    input.current?.focus();
  }, []);

  const openActions = useCallback((m: Message) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setActionsFor(m);
  }, []);

  /** Gives a reaction, or takes it back if it is already mine. */
  const toggleReaction = useCallback(async (m: Message, emoji: string) => {
    setActionsFor(null);
    void Haptics.selectionAsync();
    const own = m.reactions?.find(r => r.emoji === emoji && r.userID === me?.id);
    try {
      if (own) {
        await api('/v1/reaction', { body: { id: own.id, messageID: m.id, emoji, option: 'remove' } });
        setMessages(prev => prev.map(x => (x.id === m.id ? { ...x, reactions: x.reactions?.filter(r => r.id !== own.id) } : x)));
      } else {
        const res = await api<{ reaction: Reaction }>('/v1/reaction', { body: { messageID: m.id, emoji, option: 'add' } });
        setMessages(prev => prev.map(x => (x.id === m.id && !x.reactions?.some(r => r.id === res.reaction.id)
          ? { ...x, reactions: [...(x.reactions ?? []), res.reaction] }
          : x)));
      }
    } catch {
      Alert.alert('Réaction non envoyée', 'Vérifiez votre connexion et réessayez.');
    }
  }, [me?.id]);

  /** Deleting a message: its author, or a holder of messages.delete (the API checks again). */
  const deleteMessage = useCallback((m: Message) => {
    setActionsFor(null);
    Alert.alert('Supprimer ce message ?', 'Il sera supprimé pour tout le monde. Cette action est irréversible.', [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Supprimer',
        style: 'destructive',
        onPress: () => {
          api(`/v1/message/${m.id}`, { method: 'DELETE' })
            .then(() => setMessages(prev => prev.filter(x => x.id !== m.id)))
            .catch(() => Alert.alert('Message non supprimé', 'Vérifiez votre connexion et réessayez.'));
        },
      },
    ]);
  }, []);

  // Newest first for the inverted list (the latest message sits just above the composer)
  const data = useMemo(() => [...messages].reverse(), [messages]);
  const byId = useMemo(() => new Map(messages.map(m => [m.id, m])), [messages]);
  const bottom = keyboardShown ? 8 : Math.max(insets.bottom, 8) + (aboveTabBar ? 14 : 0);

  return (
    // The parent already starts below the navigation bar: no extra offset
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      onLayout={e => setWidth(e.nativeEvent.layout.width)}>
      {banner}
      {loading ? (
        <View style={styles.center}><ActivityIndicator /></View>
      ) : loadError ? (
        <View style={styles.center}><Text style={styles.muted}>{loadError}</Text></View>
      ) : (
        <FlatList
          style={styles.flex}
          data={data}
          inverted
          keyExtractor={m => String(m.id)}
          contentContainerStyle={[styles.list, readable]}
          onEndReached={() => void loadOlder()}
          onEndReachedThreshold={0.3}
          keyboardDismissMode="interactive"
          ListEmptyComponent={<Text style={[styles.muted, styles.empty]}>{emptyText}</Text>}
          ListFooterComponent={loadingMore ? <ActivityIndicator style={styles.more} /> : undefined}
          ListHeaderComponent={typing ? <Text style={styles.typing}>{typing} écrit…</Text> : undefined}
          renderItem={({ item, index }) => {
            const older = data[index + 1];
            const newDay = !older || !sameDay(older.timestamp, item.timestamp);
            const showAuthor = newDay || older?.author?.id !== item.author?.id;
            const interactive = writable && !item.internal && !item.system;
            return (
              <View>
                {newDay && <Text style={styles.day}>{formatDay(item.timestamp)}</Text>}
                <SwipeToReply enabled={interactive} mine={item.author?.id === me?.id} onReply={() => reply(item)}>
                  <MessageBubble
                    message={item}
                    mine={item.author?.id === me?.id}
                    showAuthor={showAuthor}
                    myId={me?.id}
                    replyTo={item.replyID ? byId.get(item.replyID) ?? null : null}
                    names={names}
                    authorColor={roleColorOf(item.author?.role, roles)}
                    onLongPress={interactive ? openActions : undefined}
                    onToggleReaction={interactive ? (m, e) => void toggleReaction(m, e) : undefined}
                  />
                </SwipeToReply>
              </View>
            );
          }}
        />
      )}

      <MessageActions
        message={actionsFor ? { ...actionsFor, content: mentionsToText(actionsFor.content, names) } : null}
        author={actionsFor ? authorLabel(actionsFor, me?.id) : ''}
        mine={actionsFor?.reactions?.filter(r => r.userID === me?.id).map(r => r.emoji) ?? []}
        onReact={emoji => actionsFor && void toggleReaction(actionsFor, emoji)}
        onReply={() => actionsFor && reply(actionsFor)}
        onDelete={actionsFor && (actionsFor.author?.id === me?.id || can('messages.delete'))
          ? () => deleteMessage(actionsFor)
          : undefined}
        onMore={() => {
          const m = actionsFor;
          setActionsFor(null);
          // iOS presents one sheet at a time: the picker opens once the menu has gone
          setTimeout(() => setPickerFor(m), 350);
        }}
        onClose={() => setActionsFor(null)}
      />
      <EmojiPicker
        visible={!!pickerFor}
        onPick={emoji => {
          const m = pickerFor;
          setPickerFor(null);
          if (m) void toggleReaction(m, emoji);
        }}
        onClose={() => setPickerFor(null)}
      />

      {writable && replyTo && (
        <View style={[styles.replying, { paddingHorizontal: centeringInset(width, 16) }]}>
          <SymbolView name={{ ios: 'arrowshape.turn.up.left.fill', android: 'reply' }} size={14} tintColor={SOLAR_GREEN} />
          <View style={styles.replyingText}>
            <Text style={styles.replyingAuthor} numberOfLines={1}>Réponse à {authorLabel(replyTo, me?.id)}</Text>
            <Text style={styles.replyingContent} numberOfLines={1}>{mentionsToText(replyTo.content, names)}</Text>
          </View>
          <Pressable onPress={() => setReplyTo(null)} accessibilityRole="button" accessibilityLabel="Annuler la réponse" hitSlop={10}>
            <SymbolView name={{ ios: 'xmark.circle.fill', android: 'close' }} size={20} tintColor={colors.tertiaryLabel} />
          </Pressable>
        </View>
      )}

      {writable ? (
        <View style={[styles.composer, replyTo && styles.composerReplying, { paddingBottom: bottom, paddingHorizontal: centeringInset(width, 12) }]}>
          {quickReplies && (
            <Pressable
              onPress={() => void pickQuickReply()}
              accessibilityRole="button"
              accessibilityLabel="Réponses rapides"
              hitSlop={6}
              style={styles.quick}>
              <SymbolView name={{ ios: 'bolt.fill', android: 'bolt' }} size={20} tintColor={colors.secondaryLabel} />
            </Pressable>
          )}
          <TextInput
            ref={input}
            style={styles.input}
            value={draft}
            onChangeText={onChangeDraft}
            placeholder="Message"
            placeholderTextColor={colors.tertiaryLabel}
            multiline
            maxLength={2000}
            accessibilityLabel="Votre message"
          />
          <Pressable
            onPress={() => void send()}
            disabled={!draft.trim() || sending}
            accessibilityRole="button"
            accessibilityLabel="Envoyer"
            hitSlop={6}
            style={{ opacity: !draft.trim() || sending ? 0.4 : 1 }}>
            <SymbolView name={{ ios: 'arrow.up.circle.fill', android: 'send' }} size={32} tintColor={SOLAR_GREEN} />
          </Pressable>
        </View>
      ) : footer ? (
        <View style={[styles.readOnly, { paddingBottom: Math.max(insets.bottom, 12), paddingHorizontal: centeringInset(width, 24) }]}>
          {typeof footer === 'string' ? <Text style={styles.muted}>{footer}</Text> : footer}
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  list: {
    paddingVertical: 12,
  },
  empty: {
    textAlign: 'center',
    marginTop: 32,
    // The list is inverted: put the text back upright
    transform: [{ scaleY: -1 }],
  },
  more: {
    marginVertical: 12,
  },
  day: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.secondaryLabel,
    textAlign: 'center',
    marginTop: 16,
    marginBottom: 4,
  },
  typing: {
    fontSize: 13,
    fontStyle: 'italic',
    color: colors.secondaryLabel,
    marginHorizontal: 24,
    marginTop: 4,
  },
  muted: {
    fontSize: 15,
    lineHeight: 21,
    color: colors.secondaryLabel,
    textAlign: 'center',
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.separator,
    backgroundColor: colors.background,
  },
  quick: {
    height: 36,
    justifyContent: 'center',
  },
  replying: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.separator,
    backgroundColor: colors.background,
  },
  replyingText: {
    flex: 1,
  },
  replyingAuthor: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.label,
  },
  replyingContent: {
    fontSize: 13,
    color: colors.secondaryLabel,
  },
  composerReplying: {
    borderTopWidth: 0,
  },
  input: {
    flex: 1,
    minHeight: 36,
    maxHeight: 140,
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 8,
    fontSize: 17,
    color: colors.label,
    backgroundColor: colors.card,
    borderRadius: 18,
    borderCurve: 'continuous',
  },
  readOnly: {
    paddingHorizontal: 24,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.separator,
  },
});
