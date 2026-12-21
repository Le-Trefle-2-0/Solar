import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { colors } from '@/constants/colors';
import { renderPdf } from '../../modules/document-scanner/src';

/**
 * The pages of a document, drawn inside the app (modules/document-scanner): a PDF's pages, or an
 * image as it is. Identity documents are never handed to another app to be shown.
 */
export function DocumentPages({ uri, kind, maxPages = 10 }: { uri: string; kind: 'pdf' | 'image'; maxPages?: number }) {
  const { width: screen } = useWindowDimensions();
  const width = Math.min(screen - 32, 720);
  // The pages drawn, with what they were drawn for: another document shows the spinner again
  const key = `${uri}|${kind}|${width}|${maxPages}`;
  const [result, setResult] = useState<{ key: string; pages?: { uri: string; ratio: number }[]; error?: string } | null>(null);
  const current = result?.key === key ? result : null;
  const pages = current?.pages ?? null;
  const error = current?.error ?? null;

  useEffect(() => {
    let active = true;
    const load = async () => {
      const uris = kind === 'pdf' ? await renderPdf(uri, width, maxPages) : [uri];
      // Each page's own proportions, so none is cropped
      const sized = await Promise.all(uris.map(async page => {
        const image = await Image.loadAsync(page).catch(() => null);
        return { uri: page, ratio: image ? image.width / image.height : 1 / Math.SQRT2 };
      }));
      if (active) setResult({ key, pages: sized });
    };
    load().catch(e => {
      if (active) setResult({ key, error: e instanceof Error ? e.message : 'Le document n’a pas pu être affiché.' });
    });
    return () => {
      active = false;
    };
  }, [key, uri, kind, width, maxPages]);

  if (error) return <Text style={styles.error}>{error}</Text>;
  if (!pages) return <ActivityIndicator style={styles.loading} />;
  return (
    <View style={styles.pages}>
      {pages.map((page, i) => (
        <Image
          key={page.uri}
          source={{ uri: page.uri }}
          style={[styles.page, { width, aspectRatio: page.ratio }]}
          contentFit="contain"
          cachePolicy="none"
          accessibilityLabel={`Page ${i + 1} sur ${pages.length}`}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  pages: { alignItems: 'center', gap: 12, paddingVertical: 12 },
  page: { backgroundColor: '#fff', borderRadius: 6, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.separator },
  loading: { marginVertical: 32 },
  error: { color: colors.danger, textAlign: 'center', margin: 16 },
});
