import * as Notifications from 'expo-notifications';
import { useEffect, useRef } from 'react';

import { useEcoutes } from '@/lib/ecoutes';
import { useSession } from '@/lib/session';
import { useSocket } from '@/lib/socket';
import { playEvent, REPEAT_EVERY_MS, REPEAT_FOR_MS } from '@/lib/sounds';

/** Two messages within this delay in the same écoute: one sound. */
const MESSAGE_SOUND_GAP_MS = 4000;

/** The écoute whose conversation is on screen (full screen, or beside the list on iPad). */
let viewing: string | null = null;

/** Called by the conversation of an écoute while it is shown: its messages make no sound. */
export function useViewingChannel(channelId: string) {
  useEffect(() => {
    viewing = channelId;
    return () => {
      if (viewing === channelId) viewing = null;
    };
  }, [channelId]);
}

type MessageEvent = { channel?: { id?: string }; author?: { id?: string } };
type TicketOpenedEvent = { ticketId?: number; channelId?: string };

/**
 * The sounds of what happens while Solar is open, as on the website: a new écoute waiting (for
 * those who may assign écoutes, during a permanence they take part in; it comes back until someone
 * takes it), an écoute assigned to me, a message in one of my écoutes (not when it is the
 * conversation on screen) and a permanence about to start. The call's sounds are the call's
 * (lib/voice/call.tsx). Renders nothing.
 */
export function SoundCues() {
  const { me, can } = useSession();
  const { socket } = useSocket();
  const { mine, waiting, presence, manager } = useEcoutes();
  // An écoute assigned to me: one that was not mine in the previous list (the first is the start)
  const assigned = useRef<Set<string> | null>(null);
  useEffect(() => {
    const current = new Set(mine.map(t => t.channelId).filter((id): id is string => !!id));
    if (assigned.current && [...current].some(id => !assigned.current!.has(id))) playEvent('ticketAssigned');
    assigned.current = current;
  }, [mine]);

  const mineIds = useRef(new Set<string>());
  useEffect(() => {
    mineIds.current = new Set(mine.map(t => t.channelId).filter((id): id is string => !!id));
  }, [mine]);

  // The active manager (#334); with none yet, those who may take the role, so one of them does
  const mayAttribute = manager || (can('tickets.attribute') && !presence?.managers?.length);
  const onDuty = !!presence?.permanence && (presence.me.registered || presence.me.present);
  const onDutyRef = useRef(onDuty);
  useEffect(() => {
    onDutyRef.current = onDuty;
  }, [onDuty]);

  /** New écoutes still waiting whose sound comes back: channel id → when it first rang. */
  const ringing = useRef(new Map<string, number>());
  const waitingIds = useRef(new Set<string>());
  useEffect(() => {
    waitingIds.current = new Set(waiting.map(t => t.channelId).filter((id): id is string => !!id));
    // Taken since (a list read just before the new écoute arrived may not have it yet)
    const now = Date.now();
    for (const [id, since] of ringing.current) {
      if (!waitingIds.current.has(id) && now - since > 10_000) ringing.current.delete(id);
    }
  }, [waiting]);

  const lastMessageSound = useRef(new Map<string, number>());

  useEffect(() => {
    if (!socket) return;
    const onMessage = (m: MessageEvent) => {
      const channelId = m?.channel?.id;
      if (!channelId || !mineIds.current.has(channelId) || m.author?.id === me?.id) return;
      // Already reading it
      if (viewing === channelId) return;
      const last = lastMessageSound.current.get(channelId) ?? 0;
      if (Date.now() - last < MESSAGE_SOUND_GAP_MS) return;
      lastMessageSound.current.set(channelId, Date.now());
      playEvent('ticketMessage');
    };
    const onTicketOpened = (e: TicketOpenedEvent) => {
      if (!mayAttribute || !onDutyRef.current || !e?.channelId) return;
      playEvent('ticketOpened');
      ringing.current.set(e.channelId, Date.now());
    };
    socket.on('message', onMessage);
    socket.on('ticketOpened', onTicketOpened);
    return () => {
      socket.off('message', onMessage);
      socket.off('ticketOpened', onTicketOpened);
    };
  }, [socket, me?.id, mayAttribute]);

  // The new écoute's sound comes back while nobody has taken it, for a few minutes at most
  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      for (const [id, since] of ringing.current) if (now - since > REPEAT_FOR_MS) ringing.current.delete(id);
      if ([...ringing.current.keys()].some(id => waitingIds.current.has(id))) playEvent('ticketOpened');
    }, REPEAT_EVERY_MS);
    return () => clearInterval(timer);
  }, []);

  // A permanence about to start: its notice arrives while the app is open (no banner then)
  useEffect(() => {
    const sub = Notifications.addNotificationReceivedListener(n => {
      if ((n.request.content.data as { kind?: string } | undefined)?.kind === 'permanence') playEvent('permanenceStart');
    });
    return () => sub.remove();
  }, []);

  return null;
}
