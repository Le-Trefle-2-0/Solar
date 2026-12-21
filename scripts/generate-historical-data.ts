/**
 * Demo data for the Statistiques tab, on a development database: a year of permanences with their
 * slots, registrations, withdrawals and presences, the écoutes taken during them (categories,
 * durations, visitors' feedback), volunteers who join and leave, calls for reinforcement and two
 * markers. Everything it creates is tagged "demo-" (ids, channels) or "[démo]" (titles, labels).
 *
 *   npm run generate:data            add the demo data (removes the previous demo data first)
 *   npm run generate:data -- --clean only remove it
 *
 * Refuses to run when NODE_ENV=production.
 */
import 'dotenv/config';
import {PrismaClient} from '../generated/prisma';
import {PrismaMariaDb} from '@prisma/adapter-mariadb';
import {fakerFR as faker} from '@faker-js/faker';

const prisma = new PrismaClient({adapter: new PrismaMariaDb(process.env.DATABASE_URL!)});

const DEMO = 'demo-';
const CLOSED_EMAIL_SUFFIX = '@compte-supprime.invalid';
const VOLUNTEER_ROLE = 'Bénévole Écoutant';
const MONTHS = 12;
const DEFAULT_CATEGORIES = ['Harcèlement', 'Famille', 'Scolarité', 'Santé mentale', 'Relations amoureuses', 'Identité', 'Autres'];

const FEEDBACK = {
    age: ['<12', '12-14', '15-18', '19-25', '>25'],
    feeling: ['Oui vraiment', 'un peu', 'moyennement', 'pas vraiment', 'pas du tout'],
    gender: ['Homme', 'Femme', 'Autre'],
    yesNo: ['Oui', 'Non'],
    location: ['France', 'Autre pays Francophone', 'Autre'],
    region: ['Auvergne-Rhone-Alpes', 'Bretagne', 'Grand Est', 'Hauts de France', 'Ile-de-France', 'Normandie',
        'Nouvelle-Aquitaine', 'Occitanie', 'Pays de la Loire', "Provence-Alpes-Cote d'Azur"],
};

const minutes = (d: Date, m: number) => new Date(d.getTime() + m * 60_000);
const days = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

async function clean() {
    const events = await prisma.event.findMany({where: {id: {startsWith: DEMO}}, select: {id: true}});
    for (const e of events) await prisma.pushSentOnce.deleteMany({where: {key: {startsWith: `reinforcement:${e.id}:`}}});
    await prisma.engagementMarker.deleteMany({where: {label: {startsWith: '[démo]'}}});
    // Écoutes and their messages go with their channels; registrations, slots and presences with the events
    await prisma.message.deleteMany({where: {channelId: {startsWith: DEMO}}});
    await prisma.ticket.deleteMany({where: {channelId: {startsWith: DEMO}}});
    await prisma.event.deleteMany({where: {id: {startsWith: DEMO}}});
    await prisma.channel.deleteMany({where: {id: {startsWith: DEMO}}});
    await prisma.eventRegistration.deleteMany({where: {userId: {startsWith: DEMO}}});
    await prisma.permanencePresence.deleteMany({where: {userId: {startsWith: DEMO}}});
    const users = await prisma.user.deleteMany({where: {id: {startsWith: DEMO}}});
    console.log(`Removed the demo data (${events.length} permanences, ${users.count} volunteers).`);
}

async function categories(): Promise<string[]> {
    const setting = await prisma.settings.findUnique({where: {key: 'monitoring_categories'}});
    try {
        const list = setting ? JSON.parse(setting.value) : [];
        if (Array.isArray(list) && list.length) return [...list.map(String), 'Autres'];
    } catch {
    }
    return DEFAULT_CATEGORIES;
}

