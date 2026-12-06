import type {FastifyInstance} from 'fastify';
import {registerUsersRoutes} from './users.js';
import {registerMessagesRoutes} from './messages.js';
import {registerChannelsRoutes} from './channels.js';
import {registerChannelPurgeRoutes} from './channelPurge.js';
import {registerTicketsRoutes} from './tickets.js';
import {registerKeysRoutes} from './keys.js';
import {registerMessageRoutes} from './message.js';
import {registerReactionsRoutes} from './reactions.js';
import {registerEventsRoutes} from './events.js';
import {registerAdminRoutes} from './admin.js';
import {registerImageRoutes} from './image.js';
import {registerBotRoutes} from './bot.js';
import {registerWidgetRoutes} from './widget.js';
import {registerWsRoutes} from './ws.js';
import {registerAuthRoutes} from './auth.js';
import {registerNewslettersRoutes} from './newsletters.js';
import {registerInternalRoutes} from './internal.js';
import {registerVoiceRoutes} from './voice.js';
import {registerInternalVoiceRoutes} from './internalVoice.js';
import {registerDirectCallRoutes} from './directCall.js';
import {registerBotBridgeRoutes} from './botBridge.js';
import {registerTicketInfoRoutes} from './ticketInfo.js';
import {registerPresenceRoutes} from './presence.js';
import {registerEngagementRoutes} from './engagement.js';
import {registerSpectateRoutes} from './spectate.js';
import {registerReceptionRoutes} from './reception.js';
import {registerLiveActivityRoutes} from './liveActivity.js';
import {registerNotificationsRoutes} from './notifications.js';

import {registerProfileSyncRoutes} from './profileSync.js';
import {registerPermanenceBoardRoutes} from './permanenceBoard.js';
import {registerVolunteersBridgeRoutes} from './volunteersBridge.js';
export async function registerV1Routes(app: FastifyInstance) {
    // GET /v1/users/:id: no part of Solar calls it. Only with API_USER_PROFILE_ROUTE=true
    if (process.env.API_USER_PROFILE_ROUTE === 'true') await registerUsersRoutes(app);
    await registerMessagesRoutes(app);
    await registerChannelsRoutes(app);
    await registerChannelPurgeRoutes(app);
    await registerTicketsRoutes(app);
    await registerKeysRoutes(app);
    await registerMessageRoutes(app);
    await registerReactionsRoutes(app);
    await registerEventsRoutes(app);
    await registerAdminRoutes(app);
    await registerImageRoutes(app);
    await registerBotRoutes(app);
    await registerWidgetRoutes(app);
    // POST /v1/ws/guest: the widget gets its realtime credentials from /v1/widget/session and
    // never calls it. Only with API_WS_GUEST_ROUTE=true
    if (process.env.API_WS_GUEST_ROUTE === 'true') await registerWsRoutes(app);
    await registerAuthRoutes(app);
    await registerNewslettersRoutes(app);
    await registerInternalRoutes(app);
    await registerVoiceRoutes(app);
    await registerInternalVoiceRoutes(app);
    await registerDirectCallRoutes(app);
    await registerBotBridgeRoutes(app);
    await registerTicketInfoRoutes(app);
    await registerPresenceRoutes(app);
    await registerEngagementRoutes(app);
    await registerSpectateRoutes(app);
    await registerReceptionRoutes(app);
    await registerLiveActivityRoutes(app);
    await registerNotificationsRoutes(app);
    await registerProfileSyncRoutes(app);
    await registerVolunteersBridgeRoutes(app);
    await registerPermanenceBoardRoutes(app);
}
