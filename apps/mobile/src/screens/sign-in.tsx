import { Image } from 'expo-image';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useColorScheme, View } from 'react-native';

import { PrimaryButton, TextButton } from '@/components/button';
import { colors } from '@/constants/colors';
import { authClient } from '@/lib/auth';
import { switchServerFor, takePendingSignIn } from '@/lib/server-switch';
import { useSession } from '@/lib/session';
import { useHeldForDocuments } from '@/screens/registration/prompt';

type Step = 'credentials' | 'totp' | 'backup';

/** better-auth's error codes, in French. */
function message(error: { code?: string; message?: string; status?: number } | null | undefined): string {
  switch (error?.code) {
    case 'INVALID_EMAIL_OR_PASSWORD':
      return 'Adresse e-mail ou mot de passe incorrect.';
    case 'INVALID_TWO_FACTOR_AUTHENTICATION':
    case 'INVALID_CODE':
    case 'INVALID_BACKUP_CODE':
      return 'Code incorrect. Réessayez.';
    case 'BANNED_USER':
      return 'Ce compte est suspendu.';
    case 'EMAIL_NOT_VERIFIED':
      return "Votre adresse e-mail n'est pas encore vérifiée.";
  }
  if (error?.status === 429) return 'Trop de tentatives. Patientez un moment.';
  return 'Connexion impossible. Vérifiez votre connexion et réessayez.';
}

const NOT_LINKED = "Si ce compte Discord n'est lié à aucun compte Solar, connectez-vous avec votre e-mail, puis associez Discord dans les paramètres du site.";

/** The two-factor challenge's cookie the app holds, if any (its value changes with each challenge) */
async function twoFactorChallenge(): Promise<string | null> {
  const jar = await authClient.getCookie();
  const found = jar.split('; ').find((c) => /(^|\.)two_factor=/.test(c));
  return found ?? null;
}

