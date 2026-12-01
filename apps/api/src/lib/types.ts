export type RoleSlotInput = {
    role: string;
    goalCount: number;
    part?: 'first' | 'second';
    /** The slot's hours, inside the permanence's (none: the whole permanence). */
    startsAt?: Date | null;
    endsAt?: Date | null;
};

export type EventInput = {
    title: string;
    description?: string;
    start: Date | string;
    end: Date | string;
    userId: string;
    roleSlots: RoleSlotInput[];
};
