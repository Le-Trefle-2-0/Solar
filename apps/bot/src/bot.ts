import {filesOf, gifFromEmbeds, looksLikeGifLink} from './media.js';
import {
    ActivityType,
    ChannelType,
    Client,
    DiscordAPIError,
    Events,
    GatewayIntentBits,
    InteractionContextType,
    type Message,
    MessageFlags,
    type MessageReaction,
    type PartialMessageReaction,
    type PartialUser,
    type User,
    Partials,
    PresenceUpdateStatus,
    RESTJSONErrorCodes,
    Routes,
    type ButtonInteraction,
    type ChatInputCommandInteraction,
    type DMChannel,
} from 'discord.js';
import {
    commandsBody,
    ECOUTE_COMMAND,
    FERMER_COMMAND,
    userInstallUrl,
    withUserInstall,
} from './install.js';
import {io} from 'socket.io-client';
import {applyChannels, envChannels, type BotConfig} from './config.js';
import {createSolarApi} from './solar.js';
import {TicketRelay, type DiscordPort, type RoomsPort} from './relay.js';
import {PermanenceWatcher, type PermanenceView} from './permanence.js';
import {CLOSE_TICKET, dm, OPEN_ACTIVITY, OPEN_TICKET, openingAnnouncement, openingMessage, replies} from './texts.js';

/**
 * Discord bot of Le Trèfle 2.0 (#291): people open and follow their écoute in private messages,
 * volunteers answer in Solar. Logs never contain Discord ids nor message contents.
 */

/**
 * One run of the bot with one set of credentials. Returns how to stop it: the bot is stopped
 * and started again when its credentials change in Solar.
 */