async function generate() {
    const now = new Date();
    const from = new Date(now);
    from.setMonth(from.getMonth() - MONTHS);

    for (const s of [
        {name: 'waiting', label: 'Non-Assignée'}, {name: 'started', label: 'En cours'},
        {name: 'closed', label: 'En attente de transmission'}, {name: 'commented', label: 'Terminée'},
    ]) await prisma.ticketStatus.upsert({where: {name: s.name}, update: {}, create: s});
    const cats = await categories();

    // Volunteers: a core team, then people joining all year long; some leave
    const volunteers: {id: string; joined: Date; leaves: Date | null}[] = [];
    for (let i = 0; i < 45; i++) {
        const firstName = faker.person.firstName();
        const lastName = faker.person.lastName();
        const id = `${DEMO}${faker.string.uuid()}`;
        const joined = i < 15 ? faker.date.past({years: 2, refDate: from}) : faker.date.between({from, to: days(now, -7)});
        const leaves = i % 9 === 4 && days(joined, 30) < now ? faker.date.between({from: days(joined, 30), to: now}) : null;
        const active = !leaves && faker.datatype.boolean(0.8);
        await prisma.user.create({
            data: {
                id,
                name: leaves ? 'Compte supprimé' : `${firstName} ${lastName}`,
                email: leaves ? `${id}${CLOSED_EMAIL_SUFFIX}` : `${id}@demo.invalid`,
                emailVerified: true,
                createdAt: joined,
                updatedAt: leaves ?? joined,
                role: leaves ? 'none' : (i === 0 ? 'Responsable pôle écoutes' : VOLUNTEER_ROLE),
                firstName: leaves ? null : firstName,
                lastName: leaves ? null : lastName,
                documentsStatus: 'validated',
                idCardStatus: 'validated',
                casierStatus: 'validated',
                onboardedAt: joined,
                lastLoginAt: leaves ? null : active ? faker.date.between({from: joined > days(now, -14) ? joined : days(now, -14), to: now}) : (joined < days(now, -45) ? faker.date.between({from: joined, to: days(now, -45)}) : joined),
            },
        });
        volunteers.push({id, joined, leaves});
    }
    const manager = volunteers[0].id;
    const memberOn = (d: Date) => volunteers.filter(v => v.joined <= d && (!v.leaves || v.leaves > d));

    const channel = await prisma.channel.create({data: {id: `${DEMO}permanences`, name: '[démo] permanences'}});

    // Permanences: Monday, Wednesday, Friday and Sunday evenings, until four weeks from now
    let events = 0, tickets = 0, calls = 0;
    for (let day = new Date(from); day < days(now, 28); day = days(day, 1)) {
        if (![0, 1, 3, 5].includes(day.getDay())) continue;
        const start = new Date(day);
        start.setHours(20, 0, 0, 0);
        const end = minutes(start, 120);
        const past = end < now;
        const eventId = `${DEMO}${faker.string.alphanumeric(12)}`;
        await prisma.event.create({
            data: {id: eventId, title: '[démo] Permanence', start, end, userId: manager, channelID: channel.id, createdAt: days(start, -21)},
        });
        events++;

        // A slot of 4, filled more in winter and during the school year than in summer
        const goal = 4;
        const summer = [6, 7].includes(start.getMonth());
        const pool = faker.helpers.shuffle(memberOn(start).filter(v => v.id !== manager));
        const filled = Math.min(pool.length, faker.number.int({min: summer ? 1 : 2, max: summer ? 3 : 5}));
        const slot = await prisma.roleSlot.create({data: {role: VOLUNTEER_ROLE, eventId, goalCount: goal}});
        const registered = pool.slice(0, filled);
        for (const v of registered) {
            const withdrawn = faker.datatype.boolean(0.08);
            await prisma.eventRegistration.create({
                data: {
                    userId: v.id, roleSlotId: slot.id, eventId,
                    registeredAt: faker.date.between({from: days(start, -20), to: days(start, -1)}),
                    // A withdrawal asked for, then accepted by a manager
                    status: withdrawn ? 'removed' : 'confirmed',
                    withdrawalRequestedAt: withdrawn ? faker.date.between({from: days(start, -5), to: minutes(start, -60)}) : null,
                },
            });
        }
        if (!past) continue;

        // Reinforcement called when the slot was short
        if (filled < goal - 1 && faker.datatype.boolean(0.6)) {
            const at = minutes(start, -faker.number.int({min: 15, max: 90}));
            await prisma.pushSentOnce.create({data: {key: `reinforcement:${eventId}:${at.getTime()}`, sentAt: at}});
            calls++;
        }

        // Who came, and the écoutes they took
        const present = registered.filter(() => faker.datatype.boolean(0.9));
        for (const v of present) {
            await prisma.permanencePresence.create({
                data: {
                    eventId, userId: v.id,
                    joinedAt: minutes(start, faker.number.int({min: -10, max: 15})),
                    leftAt: minutes(end, faker.number.int({min: -20, max: 25})),
                },
            });
        }
        const count = present.length ? faker.number.int({min: 0, max: summer ? 3 : 6}) : 0;
        for (let i = 0; i < count; i++) {
            const opened = minutes(start, faker.number.int({min: 0, max: 100}));
            const length = faker.number.int({min: 8, max: 70});
            const ticketChannel = await prisma.channel.create({
                data: {id: `${DEMO}${faker.string.alphanumeric(16)}`, name: `ecoute-${faker.string.alphanumeric(5).toLowerCase()}`},
            });
            const feedback = faker.datatype.boolean(0.55) ? (() => {
                const location = faker.helpers.weightedArrayElement([{value: 'France', weight: 8}, {value: 'Autre pays Francophone', weight: 1}, {value: 'Autre', weight: 1}]);
                const previouslyOpened = faker.helpers.arrayElement(FEEDBACK.yesNo);
                return {
                    age: faker.helpers.weightedArrayElement([{value: '<12', weight: 1}, {value: '12-14', weight: 4}, {value: '15-18', weight: 6}, {value: '19-25', weight: 3}, {value: '>25', weight: 1}]),
                    feeling: faker.helpers.weightedArrayElement([{value: 'Oui vraiment', weight: 6}, {value: 'un peu', weight: 3}, {value: 'moyennement', weight: 2}, {value: 'pas vraiment', weight: 1}, {value: 'pas du tout', weight: 1}]),
                    gender: faker.helpers.weightedArrayElement([{value: 'Femme', weight: 6}, {value: 'Homme', weight: 3}, {value: 'Autre', weight: 1}]),
                    previouslyOpened,
                    previouslyAtTrefle: previouslyOpened === 'Oui' ? faker.helpers.arrayElement(FEEDBACK.yesNo) : '',
                    location,
                    region: location === 'France' ? faker.helpers.arrayElement(FEEDBACK.region) : '',
                };
            })() : null;
            const ticket = await prisma.ticket.create({
                data: {
                    discordUserID: faker.string.numeric(18),
                    source: faker.helpers.arrayElement(['web', 'web', 'discord']),
                    createdAt: opened,
                    updatedAt: minutes(opened, length + 5),
                    statusName: 'commented',
                    statusLabel: 'Terminée',
                    assignedUserId: faker.helpers.arrayElement(present).id,
                    channelId: ticketChannel.id,
                    channelName: ticketChannel.name,
                    problematic: faker.lorem.sentence().slice(0, 191),
                    observations: faker.lorem.sentence().slice(0, 191),
                    info: faker.lorem.sentence().slice(0, 191),
                    voice: faker.datatype.boolean(0.15),
                    categories: faker.helpers.arrayElements(cats, {min: 1, max: 2}),
                    feedback: feedback ?? undefined,
                },
            });
            // The first and last messages give the écoute its duration
            const messages = faker.number.int({min: 4, max: 12});
            await prisma.message.createMany({
                data: Array.from({length: messages}, (_, j) => ({
                    createdAt: minutes(opened, Math.round(j * length / (messages - 1))),
                    userId: j % 2 ? ticket.assignedUserId : null,
                    channelId: ticketChannel.id,
                    ticketId: ticket.id,
                    content: Buffer.from(faker.lorem.sentence()),
                })),
            });
            tickets++;
        }
    }

    const third = (n: number) => days(from, Math.round(n * MONTHS * 30 / 3));
    await prisma.engagementMarker.createMany({
        data: [
            {date: third(1), label: '[démo] Campagne de recrutement', createdById: manager},
            {date: third(2), label: '[démo] Nouvelle formation', createdById: manager},
        ],
    });

    console.log(`Added ${volunteers.length} volunteers, ${events} permanences, ${tickets} écoutes and ${calls} calls for reinforcement over ${MONTHS} months.`);
}

async function main() {
    if (process.env.NODE_ENV === 'production') throw new Error('Demo data is for development databases only (NODE_ENV=production).');
    await clean();
    if (!process.argv.includes('--clean')) await generate();
}

main()
    .catch((e) => {
        console.error(e);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
