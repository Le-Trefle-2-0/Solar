import type { File } from 'expo-file-system';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text } from 'react-native';

import { DocumentPages } from '@/components/document-pages';
import { colors } from '@/constants/colors';
import { useProtectedScreen } from '@/lib/protect-screen';
import { ApiError } from '@/lib/api';
import { downloadDocument, fileInfo } from '@/lib/web';
import { clearTemporaryFiles } from '../../modules/document-scanner/src';

/**
 * A document shown inside the app, never handed to another one: a PDF prepared on this phone
 * (`uri`), or one stored in Solar (`fileId`: a document to sign, a volunteer's file under review),
 * downloaded for the time it is on screen and deleted after.
 */
export function DocumentViewer() {
  useProtectedScreen('document-viewer');
  const { uri, fileId, title } = useLocalSearchParams<{ uri?: string; fileId?: string; title?: string }>();
  const [doc, setDoc] = useState<{ uri: string; kind: 'pdf' | 'image' } | null>(uri ? { uri, kind: 'pdf' } : null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!fileId) return;
    let active = true;
    let downloaded: File | null = null;
    void (async () => {
      try {
        const info = await fileInfo(fileId);
        const kind = info.mime === 'application/pdf' ? 'pdf' : 'image';
        downloaded = await downloadDocument(fileId, kind === 'pdf' ? 'pdf' : info.mime.split('/')[1] ?? 'jpg');
        if (active) setDoc({ uri: downloaded.uri, kind });
        else downloaded.delete();
      } catch (e) {
        if (!active) return;
        // Gone from storage: trying again will not bring it back
        if (e instanceof ApiError && e.status === 404) setError('Ce document est introuvable dans Solar. Refusez-le pour qu’il soit envoyé à nouveau.');
        else setError(e instanceof Error ? e.message : 'Le document n’a pas pu être ouvert.');
      }
    })();
    return () => {
      active = false;
      try {
        downloaded?.delete();
      } catch {
        // Already gone
      }
      clearTemporaryFiles();
    };
  }, [fileId]);

  return (
    <ScrollView style={styles.screen} contentInsetAdjustmentBehavior="automatic" maximumZoomScale={3} minimumZoomScale={1}>
      <Stack.Screen options={{ title: title || 'Document' }} />
      {error ? <Text style={styles.error}>{error}</Text> : doc ? <DocumentPages uri={doc.uri} kind={doc.kind} /> : <ActivityIndicator style={styles.loading} />}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  loading: { marginTop: 48 },
  error: { color: colors.danger, textAlign: 'center', margin: 24 },
});
