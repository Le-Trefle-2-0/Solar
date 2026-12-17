import {ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, type MessageCreateOptions} from 'discord.js';
import {isGifUrl} from './media.js';

/**
 * Everything the bot shows on Discord. Texts, colours, images and button ids are those of the
 * former bot (Letrefle-bot), so nothing changes for the people who come to talk; only typos and
 * the date display were fixed.
 */

export const COLOR = 0x9bd2d2;
export const COLOR_ERROR = 0xcc0000;
export const COLOR_WARNING = 0xd36515;

/** Button ids kept from the former bot: existing messages keep working. */
export const OPEN_TICKET = 'OpenTicket';
export const CLOSE_TICKET = 'CloseTicket';
/** Opens the Discord Activity (Solar's écoute page inside Discord). */
export const OPEN_ACTIVITY = 'OpenActivity';

export const openActivityButton = () => new ButtonBuilder()
    .setCustomId(OPEN_ACTIVITY)
    .setLabel('Ouvrir l\'écoute')
    .setEmoji('🍀')
    .setStyle(ButtonStyle.Primary);

/**
 * Activity: a volunteer answered. Never the message itself: it is read in the Activity, so it is
 * not kept by Discord. Replaced by the next notice, deleted when the écoute ends.
 */
export const activityNotice = (): MessageCreateOptions => ({
    embeds: [embed('💬 | Un bénévole écoutant t\'a répondu. Ouvre l\'écoute pour lire sa réponse.')],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(openActivityButton())],
});

const AVATAR = 'https://cdn.discordapp.com/attachments/757897064754708560/883734125985529866/default-profile-picture-clipart-3.jpg';
const WELCOME_THUMBNAIL = 'https://i.imgur.com/haHDKhq.png';
const OPENING_ANNOUNCEMENT_IMAGE = 'https://i.imgur.com/1ApEpoi.png';

/** `userInstallUrl`: adds the bot to one's own account, known once the bot is signed in. */
export type Links = {helpChannelId: string; siteUrl: string; inviteUrl: string; userInstallUrl?: string};
export type NextOpening = {start: string; end: string} | null;

const unix = (iso: string) => Math.round(new Date(iso).getTime() / 1000);
const embed = (description: string, color = COLOR) => new EmbedBuilder().setColor(color).setDescription(description);

export const openTicketButton = (disabled = false) => new ButtonBuilder()
    .setCustomId(OPEN_TICKET)
    .setLabel('Ouvrir une écoute')
    .setEmoji('👋')
    .setStyle(ButtonStyle.Success)
    .setDisabled(disabled);

const closeTicketButton = () => new ButtonBuilder()
    .setCustomId(CLOSE_TICKET)
    .setLabel('Fermer l\'écoute')
    .setEmoji('⚠️')
    .setStyle(ButtonStyle.Danger);

export const closeTicketRow = () => new ActionRowBuilder<ButtonBuilder>().addComponents(closeTicketButton());

/** When the next permanence starts, as Discord shows it in each person's time zone. */
export function nextOpeningText(next: NextOpening): string {
    if (!next) return 'La prochaine permanence n\'est pas encore programmée.';
    return `La prochaine permanence aura lieu <t:${unix(next.start)}:F> (<t:${unix(next.start)}:R>).`;
}

/**
 * Set in Solar, shown in the opening channel while the permanence takes no new écoute although it
 * was planned to: `paused` (it goes on), in its last minutes (new écoutes stop before `endsAt`, its
 * end), else closed before its planned end.
 */
export type ReceptionNotice = {text: string; paused: boolean; endsAt?: string | null} | null;

const urgent = (links: Links) => `En cas de souci urgent, n'hésite pas à te rendre dans <#${links.helpChannelId}>`;

/**
 * In private messages: people who added the bot to their account may not be on the server, where
 * the help channel is. The 3114 needs nothing.
 */
