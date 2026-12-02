import { requireOptionalNativeModule, type EventSubscription } from 'expo';

/**
 * Hardware keyboard shortcuts: on iPad, UIKeyCommands that iPadOS lists while ⌘ is held down; on
 * Android tablets and Chromebooks, keys no view handled, with Ctrl for ⌘. Without the native
 * module (web, an older build), these do nothing.
 */
export type KeyCommand = {
  id: string;
  /** A character ("1", ",", "\r") or "escape", "up", "down" */
  input: string;
  modifiers?: ('command' | 'shift' | 'option' | 'control')[];
  /** Shown in iPadOS's list of shortcuts */
  title: string;
};

type KeyCommandsModule = {
  setCommands(commands: Required<KeyCommand>[]): void;
  addListener(event: 'onKeyCommand', listener: (e: { id: string }) => void): EventSubscription;
};

const native = requireOptionalNativeModule<KeyCommandsModule>('KeyCommands');

export const keyCommandsAvailable = !!native;

export function setKeyCommands(commands: KeyCommand[]): void {
  native?.setCommands(commands.map(c => ({ modifiers: [], ...c })));
}

export function addKeyCommandListener(listener: (id: string) => void): EventSubscription | null {
  return native?.addListener('onKeyCommand', e => listener(e.id)) ?? null;
}
