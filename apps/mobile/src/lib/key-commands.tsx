import { useIsFocused, useRouter } from 'expo-router';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

import { useWide } from '@/lib/layout';
import { useSession } from '@/lib/session';
import { addKeyCommandListener, setKeyCommands, type KeyCommand } from '../../modules/key-commands/src';

/**
 * Keyboard shortcuts with a hardware keyboard (iPad, Android tablets): ⌘1… for the tabs, ⌘, for the
 * settings, and those a screen offers while it shows (⌘↩ to send, Esc to close, ⌥⌘↑/↓ to go
 * through the écoutes). iPadOS lists the ones available at that moment while ⌘ is held down.
 */

type Handler = () => void;

/** Shortcuts screens may offer: only those with a screen behind them are registered. */
const SCREEN_COMMANDS: Record<string, Omit<KeyCommand, 'id'>> = {
  send: { input: '\r', modifiers: ['command'], title: 'Envoyer' },
  close: { input: 'escape', title: 'Fermer' },
  'previous-ecoute': { input: 'up', modifiers: ['command', 'option'], title: 'Écoute précédente' },
  'next-ecoute': { input: 'down', modifiers: ['command', 'option'], title: 'Écoute suivante' },
  refresh: { input: 'r', modifiers: ['command'], title: 'Actualiser' },
};

type Registry = { register: (id: string, handler: Handler) => () => void };

const KeyCommandsContext = createContext<Registry | null>(null);

export function KeyCommandsProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { can } = useSession();
  const wide = useWide();
  // For each id, the handlers of the screens offering it: the last one shown wins
  const handlers = useRef(new Map<string, Handler[]>());
  const [offered, setOffered] = useState<string[]>([]);

  const tabs: KeyCommand[] = [
    { id: 'tab:/', input: '1', modifiers: ['command'], title: 'Écoutes' },
    { id: 'tab:/permanence-chat', input: '2', modifiers: ['command'], title: 'Permanence' },
    { id: 'tab:/discussion', input: '3', modifiers: ['command'], title: 'Discussions' },
    { id: 'tab:/planning', input: '4', modifiers: ['command'], title: 'Planning' },
    ...(wide && can('management.ticket_history') ? [{ id: 'tab:/historique', input: '5', modifiers: ['command'], title: 'Historique' } satisfies KeyCommand] : []),
    ...(wide && can('management.view_stats') ? [{ id: 'tab:/statistiques', input: '6', modifiers: ['command'], title: 'Statistiques' } satisfies KeyCommand] : []),
    { id: 'tab:/parametres', input: ',', modifiers: ['command'], title: 'Paramètres' },
  ];
  const tabsKey = tabs.map(t => t.id).join();

  useEffect(() => {
    setKeyCommands([
      ...tabs,
      ...offered.map(id => ({ id, ...SCREEN_COMMANDS[id] })),
      // Esc always closes something: the screen's own handler, or the last screen opened
      ...(offered.includes('close') ? [] : [{ id: 'close', ...SCREEN_COMMANDS.close }]),
    ]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabsKey, offered.join()]);

  useEffect(() => {
    const sub = addKeyCommandListener(id => {
      const own = handlers.current.get(id)?.at(-1);
      if (own) return own();
      if (id.startsWith('tab:')) router.navigate(id.slice(4) as never);
      else if (id === 'close' && router.canGoBack()) router.back();
    });
    return () => sub?.remove();
  }, [router]);

  useEffect(() => () => setKeyCommands([]), []);

  // Made once: the handlers live in a ref, read only when a key is pressed
  const [registry] = useState<Registry>(() => ({
    register: (id, handler) => {
      const list = handlers.current.get(id) ?? [];
      handlers.current.set(id, [...list, handler]);
      setOffered([...handlers.current.keys()].filter(k => (handlers.current.get(k)?.length ?? 0) > 0));
      return () => {
        handlers.current.set(id, (handlers.current.get(id) ?? []).filter(h => h !== handler));
        setOffered([...handlers.current.keys()].filter(k => (handlers.current.get(k)?.length ?? 0) > 0));
      };
    },
  }));

  return <KeyCommandsContext.Provider value={registry}>{children}</KeyCommandsContext.Provider>;
}

/**
 * Offers a shortcut while the calling screen is in focus and `enabled` (the screens of other tabs
 * stay mounted). The handler may change on every render: the latest one runs.
 */
export function useKeyCommand(id: keyof typeof SCREEN_COMMANDS, handler: Handler, enabled = true) {
  const registry = useContext(KeyCommandsContext);
  const focused = useIsFocused();
  const active = enabled && focused;
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  });
  useEffect(() => {
    if (!registry || !active) return;
    return registry.register(id, () => latest.current());
  }, [registry, id, active]);
}
