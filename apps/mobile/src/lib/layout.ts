import { createContext, useContext, useEffect, useState } from 'react';
import { useWindowDimensions, type ViewStyle } from 'react-native';

import { addFoldListener, getFold, type Fold } from '../../modules/window-layout/src';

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

/** The width a screen has beside the iPad's sidebar, when it shows (set by `SideInsets`). */
export const AvailableWidth = createContext<number | null>(null);

/**
 * Whether there is room for two columns: an iPad in Split View, or with its sidebar shown in
 * portrait, may not have it.
 */
export function useWide(): boolean {
  const window = useWindowDimensions().width;
  const available = useContext(AvailableWidth);
  // A foldable held like a book: each half is a column
  const fold = useVerticalFold();
  return !!fold || (available ?? window) >= SPLIT_MIN_WIDTH;
}

/** A foldable held like a book (Android): the fold between its left and right halves, or null. */
export function useVerticalFold(): Fold | null {
  const [fold, setFold] = useState(getFold);
  useEffect(() => {
    const sub = addFoldListener(setFold);
    return () => sub?.remove();
  }, []);
  return fold?.vertical ? fold : null;
}

/**
 * The list's column in a two-column layout: `width` wide, or, on a foldable held like a book,
 * the whole left half, so the fold falls between the list and what it opens rather than across it.
 */
export function useListColumn(width: number = SIDEBAR_WIDTH): ViewStyle {
  const fold = useVerticalFold();
  if (!fold) return { width };
  // A hinge has a width of its own: the right column starts after it
  return { width: fold.left, marginRight: fold.right - fold.left };
}

/** Side padding that centres a capped column in a container of `width`, without narrowing its background. */
export function centeringInset(width: number, minimum: number): number {
  return Math.max(minimum, (width - READABLE_WIDTH) / 2);
}