const urgentDm = (links: Links) => `En cas de souci urgent, le 3114 (prévention du suicide) répond jour et nuit, gratuitement. D'autres supports d'écoute sont listés dans <#${links.helpChannelId}> sur notre serveur.`;

/** Button "Ajouter à mon compte", once the bot knows its link. */
const userInstallButton = (links: Links) => links.userInstallUrl
    ? [new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(links.userInstallUrl).setLabel('Ajouter à mon compte Discord').setEmoji('🍀')]
    : [];

/**
 * Button to the bot's private messages, for an answer given elsewhere: « Ouvrir l'écoute » opens the
 * Activity there. Never a link to the Activity itself here: Discord would launch it in the server's
 * channel, for everyone to see.
 */
const dmButtonRow = (dmUrl: string | null) => dmUrl
    ? [new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(dmUrl).setLabel('Aller aux messages privés').setEmoji('💬'),
    )]
    : [];

/** The message of the opening channel, edited (never reposted) when the permanence opens or closes. */
export function openingMessage(open: boolean, next: NextOpening, links: Links, notice: ReceptionNotice = null) {
    if (!open && notice) {
        const closed = notice.paused ? ''
            : notice.endsAt ? `\n\n🔒 | La permanence se termine à <t:${unix(notice.endsAt)}:t> : plus de nouvelle écoute d'ici là. ${nextOpeningText(next)}`
                : `\n\n🔒 | La permanence a fermé plus tôt que prévu. ${nextOpeningText(next)}`;
        return {
            content: null,
            embeds: [embed(`${notice.text}${closed}\n\n${urgent(links)}`, COLOR_WARNING)],
            components: [],
        };
    }
    if (open) {
        return {
            content: null,
            embeds: [embed('🔓 | La permanence est actuellement ouverte ! Ouvre un salon d\'écoute avec le bouton ci-dessous.')],
            components: [new ActionRowBuilder<ButtonBuilder>().addComponents(openTicketButton(), ...userInstallButton(links))],
        };
    }
    return {
        content: null,
        embeds: [embed(`🔒 | La permanence est actuellement fermée ! ${nextOpeningText(next)}\n\nEn cas de souci urgent, n'hésite pas à te rendre dans <#${links.helpChannelId}>`)],
        components: [],
    };
}

/** Posted in the announcement channel when a permanence opens. */
export const openingAnnouncement = (openingChannelId: string): MessageCreateOptions => ({
    embeds: [new EmbedBuilder().setColor(COLOR).setDescription(`<#${openingChannelId}>`).setImage(OPENING_ANNOUNCEMENT_IMAGE)],
});

/** First private message of an écoute. */
export const welcome = (reference: string, links: Links): MessageCreateOptions => ({
    embeds: [
        new EmbedBuilder()
            .setColor(COLOR)
            .setThumbnail(WELCOME_THUMBNAIL)
            .setDescription('👋 | Bonsoir et bienvenue sur Le Trèfle 2.0\nTa demande d\'écoute a bien été prise en compte. Un bénévole écoutant te répondra sous 20 minutes, passé ce délai, nous t\'invitons à contacter un autre support d\'écoute disponible dans <#' + links.helpChannelId + '> sur notre serveur, ou le 3114, joignable jour et nuit.\n\n🍀 Touche « Ouvrir l\'écoute » pour échanger avec le bénévole : la conversation a lieu sur Le Trèfle, et Discord n\'en garde aucun message.')
            .setFooter({text: `Pour toute réclamation, veuillez fournir l'identifiant unique : ${reference}, correspondant à votre écoute.`}),
    ],
    // The Activity first: from the server's « Ouvrir une écoute », one tap here opens the écoute itself
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(openActivityButton(), closeTicketButton())],
});

/** Sent when other écoutes are already waiting for a volunteer. */
export const busy = (): MessageCreateOptions => ({
    embeds: [embed('Bonsoir,\n\nEn raison d\'une forte affluence, l\'ensemble des bénévoles écoutants sont en écoute. En ce sens il y a de l\'attente. Dès qu\'un bénévole est disponible il prendra en charge ta demande.\n\nMerci pour ta compréhension 🙏', COLOR_WARNING)],
});

