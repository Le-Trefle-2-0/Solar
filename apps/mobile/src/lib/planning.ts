/** A permanence in the list (GET /v1/events). */
export interface Permanence {
  id: string;
  title: string;
  description?: string | null;
  start: string;
  end: string;
  /** After this, registering oneself is a request a manager accepts. */
  registrationDeadline?: string;
  roleSlots: Slot[];
}

export interface Slot {
  id: string;
  role: string;
  part: 'first' | 'second' | null;
  /** The slot's hours inside the permanence; none for the whole permanence (older servers: part). */
  startsAt?: string | null;
  endsAt?: string | null;
  goalCount: number;
  registrationsCount: number;
  /** Requests waiting for a manager (GET /v1/events) */
  pendingCount?: number;
  /** Volunteers who asked to leave after the deadline (still on the slot). */
  withdrawalCount?: number;
  /** Only in GET /v1/events/:id. */
  registrations?: {
    id: string;
    status: string;
    /** Asked to leave after the deadline: stays on the slot until a manager agrees. */
    withdrawalRequested?: boolean;
    user: { id: string; name: string; image?: string | null };
  }[];
}

/** A request waiting for a manager (GET /v1/events/requests). */
export interface PlanningRequest {
  registrationId: string;
  /** join: registering after the deadline; leave: withdrawing after it. */
  kind: 'join' | 'leave';
  requestedAt: string;
  user: { id: string; name: string; image: string | null };
  event: { id: string; title: string; start: string; end: string };
  slot: Pick<Slot, 'id' | 'role' | 'part' | 'startsAt' | 'endsAt' | 'goalCount' | 'registrationsCount'>;
}

/** GET /v1/events/registrations/mine */
export interface MyRegistration {
  id: string;
  eventId: string;
  roleSlotId: string;
  status: 'confirmed' | 'pending' | string;
  /** Asked to leave after the deadline (older servers leave it out). */
  withdrawalRequested?: boolean;
}

export const partLabel = (part: Slot['part']) => (part === 'first' ? '1re partie' : part === 'second' ? '2e partie' : null);

const hour = (iso: string) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }).replace(':', 'h');

/** "Bénévole Écoutant · 20h00-21h30", "· 1re partie" from older servers, or the role alone. */
export const slotTitle = (slot: Pick<Slot, 'role' | 'part' | 'startsAt' | 'endsAt'>) =>
  [slot.role, slot.startsAt && slot.endsAt ? `${hour(slot.startsAt)}-${hour(slot.endsAt)}` : partLabel(slot.part)]
    .filter(Boolean)
    .join(' · ');

/** "2 places sur 3", or "Complet". */
/**
 * Whether I may put someone on this slot, or take them off it (the server's canActOnOthers):
 * anyone ("…_other_all"), or members of my own roles ("…_other_user").
 */
export function canActOnOthers(can: (p: string) => boolean, roles: string[], slotRole: string, action: 'register' | 'unregister'): boolean {
  return can(`permanence.${action}_other_all`) || (can(`permanence.${action}_other_user`) && roles.includes(slotRole));
}

export function placesLabel(slot: Pick<Slot, 'goalCount' | 'registrationsCount'>): string {
  const free = slot.goalCount - slot.registrationsCount;
  if (free <= 0) return 'Complet';
  return `${free} place${free > 1 ? 's' : ''} libre${free > 1 ? 's' : ''} sur ${slot.goalCount}`;
}