export function SignIn() {
  const { accessError, signOut } = useSession();
  const scheme = useColorScheme();
  const router = useRouter();
  // Held back for the administrative file: it can be completed from here
  const forDocuments = useHeldForDocuments(!!accessError);
  const [step, setStep] = useState<Step>('credentials');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signIn = useCallback(async (credentials?: { email: string; password: string }) => {
    const login = credentials ?? { email, password };
    setBusy(true);
    setError(null);
    // A review demo account (@demo.letrefle.org) on the production, or the reverse: the app starts
    // again on the right server and finishes this sign-in there
    if (await switchServerFor(login.email, login.password)) return;
    const { data, error: failure } = await authClient.signIn.email({ email: login.email.trim(), password: login.password });
    setBusy(false);
    if (failure) return setError(message(failure));
    // Accounts with two-factor authentication: the code comes next
    if (data && 'twoFactorRedirect' in data && data.twoFactorRedirect) {
      setCode('');
      setStep('totp');
    }
  }, [email, password]);

  // Back from switching server: the sign-in typed before goes on
  useEffect(() => {
    void takePendingSignIn().then((pending) => {
      if (!pending) return;
      setEmail(pending.email);
      setPassword(pending.password);
      void signIn(pending);
    });
    // Once, at start
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Discord, as on the website: only an account already linked to Discord (Paramètres > Comptes
   * associés), or one welcomed with Discord. The browser sheet comes back to the app (solar://).
   */
  const signInWithDiscord = async () => {
    setBusy(true);
    setError(null);
    try {
      const before = await twoFactorChallenge();
      const { error: failure } = await authClient.signIn.social({
        provider: 'discord',
        callbackURL: '/',
        // A failure brings the sheet back to the app too, rather than leaving an error page in it
        errorCallbackURL: '/',
      });
      if (failure) {
        setError(failure.code === 'SIGNUP_DISABLED' || /sign ?up/i.test(failure.message ?? '')
          ? NOT_LINKED
          : message(failure));
        return;
      }
      // An account with two-factor authentication: Discord was the first step, the server sent
      // back a new challenge (its cookie) rather than a session; the code comes next
      const after = await twoFactorChallenge();
      if (after && after !== before) {
        setCode('');
        setStep('totp');
        return;
      }
      const { data } = await authClient.getSession();
      // The sheet closed without a session: cancelled, or Discord refused or unknown to Solar
      if (!data?.session) setError(`La connexion avec Discord n'a pas abouti. ${NOT_LINKED}`);
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    setBusy(true);
    setError(null);
    const value = code.trim();
    const { error: failure } = step === 'totp'
      ? await authClient.twoFactor.verifyTotp({ code: value, trustDevice: true })
      : await authClient.twoFactor.verifyBackupCode({ code: value, trustDevice: true });
    setBusy(false);
    if (!failure) return;
    setError(message(failure));
    // Ten minutes are up, or too many wrong codes: back to the first step
    if (failure.code === 'INVALID_TWO_FACTOR_COOKIE' || failure.code === 'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE') {
      setStep('credentials');
      setError('La vérification a expiré : reconnectez-vous.');
    }
  };

  // Signed in, but Solar refuses the account for now
  if (accessError) {
    return (
      <View style={[styles.screen, styles.centered]}>
        <Text style={styles.title}>Accès indisponible</Text>
        <Text style={styles.subtitle}>{accessError}</Text>
        {forDocuments && <PrimaryButton title="Compléter mon dossier" onPress={() => router.push('/dossier')} />}
        <TextButton title="Se déconnecter" onPress={() => void signOut()} destructive />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {/* Solar's logo (the app's, not the association's), in colour or negative with the theme */}
        <Image
          source={scheme === 'dark' ? require('@/assets/images/solar-logo-dark.png') : require('@/assets/images/solar-logo.png')}
          style={styles.logo}
          contentFit="contain"
          accessible
          accessibilityRole="header"
          accessibilityLabel="Solar"
          accessibilityIgnoresInvertColors
        />
        <Text style={styles.subtitle}>
          {step === 'credentials'
            ? 'Connectez-vous avec votre compte Le Trèfle 2.0.'
            : step === 'totp'
              ? "Saisissez le code à 6 chiffres de votre application d'authentification."
              : "Saisissez l'un de vos codes de secours."}
        </Text>

        {step === 'credentials' ? (
          <View style={styles.fields}>
            <TextInput
              style={styles.input}
              placeholder="Adresse e-mail"
              placeholderTextColor={colors.tertiaryLabel}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              textContentType="username"
              autoComplete="email"
              returnKeyType="next"
              accessibilityLabel="Adresse e-mail"
            />
            <View style={styles.separator} />
            <TextInput
              style={styles.input}
              placeholder="Mot de passe"
              placeholderTextColor={colors.tertiaryLabel}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              textContentType="password"
              autoComplete="current-password"
              returnKeyType="go"
              onSubmitEditing={() => void signIn()}
              accessibilityLabel="Mot de passe"
            />
          </View>
        ) : (
          <View style={styles.fields}>
            <TextInput
              style={[styles.input, step === 'totp' && styles.codeInput]}
              placeholder={step === 'totp' ? '000000' : 'Code de secours'}
              placeholderTextColor={colors.tertiaryLabel}
              value={code}
              onChangeText={setCode}
              autoFocus
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType={step === 'totp' ? 'number-pad' : 'default'}
              textContentType="oneTimeCode"
              autoComplete="one-time-code"
              maxLength={step === 'totp' ? 6 : 32}
              returnKeyType="go"
              onSubmitEditing={() => void verify()}
              accessibilityLabel={step === 'totp' ? 'Code à 6 chiffres' : 'Code de secours'}
            />
          </View>
        )}

        {error && <Text style={styles.error} accessibilityLiveRegion="polite" accessibilityRole="alert">{error}</Text>}

        {step === 'credentials' ? (
          <>
            <PrimaryButton title="Se connecter" onPress={() => void signIn()} loading={busy} disabled={!email.trim() || !password} />
            <Text style={styles.or}>ou</Text>
            <Pressable
              onPress={() => void signInWithDiscord()}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel="Se connecter avec Discord"
              style={({ pressed }) => [styles.discord, (pressed || busy) && { opacity: 0.7 }]}>
              {busy ? <ActivityIndicator color="#ffffff" /> : <Text style={styles.discordTitle}>Se connecter avec Discord</Text>}
            </Pressable>
          </>
        ) : (
          <>
            <PrimaryButton title="Vérifier" onPress={() => void verify()} loading={busy} disabled={code.trim().length < (step === 'totp' ? 6 : 4)} />
            <TextButton
              title={step === 'totp' ? 'Utiliser un code de secours' : "Utiliser l'application d'authentification"}
              onPress={() => {
                setCode('');
                setError(null);
                setStep(step === 'totp' ? 'backup' : 'totp');
              }}
            />
            <TextButton title="Revenir à la connexion" onPress={() => {
              setError(null);
              setStep('credentials');
            }} />
          </>
        )}

        <Text style={styles.footnote}>
          Mot de passe oublié ? Rendez-vous sur le site de Solar.
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  centered: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 12,
  },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 24,
    gap: 16,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  or: {
    fontSize: 13,
    color: colors.tertiaryLabel,
    textAlign: 'center',
  },
  // Discord's own colour, as on the website's button
  discord: {
    minHeight: 50,
    borderRadius: 12,
    borderCurve: 'continuous',
    backgroundColor: '#5865F2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  discordTitle: {
    color: '#ffffff',
    fontSize: 17,
    fontWeight: '600',
  },
  logo: {
    width: 200,
    height: 80,
    alignSelf: 'center',
    marginBottom: 8,
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    color: colors.label,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 15,
    lineHeight: 21,
    color: colors.secondaryLabel,
    textAlign: 'center',
  },
  fields: {
    backgroundColor: colors.card,
    borderRadius: 12,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  input: {
    minHeight: 50,
    paddingHorizontal: 16,
    fontSize: 17,
    color: colors.label,
  },
  codeInput: {
    textAlign: 'center',
    letterSpacing: 8,
    fontVariant: ['tabular-nums'],
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 16,
    backgroundColor: colors.separator,
  },
  error: {
    fontSize: 15,
    color: colors.danger,
    textAlign: 'center',
  },
  footnote: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.tertiaryLabel,
    textAlign: 'center',
    marginTop: 8,
  },
});
