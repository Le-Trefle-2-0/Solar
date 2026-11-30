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
  goalCount: number;
  registrationsCount: number;
  /** Requests waiting for a manager (GET /v1/events) */
  pendingCount?: number;
  /** Only in GET /v1/events/:id. */
  registrations?: { id: string; status: string; user: { id: string; name: string; image?: string | null } }[];
}

/** GET /v1/events/registrations/mine */
export interface MyRegistration {
  id: string;
  eventId: string;
  roleSlotId: string;
  status: 'confirmed' | 'pending' | string;
}

export const partLabel = (part: Slot['part']) => (part === 'first' ? '1re partie' : part === 'second' ? '2e partie' : null);

/** "Bénévole Écoutant · 1re partie" */
export const slotTitle = (slot: Slot) => [slot.role, partLabel(slot.part)].filter(Boolean).join(' · ');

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
