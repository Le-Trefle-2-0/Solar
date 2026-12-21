"use server";

import prisma from "@/lib/prisma";
import {getAccess} from "@/lib/userPermissions";
import {type Changelog, changelogVersions, readChangelog, unseenVersions} from "@/lib/changelog";
import {compareVersions, currentVersion, isVersion} from "@/lib/versions";

/** The last version whose « Nouveautés » the member saw (user_preference) */
const SEEN_KEY = "whats_new_seen";

export interface WhatsNew {
    current: string;
    versions: Changelog[];
    /** The member's reports fixed in these versions */
    fixed: Array<{id: string; excerpt: string; version: string}>;
}

const EXCERPT = 120;

async function setSeen(userId: string, version: string) {
    await prisma.userPreference.upsert({
        where: {userId_key: {userId, key: SEEN_KEY}},
        update: {value: version},
        create: {userId, key: SEEN_KEY, value: version},
    });
}

/**
 * What changed since the member last looked: the « Nouveautés » of each version after the one they
 * saw. A member who never saw any (a new account) starts from the version in service, without the
 * window: everything is new to them, and the welcome tour shows it.
 */
export async function whatsNewAction(): Promise<WhatsNew | null> {
    const access = await getAccess();
    const current = currentVersion();
    if (!access || !current) return null;
    const stored = (await prisma.userPreference.findUnique({where: {userId_key: {userId: access.userId, key: SEEN_KEY}}}))?.value;
    if (!isVersion(stored)) {
        await setSeen(access.userId, current);
        return null;
    }
    if (compareVersions(stored, current) >= 0) return null;

    const versions = unseenVersions(changelogVersions(), stored, current)
        .map(readChangelog)
        .filter((c): c is Changelog => !!c);
    if (versions.length === 0) {
        // Nothing written for these versions (fixes only): nothing to show
        await setSeen(access.userId, current);
        return null;
    }

    const reports = await prisma.bugReport.findMany({
        where: {userId: access.userId, status: "RESOLVED", fixedIn: {in: versions.map(v => v.version)}},
        orderBy: {resolvedAt: "desc"},
        take: 10,
        select: {id: true, description: true, fixedIn: true},
    });
    return {
        current,
        versions,
        fixed: reports.map(r => {
            const text = r.description.replace(/\s+/g, " ").trim();
            return {id: r.id, excerpt: text.length > EXCERPT ? `${text.slice(0, EXCERPT - 1)}…` : text, version: r.fixedIn!};
        }),
    };
}

/** The window was closed: not shown again until the next version */
export async function markWhatsNewSeenAction(version: string): Promise<{ok: boolean}> {
    const access = await getAccess();
    const current = currentVersion();
    if (!access || !current || !isVersion(version) || compareVersions(version, current) > 0) return {ok: false};
    await setSeen(access.userId, version);
    return {ok: true};
}
