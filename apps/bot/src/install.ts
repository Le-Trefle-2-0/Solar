import {ApplicationIntegrationType, InteractionContextType} from 'discord.js';

/**
 * The bot as an application anyone can add to their own Discord account (« Ajouter à mon
 * compte »), not only to Le Trèfle's server: people who are not on the server reach the écoute
 * from the bot's private messages with /ecoute.
 */

export const ECOUTE_COMMAND = 'ecoute';
export const FERMER_COMMAND = 'fermer';

const EVERYWHERE = {
    // On a server the bot is on, and on the account of whoever added it
    integrationTypes: [ApplicationIntegrationType.GuildInstall, ApplicationIntegrationType.UserInstall],
    // On a server, in the bot's private messages, and in other private conversations (the answer
    // is only shown to the person: the écoute itself goes on in the bot's private messages)
    contexts: [InteractionContextType.Guild, InteractionContextType.BotDM, InteractionContextType.PrivateChannel],
};

/** Slash commands, registered globally (every server and every account). */
export const COMMANDS = [
    {
        name: ECOUTE_COMMAND,
        description: 'Ouvrir une écoute anonyme avec un bénévole du Trèfle 2.0',
        ...EVERYWHERE,
    },
    {
        name: FERMER_COMMAND,
        description: 'Fermer ton écoute en cours',
        ...EVERYWHERE,
    },
];

/** Primary Entry Point: the « Lancer » command Discord creates for an application with an Activity. */
const PRIMARY_ENTRY_POINT = 4;

/**
 * Where the Activity may be launched: the bot's private messages only. Launched on a server (or in
 * a conversation with others), Discord posts there that the person opened Le Trèfle.
 */
export const ACTIVITY_CONTEXTS = [InteractionContextType.BotDM];

/**
 * What to send to Discord to replace the application's commands with ours, keeping the Activity's
 * entry point command (Discord refuses a replacement that drops it), restricted to the bot's
 * private messages: neither the App Launcher of a server nor its « Lancer » can open the écoute there.
 */
export function commandsBody(existing: {type?: number}[]): unknown[] {
    const ours = COMMANDS.map(({integrationTypes, contexts, ...rest}) => ({...rest, integration_types: integrationTypes, contexts}));
    const entryPoints = existing.filter(c => c.type === PRIMARY_ENTRY_POINT).map(c => ({...c, contexts: ACTIVITY_CONTEXTS}));
    return [...ours, ...entryPoints];
}

/** Link that adds the application to one's own Discord account. */
export const userInstallUrl = (applicationId: string) =>
    `https://discord.com/oauth2/authorize?${new URLSearchParams({client_id: applicationId, integration_type: '1', scope: 'applications.commands'})}`;

type RawInstallParams = {scopes: string[]; permissions: string};
type InstallConfig = Partial<Record<ApplicationIntegrationType, {oauth2InstallParams: {scopes: readonly string[]; permissions: {bitfield: bigint}} | null}>> | null;

/**
 * The `integration_types_config` that keeps the server installation as it is and adds the
 * installation on an account, or null when the account one is already there.
 */
export function withUserInstall(config: InstallConfig): Record<string, {oauth2_install_params?: RawInstallParams}> | null {
    if (config?.[ApplicationIntegrationType.UserInstall]) return null;
    const raw = (params: {scopes: readonly string[]; permissions: {bitfield: bigint}} | null | undefined) =>
        params ? {oauth2_install_params: {scopes: [...params.scopes], permissions: params.permissions.bitfield.toString()}} : {};
    return {
        [ApplicationIntegrationType.GuildInstall]: raw(config?.[ApplicationIntegrationType.GuildInstall]?.oauth2InstallParams),
        // « Ajouter l'app » on the bot's profile: its commands only, no permission on an account
        [ApplicationIntegrationType.UserInstall]: {oauth2_install_params: {scopes: ['applications.commands'], permissions: '0'}},
    };
}
