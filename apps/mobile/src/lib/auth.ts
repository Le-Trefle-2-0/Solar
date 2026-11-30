import { expoClient } from '@better-auth/expo/client';
import { twoFactorClient } from 'better-auth/client/plugins';
import { createAuthClient } from 'better-auth/react';
import * as SecureStore from 'expo-secure-store';

import { SERVER_URL } from '@/lib/config';

/**
 * Sign-in against the web app's better-auth, like the website. The session cookie is kept in the
 * device's keychain (expo-secure-store), never in plain storage.
 */
export const authClient = createAuthClient({
  baseURL: SERVER_URL,
  plugins: [
    expoClient({ scheme: 'solar', storagePrefix: 'solar', storage: SecureStore }),
    twoFactorClient(),
  ],
});
