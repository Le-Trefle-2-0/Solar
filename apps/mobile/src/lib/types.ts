/** An écoute, as GET /v1/tickets returns it. */
export interface Ticket {
  id: number;
  channelId: string | null;
  statusName: 'waiting' | 'started' | 'closed' | 'commented' | string;
  statusLabel?: string | null;
  assignedUserId: string | null;
  source?: 'web' | 'discord' | string | null;
  voice?: boolean | null;
  /** Observed read-only by me, a volunteer in training */
  spectating?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Author {
  id: string;
  name: string;
  image: string | null;
  role: string | null;
}

/** A reaction to a message: one per person and emoji. */
export interface Reaction {
  id: string;
  emoji: string;
  userID: string;
}

/** A message of an écoute (GET /v1/messages/:channel, and the realtime "message" event). */
export interface Message {
  id: number;
  author: Author | null;
  content: string;
  timestamp: number;
  channel: { id: string };
  replyID: number | null;
  reactions?: Reaction[];
  edited?: boolean;
  /** Discord écoutes: the bot could not deliver it to the person (#298). */
  undelivered?: boolean;
  /** A team note (identity revealed…), not seen by the person. */
  internal?: boolean;
  /** A notice from Solar itself (a trainee starts or stops observing…), nobody's message. */
  system?: boolean;
  /** Images sent with it: `url` is a signed path on the API, valid a day or so */
  attachments?: MessageAttachment[];
}

export interface MessageAttachment {
  id: string;
  name: string;
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
  url: string;
}

/** The permanence in progress and my presence in it (GET /v1/permanence/presence). */
export interface Presence {
  permanence: { id: string; title: string; channelId: string; start: string; end: string } | null;
  /** manager: the active manager of the permanence (#334); canManage: may take the role (absent from an older server) */
  me: { present: boolean; canJoin: boolean; registered: boolean; manager?: boolean; canManage?: boolean };
  /** Who runs the permanence, shown to everyone (absent from an older server) */
  managers?: { id: string; name: string; image: string | null }[];
  /** For the active managers. */
  team: {
    present: {
      id: string;
      name: string;
      status: 'available' | 'in_ticket';
      ticket: { channelId: string; reference: string } | null;
      manager?: boolean;
      canManage?: boolean;
    }[];
    expected: { id: string; name: string }[];
  } | null;
  /** For the active managers: the reinforcement calls of this permanence (absent from an older server) */
  reinforcement?: { count: number; lastAt: string | null } | null;
}

/** Visitors' messages carry no account: "guest", "guest_…", or none. */
export function isVisitor(author: Author | null | undefined): boolean {
  return !author || author.id === 'guest' || author.id.startsWith('guest_');
}

/** Who wrote a message, as shown in a conversation. */
export function authorLabel(message: Message, myId: string | undefined): string {
  if (message.author?.id && message.author.id === myId) return 'Vous';
  return isVisitor(message.author) ? 'Personne écoutée' : message.author?.name ?? 'Bénévole';
}
