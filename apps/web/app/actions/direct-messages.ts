"use server";

import {z} from "zod";
import prisma from "@/lib/prisma";
import {can, getAccess, splitRoles} from "@/lib/userPermissions";
import {isBanned, isBotAccount, STANDING_SELECT} from "@/lib/accountStanding";
import {directConversationBetween, directConversationsOf} from "@/lib/direct-messages";

/**
 * Direct messages and member profiles, for signed-in members. A conversation's messages go through
 * the same routes as any channel's, whose access rules only open it to its two members.
 */

const DELETED_EMAIL_DOMAIN = "@compte-supprime.invalid";
const userIdSchema = z.string().min(1).max(128);

/** An account others can write to: not closed, banned or the bot. */
async function activeMember(userId: string) {
    if (isBotAccount(userId)) return null;
    const user = await prisma.user.findUnique({
        where: {id: userId},
        select: {id: true, name: true, displayUsername: true, image: true, banner: true, role: true, createdAt: true, email: true, ...STANDING_SELECT},
    });
    if (!user || user.email.endsWith(DELETED_EMAIL_DOMAIN) || isBanned(user)) return null;
    return user;
}

export type MemberProfile = {
    id: string;
    name: string;
    image: string | null;
    /** From Discord when the member syncs their profile */
    banner: string | null;
    roles: {name: string; icon: string | null; color: string | null}[];
    memberSince: number;
    isSelf: boolean;
    /** Their page in Bénévoles, for those who manage accounts */
    manageUrl: string | null;
};

/** What the profile card shows when a member's name is clicked (member list, messages). */
export async function memberProfileAction(userId: string): Promise<{profile?: MemberProfile; error?: string}> {
    const access = await getAccess();
    if (!access) return {error: "Unauthorized"};
    const parsed = userIdSchema.safeParse(userId);
    if (!parsed.success) return {error: "Invalid data"};
    const user = await activeMember(parsed.data);
    if (!user) return {error: "Profil indisponible"};

    const names = splitRoles(user.role).filter(r => r && r !== "none");
    const roleRows = await prisma.role.findMany({where: {name: {in: names}}, select: {name: true, icon: true, color: true, weight: true}});
    const roles = roleRows.sort((a, b) => b.weight - a.weight).map(r => ({name: r.name, icon: r.icon, color: r.color}));
    return {
        profile: {
            id: user.id,
            name: user.displayUsername || user.name,
            image: user.image,
            banner: user.banner,
            roles,
            memberSince: user.createdAt.getTime(),
            isSelf: user.id === access.userId,
            manageUrl: can(access.permissions, "management.manage_accounts") ? `/app/admin/user/${encodeURIComponent(user.id)}` : null,
        },
    };
}

/** Opens (or creates) the conversation with another member; returns its channel. */
export async function openDirectMessageAction(userId: string): Promise<{channelId?: string; error?: string}> {
    const access = await getAccess();
    if (!access) return {error: "Unauthorized"};
    const parsed = userIdSchema.safeParse(userId);
    if (!parsed.success) return {error: "Invalid data"};
    if (parsed.data === access.userId) return {error: "Vous ne pouvez pas vous écrire à vous-même."};
    if (!await activeMember(parsed.data)) return {error: "Ce compte ne peut pas recevoir de message."};
    return {channelId: await directConversationBetween(access.userId, parsed.data)};
}

/** The signed-in member's conversations, the latest first (sidebar). */
export async function listDirectMessagesAction() {
    const access = await getAccess();
    if (!access) return {conversations: []};
    return {conversations: await directConversationsOf(access.userId)};
}
