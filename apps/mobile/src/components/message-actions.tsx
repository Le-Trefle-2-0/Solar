import { SymbolView } from 'expo-symbols';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, SOLAR_GREEN } from '@/constants/colors';
import type { Message } from '@/lib/types';

/** The reactions offered at a long press, like Messages' tapbacks. */
export const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

/**
 * What a long press on a message offers: a reaction (tapping one already given takes it back),
 * answering it, or deleting it (`onDelete`, when allowed). The message is shown again so it is
 * clear which one is concerned.
 */
export function MessageActions({ message, author, mine, onReact, onMore, onReply, onDelete, onClose }: {
  message: Message | null;
  author: string;
  /** Emojis I already gave this message */
  mine: string[];
  onReact: (emoji: string) => void;
  /** Every emoji: the full picker */
  onMore: () => void;
  onReply: () => void;
  /** Its author, or a holder of messages.delete: asks for confirmation first */
  onDelete?: () => void;
  onClose: () => void;
}) {
  return (
    <Modal visible={!!message} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Fermer" accessibilityRole="button">
        {message && (
          // Taps inside do not close
          <Pressable style={styles.panel} onPress={() => undefined} accessible={false}>
            <View style={styles.reactions} accessibilityRole="toolbar">
              {QUICK_REACTIONS.map(emoji => {
                const given = mine.includes(emoji);
                return (
                  <Pressable
                    key={emoji}
                    onPress={() => onReact(emoji)}
                    accessibilityRole="button"
                    accessibilityLabel={given ? `Retirer la réaction ${emoji}` : `Réagir ${emoji}`}
                    style={({ pressed }) => [styles.reaction, given && styles.reactionGiven, pressed && { transform: [{ scale: 1.2 }] }]}>
                    <Text style={styles.emoji}>{emoji}</Text>
                  </Pressable>
                );
              })}
              <Pressable
                onPress={onMore}
                accessibilityRole="button"
                accessibilityLabel="Autres emojis"
                style={({ pressed }) => [styles.reaction, styles.more, pressed && { opacity: 0.6 }]}>
                <SymbolView name={{ ios: 'plus', android: 'add' }} size={20} tintColor={colors.label} />
              </Pressable>
            </View>

            <View style={styles.preview}>
              <Text style={styles.previewAuthor} numberOfLines={1}>{author}</Text>
              <Text style={styles.previewText} numberOfLines={4}>{message.content}</Text>
            </View>

            <Pressable
              onPress={onReply}
              accessibilityRole="button"
              style={({ pressed }) => [styles.action, pressed && { backgroundColor: colors.separator }]}>
              <Text style={styles.actionText}>Répondre</Text>
              <SymbolView name={{ ios: 'arrowshape.turn.up.left', android: 'reply' }} size={18} tintColor={colors.label} />
            </Pressable>
            {onDelete && (
              <Pressable
                onPress={onDelete}
                accessibilityRole="button"
                style={({ pressed }) => [styles.action, pressed && { backgroundColor: colors.separator }]}>
                <Text style={[styles.actionText, styles.destructive]}>Supprimer</Text>
                <SymbolView name={{ ios: 'trash', android: 'delete' }} size={18} tintColor={colors.danger} />
              </Pressable>
            )}
          </Pressable>
        )}
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    padding: 24,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
  },
  panel: {
    gap: 10,
  },
  reactions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignSelf: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.card,
  },
  reaction: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reactionGiven: {
    backgroundColor: 'rgba(140, 192, 136, 0.35)',
    borderWidth: 1,
    borderColor: SOLAR_GREEN,
  },
  emoji: {
    fontSize: 26,
  },
  more: {
    backgroundColor: colors.background,
  },
  preview: {
    padding: 14,
    borderRadius: 18,
    borderCurve: 'continuous',
    backgroundColor: colors.card,
    gap: 4,
  },
  previewAuthor: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.secondaryLabel,
  },
  previewText: {
    fontSize: 17,
    lineHeight: 22,
    color: colors.label,
  },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 14,
    borderCurve: 'continuous',
    backgroundColor: colors.card,
  },
  actionText: {
    fontSize: 17,
    color: colors.label,
  },
  destructive: {
    color: colors.danger,
  },
});