/**
 * A volunteer's message, without anything that identifies them. A GIF from Solar's picker (its
 * address alone) is shown as the GIF, not as a link.
 */
export const volunteerMessage = (content: string, reference: string, timestamp: number): MessageCreateOptions => {
    const card = new EmbedBuilder()
        .setColor(COLOR)
        .setAuthor({name: 'Bénévole écoutant', iconURL: AVATAR})
        .setFooter({text: `Écoute ID : ${reference}`})
        .setTimestamp(timestamp);
    if (isGifUrl(content)) card.setImage(content.trim());
    else card.setDescription(content);
    return {embeds: [card]};
};

/** Replies to the person who clicked a button (only they see them). */
export const replies = {
    /** `dmUrl`: asked from somewhere else than the bot's private messages. */
    requestAccepted: (dmUrl: string | null = null) => ({
        embeds: [embed('✅ | Votre demande d\'écoute a bien été prise en compte, veuillez continuer par messages privés : « Ouvrir l\'écoute » y ouvre la conversation.')],
        components: dmButtonRow(dmUrl),
    }),
    alreadyOpen: (dmUrl: string | null = null) => ({
        embeds: [embed('❌ | Il semblerait que vous ayez déjà un salon d\'écoute ouvert ! Veuillez le fermer avant d\'en ouvrir un nouveau.', COLOR_ERROR)],
        components: dmButtonRow(dmUrl),
    }),
    permanenceClosed: (next: NextOpening) => embed(`🔒 | La permanence est actuellement fermée. ${nextOpeningText(next)}`, COLOR_ERROR),
    /** The permanence goes on, but takes no new écoute for now. */
    receptionPaused: () => embed(PAUSED_TEXT, COLOR_WARNING),
    closed: () => embed('✅ | L\'écoute a bien été fermée !'),
    noTicket: () => embed('❌ | Vous n\'avez pas d\'écoute en cours.', COLOR_ERROR),
    /** The Activity could not be opened from the notice. */
    /** Discord could not show the Activity: the écoute never falls back to messages Discord keeps. */
    activityUnavailable: (links: Links) => embed(`⚠️ | L'écoute ne peut pas s'ouvrir ici. Ouvre-la depuis l'application Discord sur ordinateur ou sur téléphone, ou sur notre site : ${links.siteUrl}`, COLOR_WARNING),
    unavailable: () => embed('⚠️ | Le service est momentanément indisponible. Merci de réessayer dans quelques instants.', COLOR_ERROR),
    dmClosed: (links?: Links) => embed(
        '⚠️ | Il semblerait que vos messages privés soient fermés.\n'
        + '⚠️ | Pour les ouvrir uniquement sur le serveur veuillez suivre la procédure :\n\n'
        + '> 🖥️ | Sur ordinateur : faites un clic droit sur le serveur dans la liste, puis rendez-vous dans les Paramètres de confidentialité, et autorisez les messages privés des membres du serveur\n\n'
        + '> 📱 | Sur mobile : affichez la liste des salons, puis tout en haut appuyez sur le nom du serveur, et dans le menu activez l\'option Autoriser les messages privés'
        // Without the server: the bot added to one's account writes in its own private messages
        + (links?.userInstallUrl
            ? `\n\n> 🍀 | Sans passer par le serveur : [ajoutez Le Trèfle à votre compte Discord](${links.userInstallUrl}), puis tapez /ecoute dans ses messages privés`
            : ''),
        COLOR_ERROR,
    ).setFooter({text: 'Si le problème persiste, merci de contacter un membre de l\'association.'}),
};

const PAUSED_TEXT = '⏸️ | Les bénévoles écoutants sont tous occupés : la permanence ne prend pas de nouvelle écoute pour le moment. Merci de réessayer un peu plus tard.';

