import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState, type ComponentType } from 'react';
import { ActivityIndicator, Linking, StyleSheet, View } from 'react-native';
import { WebView, type WebViewProps } from 'react-native-webview';

import { PrimaryButton } from '@/components/button';
import { EmptyState } from '@/components/grouped';
import { colors } from '@/constants/colors';
import { SERVER_URL } from '@/lib/config';
import { signedInPageUrl } from '@/lib/web';

// react-native-webview 14 types its class with props `WebViewProps & undefined` (never) by default
const SolarWebView = WebView as unknown as ComponentType<WebViewProps>;

/** Only Solar's own pages stay in the view; any other link opens in the browser */
const inSolar = (url: string) => url === 'about:blank' || url.startsWith(`${SERVER_URL}/`) || url === SERVER_URL;

/**
 * One of the website's administration pages, inside the app and signed in as the app is (a
 * single-use code, apps/web/app/api/mobile/web-session). The view keeps nothing once closed
 * (incognito): no session stays behind it after signing out of the app.
 */
export function SitePage() {
  const { path, title } = useLocalSearchParams<{ path: string; title?: string }>();
  // Each attempt asks for its own single-use code
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ attempt: number; url?: string; error?: string } | null>(null);
  const current = result?.attempt === attempt ? result : null;
  const url = current?.url ?? null;
  const error = current?.error ?? null;
  // One new code when the sign-in page shows; a second time, the session itself is over
  const retried = useRef(false);

  useEffect(() => {
    let active = true;
    signedInPageUrl(path).then(
      next => active && setResult({ attempt, url: next }),
      (e: unknown) => active && setResult({ attempt, error: e instanceof Error ? e.message : 'La page n’a pas pu s’ouvrir.' }),
    );
    return () => {
      active = false;
    };
  }, [path, attempt]);
  const open = () => setAttempt(a => a + 1);

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: title || 'Administration', headerShown: true }} />
      {error ? (
        <View style={styles.centered}>
          <EmptyState title="Page indisponible" message={error} />
          <PrimaryButton title="Réessayer" onPress={open} />
        </View>
      ) : url ? (
        <SolarWebView
          // The site opens the session only for a request carrying the app's header
          source={{ uri: url, headers: { 'X-Solar-Client': 'mobile' } }}
          style={styles.web}
          incognito
          originWhitelist={['https://*', 'http://*']}
          pullToRefreshEnabled
          allowsBackForwardNavigationGestures
          setSupportMultipleWindows={false}
          startInLoadingState
          renderLoading={() => <ActivityIndicator style={StyleSheet.absoluteFill} />}
          onShouldStartLoadWithRequest={request => {
            if (inSolar(request.url)) return true;
            void Linking.openURL(request.url);
            return false;
          }}
          // The code was used, or the session ended meanwhile: the sign-in page means a new code
          onNavigationStateChange={state => {
            if (!state.url.startsWith(`${SERVER_URL}/auth/sign-in`) || state.loading) return;
            if (retried.current) {
              setResult({ attempt, error: 'Votre session a expiré : reconnectez-vous dans Solar.' });
              return;
            }
            retried.current = true;
            open();
          }}
        />
      ) : (
        <ActivityIndicator style={{ marginTop: 48 }} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  web: { flex: 1, backgroundColor: 'transparent' },
  centered: { flex: 1, justifyContent: 'center', padding: 24, gap: 16 },
});
