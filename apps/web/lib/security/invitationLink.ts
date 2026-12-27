import {randomBytes} from "crypto";

/**
 * The link of an invitation, to choose a first password: a Better Auth reset link that lasts
 * longer. Volunteers often open their invitation days later, while a « Mot de passe oublié » link,
 * which anyone can have sent, keeps Better Auth's lifetime (one hour).
 */

export const INVITATION_LINK_DAYS = 14;

/** How Better Auth names its reset links in the verification table */
export const RESET_LINK_PREFIX = "reset-password:";

/** The part of Better Auth's context (`await auth.$context`) used here */
interface LinkContext {
    baseURL: string;
    internalAdapter: {
        createVerificationValue(data: {identifier: string; value: string; expiresAt: Date}): Promise<unknown>;
    };
}

/** Same row and same address as Better Auth's own /request-password-reset, but for the lifetime. */
export async function createInvitationLink(ctx: LinkContext, userId: string, redirectTo: string): Promise<{url: string; expiresAt: Date}> {
    const token = randomBytes(24).toString("hex");
    const expiresAt = new Date(Date.now() + INVITATION_LINK_DAYS * 24 * 60 * 60 * 1000);
    const created = await ctx.internalAdapter.createVerificationValue({
        identifier: `${RESET_LINK_PREFIX}${token}`,
        value: userId,
        expiresAt,
    });
    if (!created) throw new Error("The invitation link was not created");
    return {url: `${ctx.baseURL}/reset-password/${token}?callbackURL=${encodeURIComponent(redirectTo)}`, expiresAt};
}
