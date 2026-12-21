import { memo } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';

import { colors, SOLAR_GREEN } from '@/constants/colors';
import { formatTime } from '@/lib/format';
import { authorLabel, isVisitor, type Message, type MessageAttachment } from '@/lib/types';
import { mentionSegments, mentionsToText } from '@/lib/mentions';
import { API_URL } from '@/lib/config';

/** A GIF sent from the picker of the site (KLIPY), from Tenor or Discord: shown, not as a link */
const GIF_URL = /^https:\/\/(?:static[0-9]?\.klipy\.com\/[A-Za-z0-9_/.-]+\.(?:gif|webp)|media\.tenor\.com\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\.gif)$/;
const IMAGE_SIDE = 220;

/** The images of a message (and a GIF sent as its only content), a tap opens the whole image */
function Images({ attachments, gif }: { attachments: MessageAttachment[]; gif: string | null }) {
  const items = [
    ...(gif ? [{ key: gif, uri: gif, name: 'GIF', ratio: 1 }] : []),
    ...attachments.map(a => ({
      key: a.id,
      uri: /^https?:/.test(a.url) ? a.url : `${API_URL}${a.url}`,
      name: a.name,
      ratio: a.width && a.height ? a.width / a.height : 1,
    })),
  ];
  if (!items.length) return null;
  return (
    <View style={styles.images}>
      {items.map(i => (
        <Pressable key={i.key} onPress={() => void Linking.openURL(i.uri)} accessibilityRole="imagebutton" accessibilityLabel={`Image ${i.name}, ouvrir`}>
          <Image
            source={{ uri: i.uri }}
            style={[styles.image, items.length === 1
              ? { width: Math.min(IMAGE_SIDE, IMAGE_SIDE * i.ratio), aspectRatio: i.ratio }
              : { width: IMAGE_SIDE / 2 - 2, aspectRatio: 1 }]}
            contentFit="cover"
            transition={150}
            autoplay
          />
        </Pressable>
      ))}
    </View>
  );
}

const NO_NAMES: ReadonlyMap<string, string> = new Map();

