import type {NeverSignedIn} from "./invitations";

import type {Reaction, User} from "../../../generated/prisma"

export interface Msg {
    author: {
        id: string;
        name: string;
        image: string;
        role: string;
    },
    content: string;
    timestamp: number;
    channel: {
        id: string;
    },
    discordID: string | null;
    reactions: Reaction[] | null;
    replyID?: number | null;
    edited?: boolean;
    /** Discord écoutes: the bot could not deliver this message to the user. */
    undelivered?: boolean;
    /** Team note in the transcript (identity revealed…), never shown to the person. */
    internal?: boolean;
    /** A notice from Solar itself (a trainee starts or stops observing…), not somebody's message. */
    system?: boolean;
    /** Images sent with it (apps/api/src/lib/attachments.ts) */
    attachments?: MessageAttachment[];
}

/** An image of a message: `url` is a signed path on the API, valid a day or so */
export interface MessageAttachment {
    id: string;
    name: string;
    mime: string;
    size: number;
    width: number | null;
    height: number | null;
    url: string;
}

export interface MsgWithID extends Msg {
    id: number;
}

export interface formVolunteer {
    label: string,
    value: {
        id: string;
        name: string;
    },
}

export interface DisplayAccount {
    id: string;
    name: string;
    email: string;
    role: string;
    username?: string;
    /** The latest écoute taken in charge, all time (0: never) */
    lastTicketTimestamp: number;
    /** Last sign-in, any method (null: never since this was recorded) */
    lastLoginAt?: number | null;
    /** Set while nobody has ever signed in to the account: where its invitation stands */
    neverSignedIn?: NeverSignedIn | null;
    /** Last inactivity reminder sent from the Bénévoles page */
    lastReminderAt?: number | null;
    documentsStatus?: string | null;
    documentsSentAt?: Date | null;
    documentsValidatedAt?: Date | null;
    documentsRenewalAt?: Date | null;
    documentsText?: string | null;
    firstName?: string | null;
    lastName?: string | null;
    birthDate?: Date | null;
    phoneNumber?: string | null;
    addressStreet?: string | null;
    addressNumber?: string | null;
    addressPostalCode?: string | null;
    addressCity?: string | null;
    idCardFileId?: string | null;
    idCardStatus?: string | null;
    idCardRejectReason?: string | null;
    casierFileId?: string | null;
    casierStatus?: string | null;
    casierRejectReason?: string | null;
    /** What they still have to sign: the privacy notice and documents in force (titles) */
    pendingSignatures?: string[];
    /** When they last signed something (null: never) */
    lastSignedAt?: number | null;
    /** Their lateness on permanences over the last 12 months (#40), latest first */
    lateness?: Lateness[];
}

/** Not joined 10 minutes after a permanence started (#40) */
export interface Lateness {
    id: string;
    /** The permanence: its title and start */
    title: string;
    start: number;
    /** When they joined after all (null: never) */
    arrivedAt: number | null;
    /** Excused by an administrator: shown, not counted */
    excused: boolean;
}

export interface Tickets {
    id: number;
    status: string;
    createdAt: Date;
    channelID: string;
    source?: string;
    metadata?: any;
    problematic: string | null;
    observations: string | null;
    info: string | null;
}

export type RoleSlotInput = {
    role: string;
    goalCount: number;
    part?: string;
};

export type EventInput = {
    title: string;
    description?: string;
    start: Date | string;
    end: Date | string;
    userId: string;
    roleSlots: RoleSlotInput[];
};

export type EventRoleSlot = {
    id: string;
    role: string;
    goalCount: number;
    registrationsCount: number;
    pendingCount?: number;
    /** Volunteers who asked to leave after the deadline (still on the slot). */
    withdrawalCount?: number;
    part?: 'first' | 'second' | null;
    /** The slot's hours inside the permanence; none for the whole permanence. */
    startsAt?: string | null;
    endsAt?: string | null;
    registrations: {
        id: string;
        userId: string;
        status?: string;
        /** Asked to leave after the deadline: stays on the slot until a manager agrees. */
        withdrawalRequested?: boolean;
        user?: {
            id: string;
            name: string;
            image: string | null;
            role: string | null;
            hasActiveTicket?: boolean;
        }
    }[];
};


export type EventItem = {
    id: string;
    title: string;
    description?: string;
    start: string;
    end: string;
    roleSlots: EventRoleSlot[];
};

export type EventData = {
    id: string;
    title: string;
    description?: string;
    start: string;
    end: string;
    /** Monday 12:00 (Paris time) of the event week: later registrations need approval. */
    registrationDeadline?: string;
    /** Cancelled without being deleted (#329): shown, takes no registration, never opens. */
    cancelledAt?: string | null;
    cancelReason?: string | null;
    roleSlots: EventRoleSlot[];
};

/** A request waiting for a manager (GET /v1/events/requests). */
export type PlanningRequest = {
    registrationId: string;
    /** join: registering after the deadline; leave: withdrawing after it. */
    kind: 'join' | 'leave';
    requestedAt: string;
    user: { id: string; name: string; image: string | null };
    event: { id: string; title: string; start: string; end: string };
    slot: {
        id: string;
        role: string;
        part: 'first' | 'second' | null;
        startsAt: string | null;
        endsAt: string | null;
        goalCount: number;
        registrationsCount: number;
    };
};

export type vigi = {
    date: Date;
    motive: string;
}

export type ticketInfo = {
    vigis: vigi[];
    ineligible: User[];
    voiceIneligible: User[];
}