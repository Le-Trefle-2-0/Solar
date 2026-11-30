import { useMemo, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';

import { colors, SOLAR_GREEN } from '@/constants/colors';

interface EmojiEntry {
  unicode: string;
  label: string;
  tags?: string[];
  group?: number;
  order?: number;
}

/** The groups shown, in order, with the tab that jumps to each (the "components" group is left out). */
const GROUPS: { group: number; title: string; tab: string }[] = [
  { group: 0, title: 'Smileys et émotions', tab: '😀' },
  { group: 1, title: 'Personnes et corps', tab: '👋' },
  { group: 3, title: 'Animaux et nature', tab: '🐻' },
  { group: 4, title: 'Nourriture et boissons', tab: '🍎' },
  { group: 5, title: 'Voyages et lieux', tab: '🚗' },
  { group: 6, title: 'Activités', tab: '⚽' },
  { group: 7, title: 'Objets', tab: '💡' },
  { group: 8, title: 'Symboles', tab: '❤️' },
  { group: 9, title: 'Drapeaux', tab: '🏳️' },
];

/** Case and accents do not matter in a search: "coeur" finds "cœur", "etoile" finds "étoile". */
const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/œ/g, 'oe');

/** Read once, the first time the picker opens: the list is large, the app starts without it. */
let cache: (EmojiEntry & { search: string })[] | null = null;
function emojis() {
  if (!cache) {
    const all: EmojiEntry[] = require('emojibase-data/fr/compact.json');
    cache = all
      .filter(e => e.group !== undefined && e.group !== 2)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      .map(e => ({ ...e, search: fold([e.label, ...(e.tags ?? [])].join(' ')) }));
  }
  return cache;
}

const COLUMNS = 8;

/**
 * Every emoji, by group, with a search in French (names and keywords), like the system's emoji
 * keyboard. Opened from a message's long-press menu, for a reaction beyond the quick ones.
 */
export function EmojiPicker({ visible, onPick, onClose }: { visible: boolean; onPick: (emoji: string) => void; onClose: () => void }) {
  const { width } = useWindowDimensions();
  const [query, setQuery] = useState('');
  const list = useRef<SectionList<string[]>>(null);
  const cell = Math.floor((width - 16) / COLUMNS);

  const sections = useMemo(() => {
    if (!visible) return [];
    const q = fold(query.trim());
    const all = emojis();
    const rows = (items: string[]) => Array.from({ length: Math.ceil(items.length / COLUMNS) }, (_, i) => items.slice(i * COLUMNS, i * COLUMNS + COLUMNS));
    if (q) {
      const found = all.filter(e => e.search.includes(q)).map(e => e.unicode);
      return [{ title: found.length ? 'Résultats' : 'Aucun résultat', data: rows(found) }];
    }
    return GROUPS.map(g => ({ title: g.title, data: rows(all.filter(e => e.group === g.group).map(e => e.unicode)) }));
  }, [visible, query]);

  const close = () => {
    setQuery('');
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <View style={styles.sheet}>
        <View style={styles.header}>
          <Text style={styles.title} accessibilityRole="header">Choisir une réaction</Text>
          <Pressable onPress={close} accessibilityRole="button" hitSlop={10}>
            <Text style={styles.done}>Fermer</Text>
          </Pressable>
        </View>
        <TextInput
          style={styles.search}
          value={query}
          onChangeText={setQuery}
          placeholder="Rechercher (cœur, merci, soleil…)"
          placeholderTextColor={colors.tertiaryLabel}
          clearButtonMode="while-editing"
          autoCorrect={false}
          accessibilityLabel="Rechercher un emoji"
        />
        {!query && (
          <View style={styles.tabs} accessibilityRole="tablist">
            {GROUPS.map((g, i) => (
              <Pressable
                key={g.group}
                onPress={() => list.current?.scrollToLocation({ sectionIndex: i, itemIndex: 0, viewOffset: 32, animated: true })}
                accessibilityRole="button"
                accessibilityLabel={g.title}
                hitSlop={4}
                style={styles.tab}>
                <Text style={styles.tabEmoji}>{g.tab}</Text>
              </Pressable>
            ))}
          </View>
        )}
        <SectionList
          ref={list}
          sections={sections}
          keyExtractor={(row, i) => `${row[0]}-${i}`}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          stickySectionHeadersEnabled
          initialNumToRender={12}
          windowSize={7}
          onScrollToIndexFailed={() => undefined}
          renderSectionHeader={({ section }) => <Text style={styles.section}>{section.title}</Text>}
          renderItem={({ item }) => (
            <View style={styles.row}>
              {item.map(emoji => (
                <Pressable
                  key={emoji}
                  onPress={() => {
                    setQuery('');
                    onPick(emoji);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={emoji}
                  style={({ pressed }) => [{ width: cell, height: cell }, styles.cell, pressed && styles.cellPressed]}>
                  <Text style={styles.emoji}>{emoji}</Text>
                </Pressable>
              ))}
            </View>
          )}
          contentContainerStyle={styles.content}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 8,
  },
  title: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.label,
  },
  done: {
    fontSize: 17,
    color: SOLAR_GREEN,
    fontWeight: '600',
  },
  search: {
    marginHorizontal: 16,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 17,
    color: colors.label,
    backgroundColor: colors.card,
    borderRadius: 10,
    borderCurve: 'continuous',
  },
  tabs: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingBottom: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.separator,
  },
  tab: {
    padding: 4,
  },
  tabEmoji: {
    fontSize: 20,
  },
  content: {
    paddingHorizontal: 8,
    paddingBottom: 40,
  },
  section: {
    paddingHorizontal: 8,
    paddingTop: 12,
    paddingBottom: 6,
    fontSize: 13,
    fontWeight: '600',
    color: colors.secondaryLabel,
    backgroundColor: colors.background,
  },
  row: {
    flexDirection: 'row',
  },
  cell: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },
  cellPressed: {
    backgroundColor: colors.card,
  },
  emoji: {
    fontSize: 28,
  },
});
