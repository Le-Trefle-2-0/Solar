import { requireOptionalNativeModule, type EventSubscription } from 'expo';
import { Platform } from 'react-native';

/**
 * Android only: where a foldable's fold lies in the window, in dp (android/…/WindowLayoutModule.kt).
 * Null on other phones, on iOS, and on builds without the module.
 */
export type Fold = {
  left: number;
  top: number;
  right: number;
  bottom: number;
  /** A fold from top to bottom: the window has a left and a right half */
  vertical: boolean;
  /** Content across it would be cut (a hinge, or a screen folded at an angle) */
  separating: boolean;
  halfOpened: boolean;
};

type WindowLayoutModule = {
  getFold(): Fold | null;
  addListener(event: 'onFoldChange', listener: (e: { fold: Fold | null }) => void): EventSubscription;
};

const native = Platform.OS === 'android' ? requireOptionalNativeModule<WindowLayoutModule>('WindowLayout') : null;

export function getFold(): Fold | null {
  return native?.getFold() ?? null;
}

export function addFoldListener(listener: (fold: Fold | null) => void): EventSubscription | null {
  return native?.addListener('onFoldChange', e => listener(e.fold)) ?? null;
}