/** Private messages outside an écoute. */
/**
 * For the people who used to write to the bot directly: what they write here no longer reaches a
 * volunteer, and where the écoute now happens.
 */
const NO_MORE_DMS = '💡 | Du nouveau : les écoutes ne se font plus par messages privés, ton message n\'a donc pas été transmis. L\'écoute s\'ouvre maintenant directement dans Discord, dans un espace du Trèfle dont Discord ne garde aucun message.';

export const dm = {
    closedByUser: () => ({embeds: [embed('🍀 | Votre salon d\'écoute a été fermé. En cas de besoin, n\'hésitez pas à en réouvrir un !')]}),
    closedByVolunteer: () => ({embeds: [embed('🍀 | Votre salon d\'écoute a été fermé par le bénévole écoutant. En cas de besoin, n\'hésitez pas à en réouvrir un !')]}),
    /** Files Solar did not take (#301): the text, and the images that passed, were sent all the same */
    unsupported: () => ({embeds: [embed('⚠️ | Certains fichiers n\'ont pas été transmis : seules les images (JPEG, PNG, WebP ou GIF, 10 Mo au plus, 4 par message) peuvent l\'être. Le reste de ton message a bien été transmis.', COLOR_ERROR)]}),
    notDelivered: () => ({embeds: [embed('⚠️ | Votre message n\'a pas pu être transmis. Merci de le renvoyer dans quelques instants.', COLOR_ERROR)]}),
    /** Written here during an écoute: passed on, but the écoute goes on in the Activity. */
    writeInActivity: (): MessageCreateOptions => ({
        embeds: [embed('🍀 | Ton message a bien été transmis au bénévole. Pour la suite, écris-lui plutôt dans l\'écoute : Discord n\'en garde aucun message, et c\'est là que s\'affichent ses réponses.')],
        components: [new ActionRowBuilder<ButtonBuilder>().addComponents(openActivityButton())],
    }),
    /** Someone writes to the bot without an écoute in progress. */
    noTicket: (open: boolean, next: NextOpening, links: Links, paused = false): MessageCreateOptions => ({
        embeds: [
            new EmbedBuilder()
                .setColor(COLOR)
                .setDescription(open
                    ? `Bienvenue sur Le Trèfle 2.0 !\n\n${NO_MORE_DMS}\n\nTu peux dès maintenant ouvrir une écoute à l'aide du bouton ci-dessous, ou en tapant /ecoute.`
                    : `Bienvenue sur Le Trèfle 2.0 !\n\n${NO_MORE_DMS}\n\n${paused ? PAUSED_TEXT : `🔒 | La permanence est actuellement fermée. ${nextOpeningText(next)}`}\n\n${urgentDm(links)}`),
        ],
        components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
            openTicketButton(!open),
            new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(links.siteUrl).setLabel('Consulter notre site'),
            new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(links.inviteUrl).setLabel('Rejoindre notre serveur discord'),
        )],
    }),
    /** The volunteer proposes a call in an écoute followed in the Activity: joined from there. */
    callInActivity: (): MessageCreateOptions => ({
        embeds: [embed('📞 | Le bénévole écoutant te propose de poursuivre en vocal. Ouvre l\'écoute pour rejoindre l\'appel.')],
        components: [new ActionRowBuilder<ButtonBuilder>().addComponents(openActivityButton())],
    }),
    /** The volunteer moved the écoute to a voice call (link to the Solar voice page). */
    voiceInvite: (url: string, expiresAt: number): MessageCreateOptions => ({
        embeds: [embed(`📞 | Le bénévole écoutant te propose de poursuivre l'écoute en vocal. Le lien est valable jusqu'à <t:${Math.round(expiresAt / 1000)}:t>.`)],
        components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(url).setLabel('Rejoindre l\'appel').setEmoji('🎧'),
        )],
    }),
};
