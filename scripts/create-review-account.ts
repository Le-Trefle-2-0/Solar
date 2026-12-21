import "dotenv/config";
import {PrismaClient} from "../generated/prisma";
import {PrismaMariaDb} from "@prisma/adapter-mariadb";
import {generateRandomString, hashPassword} from "better-auth/crypto";
import {randomBytes} from "node:crypto";
import {VOLUNTEER_PRIVACY_VERSION} from "../apps/web/lib/volunteer-privacy";

/**
 * A test account for app store reviewers (Apple's App Review, Google Play): a volunteer who can
 * sign in at once in the website and the mobile apps, to try them. Run on the server:
 *
 *   npm run create:review-account -- --email review@example.org [--password …] [--role "Bénévole Écoutant"]
 *   npm run create:review-account -- --email review@example.org --delete
 *
 * - Without --password, a strong one is generated, and shown once.
 * - Run again for the same e-mail: the account is set back as it should be, with a new password.
 * - The account has an ordinary volunteer role (no management permission, so no two-factor
 *   authentication to set up), its membership documents counted as received, the documents in
 *   force and the privacy notice signed, and the welcome tour skipped: nothing stands between the
 *   reviewer and the app. It never becomes the owner, and is flagged "review" in its name.
 * - Delete it once the review is over (--delete): it is a real account while it exists.
 */

const prisma = new PrismaClient({adapter: new PrismaMariaDb(process.env.DATABASE_URL!)});

const NAME = "Compte de test (App Review)";
const PSEUDO = "App Review";
const DEFAULT_ROLE = "Bénévole Écoutant";
/** Same key as OWNER_SETTING_KEY in apps/api/src/lib/permissions.ts. */
const OWNER_SETTING_KEY = "owner_user_id";

type Args = {email: string; password: string | null; role: string; remove: boolean};

function parseArgs(argv: string[]): Args {
    const args: Args = {email: "", password: null, role: DEFAULT_ROLE, remove: false};
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        const value = () => {
            const v = argv[++i];
            if (v === undefined) throw new Error(`${a} needs a value`);
            return v;
        };
        if (a === "--email") args.email = value().trim().toLowerCase();
        else if (a === "--password") args.password = value();
        else if (a === "--role") args.role = value();
        else if (a === "--delete") args.remove = true;
        else throw new Error(`Unknown argument: ${a}`);
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(args.email)) throw new Error("--email is required (the address the reviewers will sign in with)");
    if (args.password !== null && args.password.length < 12) throw new Error("--password: 12 characters at least");
    return args;
}

/** 20 characters, letters and digits only: easy to copy into App Store Connect. */
function generatePassword(): string {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
    return [...randomBytes(20)].map(b => alphabet[b % alphabet.length]).join("");
}

async function remove(email: string) {
    const user = await prisma.user.findUnique({where: {email}, select: {id: true, name: true}});
    if (!user) return console.log(`No account for ${email}: nothing to delete.`);
    if (!user.name.includes("App Review")) throw new Error(`${email} is not a review account made by this script: not deleted.`);
    await prisma.user.delete({where: {id: user.id}});
    console.log(`Review account ${email} deleted.`);
}

async function main() {
    const args = parseArgs(process.argv.slice(2));
    if (args.remove) return remove(args.email);

    const role = await prisma.role.findUnique({where: {name: args.role}, select: {name: true, permissions: true}});
    if (!role || role.name === "none") throw new Error(`No role named "${args.role}": pass --role with a volunteer role from the Rôles page.`);
    const permissions: string[] = JSON.parse(role.permissions || "[]");
    if (permissions.some(p => p === "admin.sudo" || p.startsWith("management.") || p.startsWith("admin."))) {
        throw new Error(`"${role.name}" can manage Solar: give reviewers an ordinary volunteer role.`);
    }

    const existing = await prisma.user.findUnique({where: {email: args.email}, select: {id: true, name: true}});
    if (existing && !existing.name.includes("App Review")) {
        throw new Error(`${args.email} belongs to a real account: choose another address.`);
    }
    const owner = await prisma.settings.findUnique({where: {key: OWNER_SETTING_KEY}});
    if (existing && owner?.value === existing.id) throw new Error(`${args.email} is the owner's account.`);

    const password = args.password ?? generatePassword();
    const hashed = await hashPassword(password);
    const now = new Date();
    const userId = existing?.id ?? generateRandomString(32);
    // A free username: "app_review", or with a suffix if a member has it
    const taken = await prisma.user.findFirst({where: {username: "app_review", NOT: {id: userId}}, select: {id: true}});
    const username = taken ? `app_review_${generateRandomString(4).toLowerCase()}` : "app_review";

    const standing = {
        name: NAME,
        displayUsername: PSEUDO,
        username,
        emailVerified: true,
        role: role.name,
        banned: false,
        banReason: null,
        banExpires: null,
        // Nothing to send nor to set up before using the app
        documentsStatus: "validated",
        documentsRenewalAt: null,
        onboardedAt: now,
        twoFactorEnabled: false,
        discordSync: false,
        presence: null,
        presenceUntil: null,
        updatedAt: now,
    };

    const documents = await prisma.memberDocument.findMany({where: {active: true}, select: {id: true}});

    await prisma.$transaction([
        existing
            ? prisma.user.update({where: {id: userId}, data: standing})
            : prisma.user.create({data: {id: userId, email: args.email, createdAt: now, ...standing}}),
        // The password: the only way in (no Discord, no passkey)
        prisma.account.deleteMany({where: {userId}}),
        prisma.account.create({
            data: {id: generateRandomString(32), userId, accountId: userId, providerId: "credential", password: hashed, createdAt: now, updatedAt: now},
        }),
        prisma.session.deleteMany({where: {userId}}),
        // Signed: the documents in force and the privacy notice (never asked in the middle of a review)
        prisma.documentAcceptance.deleteMany({where: {userId}}),
        ...documents.map(d => prisma.documentAcceptance.create({data: {userId, documentId: d.id, signatureName: NAME, acceptedAt: now}})),
        prisma.documentAcceptance.create({data: {userId, privacyVersion: VOLUNTEER_PRIVACY_VERSION, signatureName: NAME, acceptedAt: now}}),
    ]);

    console.log("");
    console.log(existing ? "Review account set back, with a new password." : "Review account created.");
    console.log(`  E-mail:   ${args.email}`);
    console.log(`  Password: ${password}`);
    console.log(`  Role:     ${role.name}`);
    console.log("");
    console.log("Give these to the reviewers in App Store Connect (App Review Information > Sign-in required).");
    console.log("The password is shown only now. Delete the account after the review: --delete.");
}

main()
    .catch(e => {
        console.error(e instanceof Error ? e.message : e);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
