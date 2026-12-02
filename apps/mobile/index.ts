// The notification actions' background task must exist before anything else runs: Android may
// start Solar's JavaScript just to run it, with no screen (src/lib/notification-actions.ts)
import './src/lib/notification-actions';
import 'expo-router/entry';
