import { useEffect } from 'react';
import { Alert } from 'react-native';

import { IS_DEMO } from '@/lib/config';

export const DEMO_TITLE = 'Environnement de démonstration';
/** In English too, for Apple's reviewers */
export const DEMO_TEXT =
  'Toutes les données affichées sont fictives : personnes, écoutes et messages.\n\nDemo environment: all data shown is fictitious.';

let shown = false;

/** On the review demo, once signed in and once per launch: says that nothing shown is real. */
export function DemoNotice() {
  useEffect(() => {
    if (!IS_DEMO || shown) return;
    shown = true;
    Alert.alert(DEMO_TITLE, DEMO_TEXT, [{ text: 'Compris' }]);
  }, []);
  return null;
}