export async function startBot(cfg: BotConfig, {readChannels = true}: {readChannels?: boolean} = {}): Promise<() => Promise<void>> {
    const api = createSolarApi(cfg.apiBaseUrl, cfg.apiKey);

    const client = new Client({
        intents: [
            GatewayIntentBits.Guilds,
            GatewayIntentBits.DirectMessages,
            GatewayIntentBits.DirectMessageTyping,
            GatewayIntentBits.DirectMessageReactions,
            // The volunteers' chat bridged with Discord: reading a server channel's messages needs
            // "Message Content", a privileged intent to switch on in Discord's developer portal.
            // Without it, the bot starts again without them (see index.ts)
            ...(readChannels ? [GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent] : []),
        ],
        // Private message channels, their messages and reactions are not cached before their first event
        partials: [Partials.Channel, Partials.Message, Partials.Reaction, Partials.User],
    });

    // ---- Realtime service (Solar) ----
    const socket = io(cfg.wsUrl, {auth: {token: cfg.apiKey}, transports: ['websocket'], reconnectionDelayMax: 30_000});

    const rooms: RoomsPort = {
        listen: (channelId) => {
            if (socket.connected) socket.emit('listen', {id: channelId}, (ok: boolean) => {
                if (!ok) console.warn('[bot] the realtime service refused to follow an écoute');
            });
        },
        leave: (channelId) => {
            if (socket.connected) socket.emit('leave', {id: channelId});
        },
    };

    const UNREACHABLE = new Set<number>([RESTJSONErrorCodes.CannotSendMessagesToThisUser, RESTJSONErrorCodes.UnknownUser]);

    const discord: DiscordPort = {
        async sendDm(userId, payload) {
            try {
                const message = await client.users.send(userId, payload);
                return {sent: message.id};
            } catch (e) {
                if (e instanceof DiscordAPIError && typeof e.code === 'number' && UNREACHABLE.has(e.code)) return 'unreachable';
                throw e;
            }
        },
        async typing(userId) {
            const channel = await client.users.createDM(userId);
            await channel.sendTyping();
        },
        async syncReactions(userId, messageId, emojis) {
            const channel = await client.users.createDM(userId);
            const message = await channel.messages.fetch(messageId);
            const wanted = new Set(emojis);
            const mine = new Set(message.reactions.cache.filter(r => r.me).map(r => r.emoji.name ?? ''));
            for (const emoji of wanted) {
                if (mine.has(emoji)) continue;
                // An emoji Discord does not know is skipped, the others still show
                await message.react(emoji).catch(e => console.warn(`[bot] reaction not shown on Discord: ${(e as Error).message}`));
            }
            for (const reaction of message.reactions.cache.values()) {
                if (reaction.me && !wanted.has(reaction.emoji.name ?? '')) await reaction.users.remove(client.user!.id);
            }
        },
        async editDm(userId, messageId, payload) {
            const channel = await client.users.createDM(userId);
            await channel.messages.edit(messageId, {content: payload.content ?? null, embeds: payload.embeds ?? []}).catch(e => {
                if (!(e instanceof DiscordAPIError && e.code === RESTJSONErrorCodes.UnknownMessage)) throw e;
            });
        },
        async deleteDm(userId, messageId) {
            const channel = await client.users.createDM(userId);
            await channel.messages.delete(messageId).catch(e => {
                if (!(e instanceof DiscordAPIError && e.code === RESTJSONErrorCodes.UnknownMessage)) throw e;
            });
        },
        async clearDm(userId) {
            const channel = await client.users.createDM(userId);
            // The bot can only delete its own messages; the person's ones are theirs to delete
            const recent = await channel.messages.fetch({limit: 100});
            for (const message of recent.values()) {
                if (message.author.id === client.user!.id) await message.delete().catch(() => undefined);
            }
        },
    };

    const relay = new TicketRelay(api, discord, rooms, cfg.links);

    socket.on('connect', () => {
        socket.emit('bot:checkin');
        console.log('[bot] connected to the realtime service');
        // Settings changed while disconnected
        void loadChannels();
        relay.resync().catch(e => console.warn(`[bot] resync failed: ${(e as Error).message}`));
    });
    socket.on('connect_error', (e) => console.warn(`[bot] realtime service unreachable: ${e.message}`));
    socket.on('disconnect', (reason) => console.warn(`[bot] disconnected from the realtime service (${reason})`));

    socket.on('message', (m: {channel?: {id?: string}; author?: {id?: string}}) => {
        if (m?.channel?.id) void relay.onSolarMessage(m.channel.id, m.author?.id);
    });
    // The person moved between the Activity and private messages
    socket.on('discordActivityMode', (e: {channelId?: string; activity?: boolean}) => {
        if (e?.channelId && typeof e.activity === 'boolean') {
            relay.onModeChange(e.channelId, e.activity).catch(err => console.warn(`[bot] mode not applied: ${(err as Error).message}`));
        }
    });
    // An écoute opened in the Activity: followed right away (the bot tells when answers wait)
    socket.on('discordActivityOpened', () => {
        relay.resync().catch(e => console.warn(`[bot] resync failed: ${(e as Error).message}`));
    });
    socket.on('ticketClosed', (e: {channelId?: string; closedBy?: string}) => {
        if (e?.channelId) void relay.onTicketClosed(e.channelId, e.closedBy);
    });
    socket.on('typingIndicator', (e: {id?: string; user?: {id?: string}}) => {
        if (e?.id) void relay.onVolunteerTyping(e.id, e.user?.id);
    });
    // Volunteers' reactions: the bot's reactions on Discord follow them
    // A volunteer edited or deleted a message the person already received (#76)
    socket.on('messageEdit', (e: {discordMessageId?: string; timestamp?: number; content?: string} & {channelId?: string}) => {
        if (e?.channelId) void relay.onSolarMessageChange(e.channelId, e);
    });
    socket.on('messageDelete', (e: {discordMessageId?: string} & {channelId?: string}) => {
        if (e?.channelId) void relay.onSolarMessageChange(e.channelId, {...e, deleted: true});
    });
    socket.on('reactionAdd', (e: {messageID?: number}) => void relay.onSolarReaction(e?.messageID));
    socket.on('reactionRemove', (e: {messageID?: number}) => void relay.onSolarReaction(e?.messageID));
    socket.on('voiceInvite',(e: {channelId?: string; url?: string; expiresAt?: number}) => {
        if (e?.channelId && e.url && e.expiresAt) {
            relay.onVoiceInvite(e.channelId, e.url, e.expiresAt).catch(err => console.warn(`[bot] voice invite not sent: ${(err as Error).message}`));
        }
    });

    // ---- Channels set in Solar ----
    const envIds = envChannels();
    let watching = false;
    /** "Publier un nouveau message" was chosen in Solar. */
    let publishRequested = false;

    /** The Discord channel bridged with Solar's volunteers' chat (null: the bridge is off). */
    let volunteersChannelId: string | null = null;

    /** Reads the channels set in Solar's settings page; applies them right away when they changed. */
    async function loadChannels() {
        try {
            const bridged = await api.volunteersChannel().catch(() => volunteersChannelId);
            if (bridged !== volunteersChannelId) {
                volunteersChannelId = bridged;
                if (bridged && !readChannels) {
                    console.warn('[bot] the volunteers\' chat is bridged, but the bot cannot read server messages: switch on "Message Content Intent" in Discord\'s developer portal');
                } else {
                    console.log(bridged ? '[bot] volunteers\' chat bridged with Discord' : '[bot] volunteers\' chat bridge off');
                }
            }
            const settings = await api.discordSettings();
            const changed = applyChannels(cfg, settings.channels, envIds);
            if (settings.publishOpeningMessage && !publishRequested) {
                publishRequested = true;
                changed.add('openingMessageId');
            }
            if (!changed.size) return;
            console.log(`[bot] Discord settings updated (${[...changed].join(', ')})`);
            if (changed.has('openingChannelId') || changed.has('openingMessageId')) opening = null;
            // Shows the opening message and presence again with the new settings
            if (watching) await watcher.tick(true);
        } catch (e) {
            console.warn(`[bot] Discord settings not read from Solar, keeping the current ones: ${(e as Error).message}`);
        }
    }

    socket.on('botSettings', () => void loadChannels());
    // Reception paused or resumed, the permanence closed early, the information message or the
    // cutoff before the end changed
    socket.on('permanenceUpdate', () => {
        if (watching) void watcher.tick();
    });

    // ---- Opening message and permanence ----
    let opening: Message | null = null;

    /** The opening channel's message: the configured one, else the bot's last one, else a new one. */
    async function openingMessageRef(channelId: string): Promise<Message> {
        if (opening) return opening;
        const channel = await client.channels.fetch(channelId);
        if (!channel || (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)) {
            throw new Error('the opening channel is not a text channel');
        }
        const me = client.user!.id;
        if (publishRequested) {
            // A new message, which becomes the one Solar knows
            opening = await channel.send({content: '…'});
            await api.reportOpeningMessage(opening.id);
            cfg.openingMessageId = opening.id;
            publishRequested = false;
            console.log('[bot] new opening message posted');
            return opening;
        }
        if (cfg.openingMessageId) {
            const message = await channel.messages.fetch(cfg.openingMessageId).catch(() => null);
            if (message?.author.id === me) return (opening = message);
            // Only its author may edit a message: a message of another application is left as is
            console.warn('[bot] the opening message is not a message of this bot in that channel: using another one');
        }
        const recent = await channel.messages.fetch({limit: 20});
        const own = recent.find(m => m.author.id === me && m.embeds.length > 0);
        if (own) return (opening = own);
        opening = await channel.send({content: '…'});
        await api.reportOpeningMessage(opening.id).catch(() => undefined);
        console.log('[bot] opening message posted');
        return opening;
    }

    async function applyPermanence(view: PermanenceView, {opened}: {opened: boolean}) {
        if (cfg.openingChannelId) {
            const message = await openingMessageRef(cfg.openingChannelId);
            await message.edit(openingMessage(view.open, view.next, cfg.links, view.notice ? {text: view.notice, paused: view.paused, endsAt: view.endsAt} : null));
        } else {
            console.warn('[bot] no opening channel: set it in Solar, Paramètres > Bot Discord');
        }

        client.user?.setPresence({
            status: view.open ? PresenceUpdateStatus.Online : view.paused ? PresenceUpdateStatus.Idle : PresenceUpdateStatus.DoNotDisturb,
            activities: [{name: view.open ? 'la permanence ouverte !' : view.paused ? 'la permanence en pause' : 'la permanence fermée !', type: ActivityType.Watching}],
        });

        // Voice calls happen in Solar (link sent in private messages): no Discord voice channel to open
        if (opened && cfg.announceChannelId && cfg.openingChannelId) {
            const guild = await client.guilds.fetch(cfg.guildId);
            const announce = await guild.channels.fetch(cfg.announceChannelId).catch(() => null);
            if (announce?.isSendable()) await announce.send(openingAnnouncement(cfg.openingChannelId));
        }
    }

    const watcher = new PermanenceWatcher(api, applyPermanence);

    /**
     * A GIF link from Discord's picker gets its embed (with the GIF) a moment after the message:
     * read again once, shortly after, when it has none yet.
     */
    async function withEmbeds(message: Message): Promise<Message> {
        if (message.embeds.length || !looksLikeGifLink(message.content)) return message;
        await new Promise(r => setTimeout(r, 1500));
        return message.fetch(true).catch(() => message);
    }

    /**
     * A server message as Solar shows it: mentions of people as "@name", a GIF of Discord's picker
     * as the GIF itself (its files go apart: Solar copies the images).
     */
    function volunteersText(message: Message): string {
        const gif = gifFromEmbeds(message.content, message.embeds);
        if (gif) return gif;
        let text = message.content.replace(/<@!?(\d{15,22})>/g, (_, id: string) => {
            const member = message.mentions.members?.get(id);
            const user = message.mentions.users.get(id);
            return `@${member?.displayName || user?.globalName || user?.username || 'membre'}`;
        });
        // Discord channels mentioned: their name (Solar has no link to them)
        text = text.replace(/<#(\d{15,22})>/g, (_, id: string) => {
            const channel = message.guild?.channels.cache.get(id);
            return `#${channel && 'name' in channel ? channel.name : 'salon'}`;
        });
        return text.slice(0, 2000).trim();
    }

    // ---- Discord events ----
    /**
     * /ecoute and /fermer everywhere, and the application installable on anyone's account: people
     * who are not on the server open their écoute from the bot's private messages. Failing here
     * only costs the commands, the buttons keep working.
     */
    async function setUpApplication() {
        const application = client.application!;
        try {
            const existing = await client.rest.get(Routes.applicationCommands(application.id)) as {type?: number}[];
            await client.rest.put(Routes.applicationCommands(application.id), {body: commandsBody(existing)});
        } catch (e) {
            console.warn(`[bot] slash commands not registered: ${(e as Error).message}`);
        }
        try {
            const config = withUserInstall((await application.fetch()).integrationTypesConfig);
            if (config) {
                await client.rest.patch(Routes.currentApplication(), {body: {integration_types_config: config}});
                console.log('[bot] the application can now be added to a Discord account');
            }
        } catch (e) {
            console.warn(`[bot] installation on a Discord account not switched on (Discord's developer portal, Installation > User Install): ${(e as Error).message}`);
        }
        cfg.links.userInstallUrl = userInstallUrl(application.id);
    }

    // ---- Health (#305): Solar hears every minute whether the bot is connected to Discord, and at
    // once when that changes; silent or away from Discord three minutes, its admins are e-mailed
    let discordState: 'ready' | 'reconnecting' = 'reconnecting';
    const reportHealth = () => void api.reportHealth(discordState, client.ws.ping >= 0 ? client.ws.ping : null)
        .catch(e => console.warn(`[bot] health not reported: ${(e as Error).message}`));
    const setDiscordState = (state: typeof discordState, why: string) => {
        if (state === discordState) return;
        discordState = state;
        console[state === 'ready' ? 'log' : 'warn'](`[bot] Discord ${state === 'ready' ? 'connected' : 'connection lost'} (${why})`);
        reportHealth();
    };
    setInterval(reportHealth, 60_000).unref();
    client.on(Events.ShardReady, () => setDiscordState('ready', 'ready'));
    client.on(Events.ShardResume, () => setDiscordState('ready', 'resumed'));
    client.on(Events.ShardDisconnect, (event) => setDiscordState('reconnecting', `closed ${event.code}`));
    client.on(Events.ShardReconnecting, () => setDiscordState('reconnecting', 'reconnecting'));
    client.on(Events.ShardError, (error) => console.warn(`[bot] Discord connection error: ${error.message}`));
    client.on(Events.Invalidated, () => {
        // The session cannot go on (token revoked…): pm2 starts the bot again, with the token Solar gives
        console.error('[bot] Discord session invalidated: restarting');
        void api.reportHealth('reconnecting', null).finally(() => process.exit(1));
    });

    client.once(Events.ClientReady, (ready) => {
        console.log(`[bot] signed in to Discord as ${ready.user.tag}`);
        setDiscordState('ready', 'signed in');
        // First: the opening message shows the link to add the bot to one's account
        void setUpApplication().then(loadChannels).finally(() => {
            watching = true;
            watcher.start();
        });
    });

    /** The bot's private conversation with this person, to send them there from elsewhere. */
    async function dmLink(userId: string): Promise<string | null> {
        const channel = await client.users.createDM(userId).catch(() => null);
        return channel ? `https://discord.com/channels/@me/${channel.id}` : null;
    }

    /** "Ouvrir une écoute" or /ecoute. */
    async function openFrom(interaction: ButtonInteraction | ChatInputCommandInteraction) {
        const outcome = await relay.open(interaction.user.id);
        if (outcome.kind === 'opened' || outcome.kind === 'already_open') {
            // Already in the bot's private messages: no need for a link to them
            const link = interaction.channel?.type === ChannelType.DM ? null : await dmLink(interaction.user.id);
            await interaction.editReply(outcome.kind === 'opened' ? replies.requestAccepted(link) : replies.alreadyOpen(link));
            return;
        }
        const reply = outcome.kind === 'permanence_closed'
            ? (outcome.paused ? replies.receptionPaused() : replies.permanenceClosed(outcome.nextOpening))
            : replies.dmClosed(cfg.links);
        await interaction.editReply({embeds: [reply]});
    }

    /** "Fermer l'écoute" or /fermer. */
    async function closeFrom(interaction: ButtonInteraction | ChatInputCommandInteraction) {
        if (!await relay.closeByUser(interaction.user.id)) {
            await interaction.editReply({embeds: [replies.noTicket()]});
            return;
        }
        await interaction.editReply({embeds: [replies.closed()]});
        await discord.sendDm(interaction.user.id, dm.closedByUser()).catch(() => undefined);
        // The button of a closed écoute no longer does anything
        if (interaction.isButton()) await interaction.message.edit({components: []}).catch(() => undefined);
    }

    /**
     * Opens the Activity (Solar's écoute page inside Discord) as the answer to the interaction.
     * False when Discord refuses (Activities not switched on for the application, a client that
     * cannot show them): the caller falls back to private messages.
     */
    async function launchActivity(interaction: ButtonInteraction | ChatInputCommandInteraction): Promise<boolean> {
        try {
            await interaction.launchActivity();
            return true;
        } catch (e) {
            console.warn(`[bot] Activity not launched, private messages instead: ${(e as Error).message}`);
            return false;
        }
    }

    client.on(Events.InteractionCreate, async (interaction) => {
        // The écoute only happens in the Activity (Solar's page inside Discord), never in messages that
        // Discord keeps. /ecoute, « Ouvrir l'écoute » and « Ouvrir une écoute » open it, in the bot's
        // private messages only: launched on a server or in a conversation with others, Discord shows
        // there that the person opened Le Trèfle. From the server, « Ouvrir une écoute » opens the
        // écoute and sends the person to the bot's private messages, where « Ouvrir l'écoute » waits
        const opensEcoute = (interaction.isButton() && (interaction.customId === OPEN_ACTIVITY || interaction.customId === OPEN_TICKET))
            || (interaction.isChatInputCommand() && interaction.commandName === ECOUTE_COMMAND);
        if (opensEcoute && interaction.context === InteractionContextType.BotDM) {
            if (await launchActivity(interaction)) return;
            // A Discord that cannot show the Activity: never the écoute in messages instead
            await interaction.reply({embeds: [replies.activityUnavailable(cfg.links)], flags: MessageFlags.Ephemeral}).catch(() => undefined);
            return;
        }
        if (interaction.isButton() && interaction.customId === OPEN_ACTIVITY) {
            await interaction.reply({embeds: [replies.activityUnavailable(cfg.links)], flags: MessageFlags.Ephemeral}).catch(() => undefined);
            return;
        }
        const action = interaction.isButton()
            ? (interaction.customId === OPEN_TICKET ? openFrom : interaction.customId === CLOSE_TICKET ? closeFrom : null)
            : interaction.isChatInputCommand()
                ? (interaction.commandName === ECOUTE_COMMAND ? openFrom : interaction.commandName === FERMER_COMMAND ? closeFrom : null)
                : null;
        if (!action || !(interaction.isButton() || interaction.isChatInputCommand())) return;
        const name = interaction.isButton() ? interaction.customId : `/${interaction.commandName}`;
        try {
            // Only the person sees the answer, wherever they asked (a server, another conversation)
            await interaction.deferReply({flags: MessageFlags.Ephemeral});
            await action(interaction);
        } catch (e) {
            console.error(`[bot] ${name} failed: ${(e as Error).message}`);
            await interaction.editReply({embeds: [replies.unavailable()]}).catch(() => undefined);
        }
    });

    /** People writing outside an écoute get the welcome message, at most every 10 minutes. */
    const welcomed = new Map<string, number>();
    /** People writing in private messages during their écoute are sent to the Activity, at most every 10 minutes. */
    const nudged = new Map<string, number>();

    /** Drops the entries older than `windowMs`: these maps would otherwise keep every user for good. */
    const prune = (map: Map<string, number>, windowMs: number) => {
        if (map.size < 500) return;
        const now = Date.now();
        for (const [key, at] of map) if (now - at >= windowMs) map.delete(key);
    };

    client.on(Events.MessageCreate, async (message) => {
        // The volunteers' chat bridged with Discord: what people write there goes to Solar. Not
        // the webhook's own messages (they come from Solar), nor other bots
        if (volunteersChannelId && message.channelId === volunteersChannelId) {
            if (message.webhookId || message.author.bot || message.system) return;
            const full = await withEmbeds(message);
            const text = volunteersText(full);
            const files = filesOf(full);
            if (!text && !files.length) return;
            try {
                await api.postVolunteersMessage({
                    discordMessageId: message.id,
                    discordUserId: message.author.id,
                    name: (message.member?.displayName || message.author.globalName || message.author.username).slice(0, 80),
                    avatarUrl: (message.member ?? message.author).displayAvatarURL({extension: 'webp', size: 128}),
                    content: text,
                    replyToDiscordId: message.reference?.messageId ?? null,
                    ...(files.length ? {attachments: files} : {}),
                });
            } catch (e) {
                console.warn(`[bot] volunteers' chat message not sent to Solar: ${(e as Error).message}`);
            }
            return;
        }
        if (message.author.bot || message.channel.type !== ChannelType.DM) return;
        try {
            const full = await withEmbeds(message);
            const outcome = await relay.onUserMessage(message.author.id, {
                id: message.id,
                // A GIF of Discord's picker: the GIF itself, which Solar shows
                content: gifFromEmbeds(full.content, full.embeds) ?? full.content,
                // Pictures and stickers; a Lottie sticker alone gives nothing, and the user is told
                files: filesOf(full),
                // Discord "Répondre": shown as a reply in Solar
                replyTo: message.reference?.messageId ?? null,
            });
            if (outcome === 'unsupported') await message.reply(dm.unsupported());
            // Passed on to the volunteer all the same (nothing written is lost), but the écoute goes on
            // in the Activity, where Discord keeps nothing: said at most every 10 minutes
            if (outcome === 'relayed') {
                const last = nudged.get(message.author.id) ?? 0;
                if (Date.now() - last >= 10 * 60_000) {
                    prune(nudged, 10 * 60_000);
                    nudged.set(message.author.id, Date.now());
                    await message.channel.send(dm.writeInActivity());
                }
            }
            if (outcome === 'no_ticket') {
                const last = welcomed.get(message.author.id) ?? 0;
                if (Date.now() - last < 10 * 60_000) return;
                prune(welcomed, 10 * 60_000);
                welcomed.set(message.author.id, Date.now());
                const view = watcher.view;
                await message.channel.send(dm.noTicket(!!view?.open, view?.next ?? null, cfg.links, !!view?.paused));
            }
        } catch (e) {
            console.error(`[bot] private message not relayed: ${(e as Error).message}`);
            await message.reply(dm.notDelivered()).catch(() => undefined);
        }
    });

    /** The user's reactions in their private messages, shown in Solar. Server emojis do not exist there. */
    async function onDiscordReaction(
        reaction: MessageReaction | PartialMessageReaction,
        user: User | PartialUser,
        added: boolean,
    ) {
        // Only users with an écoute in progress: nobody else makes the bot call Discord
        if (user.bot || !relay.ticketOf(user.id)) return;
        try {
            const full = reaction.partial ? await reaction.fetch() : reaction;
            if (full.message.channel.type !== ChannelType.DM || full.emoji.id || !full.emoji.name) return;
            await relay.onUserReaction(user.id, full.message.id, full.emoji.name, added);
        } catch (e) {
            console.warn(`[bot] reaction not relayed: ${(e as Error).message}`);
        }
    }

    /** The person edited or deleted one of their private messages: Solar follows (#76). */
    client.on(Events.MessageUpdate, async (_old, message) => {
        // The volunteers' chat bridged with Discord: written there, edited there (not the webhook's)
        if (volunteersChannelId && message.channelId === volunteersChannelId) {
            try {
                const full = message.partial ? await message.fetch() : message;
                if (full.webhookId || full.author.bot || full.system) return;
                const text = volunteersText(full);
                if (text) await api.volunteersMessageChanged(full.id, {content: text});
            } catch (e) {
                console.warn(`[bot] volunteers' chat edit not sent to Solar: ${(e as Error).message}`);
            }
            return;
        }
        if (message.channel.type !== ChannelType.DM) return;
        try {
            const full = message.partial ? await message.fetch() : message;
            if (full.author.bot || !relay.ticketOf(full.author.id)) return;
            await relay.onUserMessageChange(full.author.id, full.id, {content: full.content});
        } catch (e) {
            console.warn(`[bot] edit not relayed: ${(e as Error).message}`);
        }
    });
    client.on(Events.MessageDelete, async (message) => {
        if (volunteersChannelId && message.channelId === volunteersChannelId) {
            await api.volunteersMessageChanged(message.id, 'deleted')
                .catch(e => console.warn(`[bot] volunteers' chat deletion not sent to Solar: ${(e as Error).message}`));
            return;
        }
        if (message.channel.type !== ChannelType.DM) return;
        // Not cached: the conversation's other side is the person
        const userId = message.author?.id ?? (message.channel as DMChannel).recipientId;
        if (!userId || message.author?.bot || userId === client.user?.id) return;
        await relay.onUserMessageChange(userId, message.id, 'deleted').catch(e => console.warn(`[bot] deletion not relayed: ${(e as Error).message}`));
    });

    client.on(Events.MessageReactionAdd, (reaction, user) => void onDiscordReaction(reaction, user, true));
    client.on(Events.MessageReactionRemove, (reaction, user) => void onDiscordReaction(reaction, user, false));

    /** The user is typing: shown in Solar, at most every 5 seconds. */
    const typingSent = new Map<string, number>();

    client.on(Events.TypingStart, (typing) => {
        if (typing.user.bot || typing.channel.type !== ChannelType.DM) return;
        const channelId = relay.userTyping(typing.user.id);
        if (!channelId || !socket.connected) return;
        if (Date.now() - (typingSent.get(channelId) ?? 0) < 5_000) return;
        prune(typingSent, 5_000);
        typingSent.set(channelId, Date.now());
        socket.emit('typing', {id: channelId});
    });

    // Safety net: anything missed (lost event, Discord hiccup) is caught up within a minute
    const resyncTimer = setInterval(() => {
        if (socket.connected) relay.resync().catch(e => console.warn(`[bot] resync failed: ${(e as Error).message}`));
    }, 60_000);

    async function stop() {
        clearInterval(resyncTimer);
        watcher.stop();
        socket.close();
        await client.destroy();
    }

    try {
        await client.login(cfg.discordToken);
    } catch (e) {
        await stop();
        throw e;
    }
    return stop;
}
