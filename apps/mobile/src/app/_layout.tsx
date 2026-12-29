import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router/react-navigation';
import { Stack } from 'expo-router/stack';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import { useColorScheme } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { SOLAR_TINT } from '@/constants/colors';
import { AppLockProvider } from '@/lib/app-lock';
import { DemoNotice } from '@/lib/demo-notice';
import { EcouteLiveActivity } from '@/lib/ecoute-live-activity';
import { EcoutesProvider } from '@/lib/ecoutes';
import { SharedChannelsProvider } from '@/lib/shared-channels';
import { KeyCommandsProvider } from '@/lib/key-commands';
import { PushNotifications } from '@/lib/notifications';
import { PermanenceLiveActivity } from '@/lib/permanence-live-activity';
import { SessionProvider, useSession } from '@/lib/session';
import { SoundCues } from '@/lib/sound-cues';
import { SocketProvider } from '@/lib/socket';
import { ThemeChoiceProvider } from '@/lib/theme';
import { RegistrationPrompt } from '@/screens/registration/prompt';
import { CallProvider } from '@/lib/voice/call';

// The splash screen stays until we know whether someone is signed in
void SplashScreen.preventAutoHideAsync();

function RootStack() {
  const { status, accessError } = useSession();
  // Nothing is drawn only until the first answer. Later checks (signing in re-reads the session)
  // keep the screens in place: unmounting the sign-in screen lost its two-factor step.
  const [ready, setReady] = useState(false);
  if (!ready && status !== 'loading') setReady(true);

  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return null;

  const stack = (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={status === 'signedIn'}>
        <Stack.Screen name="(tabs)" />
        {/* Over the tabs, like a conversation in Messages: the keyboard has the whole screen */}
        <Stack.Screen name="ecoute/[channelId]" options={{ headerShown: true, headerBackButtonDisplayMode: 'minimal' }} />
        <Stack.Screen name="nouvelle-permanence" options={{ headerShown: true, presentation: 'modal' }} />
        <Stack.Screen name="transmission/[channelId]" options={{ headerShown: true, presentation: 'modal' }} />
        {/* Swiped down, the call goes on: the bar above the tab bar brings it back */}
        <Stack.Screen name="appel" options={{ presentation: 'modal' }} />
        <Stack.Screen
          name="infos/[channelId]"
          options={{
            headerShown: true,
            presentation: 'formSheet',
            sheetGrabberVisible: true,
            sheetAllowedDetents: [0.6, 1.0],
            title: 'Informations',
          }}
        />
        <Stack.Screen
          name="attribuer/[channelId]"
          options={{
            headerShown: true,
            presentation: 'formSheet',
            sheetGrabberVisible: true,
            sheetAllowedDetents: [0.6, 1.0],
            title: 'Attribuer',
          }}
        />
        {/* One of the website's administration pages, signed in (Paramètres › Administration) */}
        <Stack.Screen name="site" options={{ headerShown: true, headerBackButtonDisplayMode: 'minimal' }} />
      </Stack.Protected>
      <Stack.Protected guard={status !== 'signedIn'}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
      {/* The administrative file, and the documents it shows: also while the API refuses the
          account for its documents (the sign-in screen opens it). Behind a guard of their own all
          the same: the app opens on the first screen no guard keeps, which was this one when
          signed out */}
      <Stack.Protected guard={status === 'signedIn' || !!accessError}>
        <Stack.Screen name="dossier" options={{ headerShown: true, presentation: 'modal', title: 'Dossier administratif' }} />
        <Stack.Screen name="supprimer-compte" options={{ headerShown: true, presentation: 'modal', title: 'Supprimer mon compte' }} />
        <Stack.Screen name="document" options={{ headerShown: true, presentation: 'modal', title: 'Document' }} />
      </Stack.Protected>
    </Stack>
  );

  // Realtime connection and écoutes only once signed in
  return status === 'signedIn' ? (
    <SocketProvider>
      <EcoutesProvider>
        <SharedChannelsProvider>
          <CallProvider>
            <AppLockProvider>
              <DemoNotice />
              <PushNotifications />
              <RegistrationPrompt />
              <SoundCues />
              <PermanenceLiveActivity />
              <EcouteLiveActivity />
              <KeyCommandsProvider>{stack}</KeyCommandsProvider>
            </AppLockProvider>
          </CallProvider>
        </SharedChannelsProvider>
      </EcoutesProvider>
    </SocketProvider>
  ) : stack;
}

// Solar's green instead of the system blue for the navigation's buttons on iOS (headers' back and
// action buttons take the theme's primary colour there)
const lightTheme = { ...DefaultTheme, colors: { ...DefaultTheme.colors, primary: SOLAR_TINT.light } };
const darkTheme = { ...DarkTheme, colors: { ...DarkTheme.colors, primary: SOLAR_TINT.dark } };

export default function RootLayout() {
  const scheme = useColorScheme();
  return (
    // Gestures (swiping a message to answer it) need this root
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeChoiceProvider>
        <ThemeProvider value={scheme === 'dark' ? darkTheme : lightTheme}>
          <SessionProvider>
            <RootStack />
          </SessionProvider>
        </ThemeProvider>
      </ThemeChoiceProvider>
    </GestureHandlerRootView>
  );
}
