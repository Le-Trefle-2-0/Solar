import { usePreventScreenCapture } from 'expo-screen-capture';

/**
 * What a person confided stays off screenshots and screen recordings while it shows: an écoute,
 * its information, its transmission, the history. Both systems leave the content out of
 * screenshots and recordings. Each screen uses its own key, so closing one
 * does not lift the protection of another still shown (the iPad's two columns).
 */
export function useProtectedScreen(key: string) {
  usePreventScreenCapture(key);
}
