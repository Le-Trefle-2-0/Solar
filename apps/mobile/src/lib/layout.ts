import { useWindowDimensions, type ViewStyle } from 'react-native';

/**
 * Large screens (iPad, Android tablets, Chromebooks): lines of text and rows stop at a comfortable
 * reading width instead of running across the whole screen, and Écoutes shows its list beside the
 * conversation, as Mail and Messages do on iPad.
 */

/** Widest a column of rows or messages gets. */
export const READABLE_WIDTH = 720;

/** From this window width, two columns (an iPad, even an iPad mini, in full screen). */
const SPLIT_MIN_WIDTH = 700;

/** The list's column, in two-column layouts. */
export const SIDEBAR_WIDTH = 360;

/** For a scroll view's content: full width on a phone, centred and capped on a large screen. */
export const readable: ViewStyle = { width: '100%', maxWidth: READABLE_WIDTH, alignSelf: 'center' };

/** Whether the window is wide enough for two columns (an iPad in Split View may not be). */
export function useWide(): boolean {
  return useWindowDimensions().width >= SPLIT_MIN_WIDTH;
}

/** Side padding that centres a capped column in a container of `width`, without narrowing its background. */
export function centeringInset(width: number, minimum: number): number {
  return Math.max(minimum, (width - READABLE_WIDTH) / 2);
}