/** The reactions under a message: one chip per emoji, with how many gave it. */
function Reactions({ message, myId, mine, onToggle }: {
  message: Message;
  myId?: string;
  mine: boolean;
  onToggle?: (message: Message, emoji: string) => void;
}) {
  const counts = new Map<string, { n: number; me: boolean }>();
  for (const r of message.reactions ?? []) {
    const c = counts.get(r.emoji) ?? { n: 0, me: false };
    counts.set(r.emoji, { n: c.n + 1, me: c.me || r.userID === myId });
  }
  if (!counts.size) return null;
  return (
    <View style={[styles.reactions, mine ? styles.reactionsMine : styles.reactionsOther]}>
      {[...counts].map(([emoji, { n, me }]) => (
        <Pressable
          key={emoji}
          onPress={onToggle ? () => onToggle(message, emoji) : undefined}
          disabled={!onToggle}
          accessibilityRole="button"
          accessibilityLabel={`${emoji}, ${n}${me ? ', dont vous' : ''}`}
          style={[styles.chip, me && styles.chipMine]}>
          <Text style={styles.chipText}>{emoji}{n > 1 ? ` ${n}` : ''}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/**
 * One message: mine on the right in Solar's green, the person's and the team's on the left. The
 * message it answers is quoted above its text; a long press offers reactions and answering it.
 */
export const MessageBubble = memo(function MessageBubble({ message, mine, showAuthor, myId, replyTo, onLongPress, onToggleReaction, names = NO_NAMES, authorColor }: {
  message: Message;
  mine: boolean;
  /** The first of a run of messages from the same author. */
  showAuthor: boolean;
  myId?: string;
  /** The message this one answers, when it is loaded */
  replyTo?: Message | null;
  onLongPress?: (message: Message) => void;
  onToggleReaction?: (message: Message, emoji: string) => void;
  /** Members' names, for the mentions ("<@id>" shown as "@Name") */
  names?: ReadonlyMap<string, string>;
  /** The author's highest coloured role's colour, for their name */
  authorColor?: string | null;
}) {
  const visitor = isVisitor(message.author);
  const spoken = mentionsToText(message.content, names);
  const segments = mentionSegments(message.content, names);
  const mentionsMe = !!myId && segments.some(s => s.mentionId === myId);

  // A notice from Solar (a trainee observing…): a line of the chat, nobody's message
  if (message.system) {
    return (
      <Text style={styles.system} accessibilityRole="text">
        {spoken} · {formatTime(message.timestamp)}
      </Text>
    );
  }

  if (message.internal) {
    return (
      <View style={styles.note} accessibilityLabel={`Note d'équipe : ${spoken}`}>
        <Text style={styles.noteLabel}>Note d’équipe</Text>
        <Text style={styles.noteText}>{spoken}</Text>
      </View>
    );
  }

  const author = visitor ? 'Personne écoutée' : message.author?.name ?? 'Bénévole';
  const quoted = message.replyID ? replyTo : null;
  const gif = GIF_URL.test(message.content.trim()) ? message.content.trim() : null;
  return (
    <View style={[styles.row, mine ? styles.rowMine : styles.rowOther]}>
      {showAuthor && !mine && (
        <Text style={[styles.author, !visitor && authorColor ? { color: authorColor, fontWeight: '600' } : null]}>{author}</Text>
      )}
      <Pressable
        onLongPress={onLongPress ? () => onLongPress(message) : undefined}
        delayLongPress={300}
        style={({ pressed }) => [styles.bubble, mine ? styles.mine : visitor ? styles.visitor : styles.team, mentionsMe && !mine && styles.mentionedMe, pressed && onLongPress && { opacity: 0.85 }]}
        accessibilityLabel={`${mine ? 'Vous' : author}${mentionsMe && !mine ? ', vous mentionne' : ''}, ${formatTime(message.timestamp)}${quoted ? `, en réponse à ${authorLabel(quoted, myId)}` : ''} : ${spoken}`}
        accessibilityHint={onLongPress ? 'Appui long pour réagir ou répondre' : undefined}>
        {message.replyID ? (
          <View style={[styles.quote, mine && styles.quoteMine]}>
            <Text style={[styles.quoteAuthor, mine && styles.textMine]} numberOfLines={1}>
              {quoted ? authorLabel(quoted, myId) : 'Message précédent'}
            </Text>
            <Text style={[styles.quoteText, mine && styles.textMine]} numberOfLines={2}>
              {quoted ? mentionsToText(quoted.content, names) : 'Message plus ancien, non chargé'}
            </Text>
          </View>
        ) : null}
        {gif ? null : message.content ? (
          <Text style={[styles.text, mine && styles.textMine]}>
            {segments.map((s, i) => (s.mentionId
              ? <Text key={i} style={[styles.mention, mine ? styles.mentionInMine : s.mentionId === myId && styles.mentionOfMe]}>{s.text}</Text>
              : s.text))}
          </Text>
        ) : null}
        <Images attachments={message.attachments ?? []} gif={gif} />
        <Text style={[styles.time, mine && styles.timeMine]}>
          {formatTime(message.timestamp)}{message.edited ? ' · modifié' : ''}
        </Text>
      </Pressable>
      <Reactions message={message} myId={myId} mine={mine} onToggle={onToggleReaction} />
      {message.undelivered && <Text style={styles.undelivered}>Non remis</Text>}
    </View>
  );
});

const styles = StyleSheet.create({
  images: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    marginTop: 4,
    maxWidth: IMAGE_SIDE,
  },
  image: {
    borderRadius: 10,
    backgroundColor: 'rgba(127,127,127,0.15)',
  },
  row: {
    paddingHorizontal: 12,
    marginVertical: 2,
    maxWidth: '100%',
  },
  rowMine: {
    alignItems: 'flex-end',
  },
  rowOther: {
    alignItems: 'flex-start',
  },
  author: {
    fontSize: 12,
    color: colors.secondaryLabel,
    marginTop: 8,
    marginBottom: 2,
    marginLeft: 12,
  },
  bubble: {
    maxWidth: '82%',
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 6,
    borderRadius: 18,
    borderCurve: 'continuous',
  },
  mine: {
    backgroundColor: SOLAR_GREEN,
  },
  visitor: {
    backgroundColor: colors.card,
  },
  team: {
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.separator,
  },
  text: {
    fontSize: 17,
    lineHeight: 22,
    color: colors.label,
  },
  /** A mention: bold on a soft green, in the text's own colour (readable in light and dark mode) */
  mention: {
    fontWeight: '600',
    backgroundColor: 'rgba(140, 192, 136, 0.28)',
  },
  /** On my own green bubbles: underlined instead */
  mentionInMine: {
    backgroundColor: 'transparent',
    textDecorationLine: 'underline',
  },
  /** Me, mentioned: a stronger green behind my name */
  mentionOfMe: {
    backgroundColor: 'rgba(140, 192, 136, 0.5)',
  },
  /** A message that mentions me stands out, softly */
  mentionedMe: {
    borderWidth: 1.5,
    borderColor: SOLAR_GREEN,
  },
  textMine: {
    color: colors.onAccent,
  },
  time: {
    fontSize: 11,
    marginTop: 2,
    alignSelf: 'flex-end',
    color: colors.secondaryLabel,
  },
  timeMine: {
    color: colors.onAccent,
    opacity: 0.7,
  },
  quote: {
    marginBottom: 6,
    paddingLeft: 8,
    paddingVertical: 2,
    borderLeftWidth: 3,
    borderLeftColor: SOLAR_GREEN,
  },
  quoteMine: {
    borderLeftColor: colors.onAccent,
    opacity: 0.85,
  },
  quoteAuthor: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.secondaryLabel,
  },
  quoteText: {
    fontSize: 14,
    color: colors.secondaryLabel,
  },
  reactions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    marginTop: -4,
    maxWidth: '82%',
  },
  reactionsMine: {
    justifyContent: 'flex-end',
    marginRight: 6,
  },
  reactionsOther: {
    marginLeft: 6,
  },
  chip: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.separator,
  },
  chipMine: {
    backgroundColor: 'rgba(140, 192, 136, 0.3)',
    borderColor: SOLAR_GREEN,
  },
  chipText: {
    fontSize: 14,
    color: colors.label,
  },
  undelivered: {
    fontSize: 12,
    color: colors.danger,
    marginTop: 2,
  },
  note: {
    marginHorizontal: 24,
    marginVertical: 8,
    padding: 10,
    borderRadius: 12,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.separator,
    gap: 2,
  },
  noteLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.secondaryLabel,
    textTransform: 'uppercase',
  },
  noteText: {
    fontSize: 15,
    color: colors.label,
  },
  system: {
    marginHorizontal: 32,
    marginVertical: 8,
    fontSize: 13,
    textAlign: 'center',
    color: colors.secondaryLabel,
  },
});
