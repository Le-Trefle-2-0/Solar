/**
 * The écoute's Live Activity is an iPhone feature (ecoute-live-activity.ios.tsx). Elsewhere nothing,
 * and the widget is never imported: expo-widgets has no Live Activity on Android, and creating its
 * factory there (createLiveActivity, when the widget's file loads) crashed the app at launch.
 */
export function EcouteLiveActivity() {
  return null;
}
