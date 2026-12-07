import type {MsgWithID} from "@/lib/interface";
import type {BoardTicket, PresenceState, Reception, Today} from "./view";
import type {Evening} from "./widgets";

/**
 * A permanence that doesn't exist, to arrange « Suivi de permanence » outside a permanence: every
 * widget has something to show (people waiting, écoutes in progress, one calling for a look, a
 * call, transmissions, the evening…). Fictional names and words, nobody's; nothing is read from
 * the server nor sent to it, only the layout is saved.
 *
 * Built from `at` (when the preview opened), so the durations go on as in a real permanence.
 */

export type DemoBoard = {
    presence: PresenceState;
    tickets: BoardTicket[];
    reception: Reception;
    today: Today;
    evening: Evening;
    /** The écoutes' conversations, for « Écoutes en parallèle » */
    conversations: Record<string, MsgWithID[]>;
    /** Who may take an écoute waiting (« Attribuer à ») */
    candidates: {id: string; name: string; until?: string | null}[];
};

const MIN = 60_000;
export const DEMO_CHANNEL = "demo-permanence";

type Line = [minutesAgo: number, who: "person" | string, content: string];

export function demoBoard(at: number): DemoBoard {
    const iso = (minutesAgo: number) => new Date(at - minutesAgo * MIN).toISOString();
    const team = {
        me: {id: "demo-me", name: "Vous"},
        sam: {id: "demo-sam", name: "Sam"},
        alex: {id: "demo-alex", name: "Alex"},
        ines: {id: "demo-ines", name: "Inès"},
        noe: {id: "demo-noe", name: "Noé"},
        jules: {id: "demo-jules", name: "Jules"},
    };
    const talks: Record<string, Line[]> = {
        "01204": [
            [48, "person", "Bonsoir… je ne sais pas trop par où commencer."],
            [47, "Sam", "Bonsoir, prenez tout votre temps, je suis là pour vous écouter."],
            [41, "person", "C'est le travail, je n'arrive plus à dormir depuis des semaines."],
            [39, "Sam", "Ça a l'air vraiment épuisant. Qu'est-ce qui vous tient éveillé·e, le soir ?"],
            [7, "person", "Je repense à tout ce que je n'ai pas fini, en boucle."],
        ],
        "01207": [
            [28, "person", "Bonjour, j'ai vu qu'on pouvait parler ici ?"],
            [27, "Alex", "Bonjour, oui, je vous écoute. Comment allez-vous ce soir ?"],
            [12, "person", "Pas terrible, mais ça fait du bien d'écrire."],
            [1, "Alex", "Je suis content·e que vous ayez osé venir. Dites-m'en plus si vous le souhaitez."],
        ],
        "01209": [
            [24, "person", "Est-ce qu'on peut se parler à l'oral ?"],
            [23, "Inès", "Bien sûr, je vous propose de passer en appel."],
        ],
        "01211": [[12, "person", "Bonsoir, il y a quelqu'un ?"]],
    };
    const lastOf = (ref: string): BoardTicket["lastMessages"] => (talks[ref] ?? []).slice(-3).map(([ago, who, content], i) => ({
        id: i, at: iso(ago), author: who === "person" ? "person" : "team", name: who === "person" ? null : who, content,
    }));
    const ticket = (ref: string, statusName: string, openedAgo: number, volunteer: {id: string; name: string} | null, extra: Partial<BoardTicket> = {}): BoardTicket => ({
        id: Number(ref), reference: ref, channelId: `demo-${ref}`, statusName, source: "web", createdAt: iso(openedAgo),
        endedAt: null, callStartedAt: null, volunteer, lastMessages: lastOf(ref), ...extra,
    });
    const tickets = [
        ticket("01211", "waiting", 12, null),
        ticket("01212", "waiting", 3, null),
        ticket("01204", "started", 49, team.sam),
        ticket("01207", "started", 29, team.alex),
        ticket("01209", "started", 25, team.ines, {callStartedAt: iso(22)}),
        ticket("01201", "closed", 95, team.noe, {endedAt: iso(41)}),
        ticket("01203", "closed", 70, team.jules, {endedAt: iso(9)}),
    ];
    const start = at - 75 * MIN, end = at + 105 * MIN;
    const conversations: Record<string, MsgWithID[]> = {};
    for (const [ref, lines] of Object.entries(talks)) {
        conversations[`demo-${ref}`] = lines.map(([ago, who, content], i) => ({
            id: i + 1,
            author: who === "person" ? {id: "guest", name: "utilisateur", image: "", role: ""} : {id: `demo-${who}`, name: who, image: "", role: ""},
            content, timestamp: at - ago * MIN, channel: {id: `demo-${ref}`}, discordID: null, reactions: null,
        }));
    }
    return {
        presence: {
            permanence: {id: "demo", title: "Permanence fictive", channelId: DEMO_CHANNEL, start: new Date(start).toISOString(), end: new Date(end).toISOString()},
            me: {present: true, manager: true, canManage: true},
            managers: [team.me],
            team: {
                present: [
                    {...team.me, status: "available", ticket: null},
                    {...team.sam, status: "in_ticket", ticket: {channelId: "demo-01204", reference: "01204"}},
                    {...team.alex, status: "in_ticket", ticket: {channelId: "demo-01207", reference: "01207"}},
                    {...team.ines, status: "in_ticket", ticket: {channelId: "demo-01209", reference: "01209"}},
                    {...team.noe, status: "available", ticket: null},
                    {...team.jules, status: "available", ticket: null},
                ],
                expected: [{id: "demo-lea", name: "Léa"}],
            },
            reinforcement: {count: 0, lastAt: null},
        },
        tickets,
        reception: {permanence: {id: "demo"}, paused: false, cutoffAt: new Date(end - 15 * MIN).toISOString(), cutOff: false, canPause: false, canResume: false, canClose: false},
        today: {volume: 9, totalDuration: 4 * 3600 + 20 * 60},
        evening: {
            permanence: {id: "demo"},
            timeline: [
                {at: iso(3), kind: "opened", name: null, reference: "01212"},
                {at: iso(9), kind: "ended", name: "Jules", reference: "01203"},
                {at: iso(12), kind: "opened", name: null, reference: "01211"},
                {at: iso(22), kind: "answered", name: "Inès", reference: "01209"},
                {at: iso(25), kind: "opened", name: null, reference: "01209"},
                {at: iso(27), kind: "answered", name: "Alex", reference: "01207"},
                {at: iso(29), kind: "opened", name: null, reference: "01207"},
                {at: iso(41), kind: "ended", name: "Noé", reference: "01201"},
                {at: iso(47), kind: "answered", name: "Sam", reference: "01204"},
                {at: iso(49), kind: "opened", name: null, reference: "01204"},
                {at: iso(70), kind: "arrived", name: "Jules", reference: null},
                {at: iso(76), kind: "arrived", name: "Sam", reference: null},
                {at: iso(78), kind: "manager", name: "Vous", reference: null},
                {at: iso(80), kind: "arrived", name: "Vous", reference: null},
            ],
            schedule: [
                ...["Vous", "Sam", "Alex", "Inès", "Noé", "Jules"].map((name, i) => ({
                    userId: `demo-${i}`, name, role: i === 0 ? "RBE" : "BE", startsAt: new Date(start).toISOString(), endsAt: new Date(end).toISOString(), state: "present" as const,
                })),
                {userId: "demo-lea", name: "Léa", role: "BE", startsAt: new Date(at + 15 * MIN).toISOString(), endsAt: new Date(end).toISOString(), state: "expected"},
            ],
            summary: {opened: 7, answered: 5, ended: 2, transmitted: 0, averageWaitMs: 2 * MIN, longestWaitMs: 4 * MIN, team: 6},
        },
        conversations,
        // Jules met one of these people a week ago: shown with the warning
        candidates: [{...team.noe, until: null}, {...team.jules, until: new Date(at + 23 * 24 * 60 * MIN).toISOString()}],
    };
}

/** The team's chat of the fictional permanence */
export const DEMO_CHAT: {name: string; minutesAgo: number; content: string}[] = [
    {name: "Vous", minutesAgo: 78, content: "Bonsoir à toutes et tous, je suis référent·e ce soir."},
    {name: "Sam", minutesAgo: 76, content: "Bonsoir ! Présent."},
    {name: "Noé", minutesAgo: 40, content: "Je fais ma transmission et je reprends."},
    {name: "Alex", minutesAgo: 5, content: "Tout va bien de mon côté."},
];
