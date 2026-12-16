import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';

import { web } from '@/lib/web';
import { registrationPending, type Registration } from '@/screens/registration';

/** The registration's state when `enabled`, read once; null until known, or when unreachable. */
export function useRegistration(enabled: boolean): Registration | null {
  const [data, setData] = useState<Registration | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    web<Registration>('/api/mobile/registration').then(
      next => active && setData(next),
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [enabled]);
  return data;
}

// Once per launch: closed with « Plus tard », it waits for the next one (or Paramètres)
let prompted = false;

/**
 * Signed in, with something to do (the yearly renewal of the file, documents to sign): the
 * registration opens by itself once, as the website's dialog does.
 */
export function RegistrationPrompt() {
  const router = useRouter();
  const data = useRegistration(!prompted);
  useEffect(() => {
    if (!data || prompted || !registrationPending(data)) return;
    prompted = true;
    router.push('/dossier');
  }, [data, router]);
  return null;
}

/** For the sign-in screen: the account is held back for its documents (opens the file once). */
export function useHeldForDocuments(held: boolean): boolean {
  const router = useRouter();
  const data = useRegistration(held);
  const forDocuments = !!data?.documents.show;
  useEffect(() => {
    if (!forDocuments || prompted) return;
    prompted = true;
    router.push('/dossier');
  }, [forDocuments, router]);
  return forDocuments;
}
