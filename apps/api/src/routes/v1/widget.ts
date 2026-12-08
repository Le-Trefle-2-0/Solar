import type {FastifyInstance} from 'fastify';
import {prisma} from '../../prisma.js';
import crypto from 'crypto';
import {broadcast} from '../../lib/broadcast.js';
import {pseudonymize} from '../../lib/pseudonym.js';
import {signWidgetSession, verifyWidgetSession} from '../../lib/widgetSession.js';
import {neutralizeHtml} from '../../lib/sanitize.js';
import {createChallenge, verifyPow} from '../../lib/pow.js';
import {limitPerMinute} from '../../lib/rateLimit.js';
import {getPermanenceStatus} from '../../lib/permanenceStatus.js';
import {endVoiceCall} from '../../lib/voiceControl.js';
import {isTicketWritable} from '../../lib/ticketWrites.js';
import {isSameSiteRequest} from '../../lib/requestOrigin.js';
import {isWidgetEnabled, isWidgetRoute, widgetOffResponse} from '../../lib/widgetSwitch.js';
import {pushTicketMessage, pushTicketOpened} from '../../lib/push.js';
import {MAX_WAITING_WEB_ECOUTES, takeOpening} from '../../lib/widgetOpenLimit.js';

const WIDGET_COOKIES = ['widget_channel', 'widget_uid', 'widget_exp', 'widget_sig', 'widget_public'];

/**
 * The visitor's session cookies travel only over HTTPS whenever the site is served over HTTPS,
 * even when the API was started without NODE_ENV=production (npm run start:all, pm2).
 */
const secureCookies = () => process.env.NODE_ENV === 'production'
    || [process.env.BETTER_AUTH_URL, process.env.NEXT_PUBLIC_APP_URL].some(url => url?.startsWith('https://'));

function setWidgetCookie(reply: any, name: string, value: string, maxAgeSec = 60 * 60 * 24) {
    reply.setCookie(name, value, {
        path: '/',
        maxAge: maxAgeSec,
        sameSite: 'lax',
        secure: secureCookies(),
        httpOnly: true, // The client gets its WS credentials from the response body
    });
}

function clearWidgetCookies(reply: any) {
    WIDGET_COOKIES.forEach(name => {
        reply.setCookie(name, '', {
            path: '/',
            maxAge: 0,
            sameSite: 'lax',
            secure: secureCookies(),
        });
    });
}

/**
 * The path the router matched (its pattern), or for a path no route has (a route registered
 * elsewhere, or none) the path as the router reads it: decoded, without its query.
 */
function matchedRoute(req: {routeOptions: {url?: string}; url: string}): string {
    if (req.routeOptions.url) return req.routeOptions.url;
    const path = req.url.split('?')[0].replace(/^[a-z]+:\/\/[^/]*/i, '');
    try {
        return decodeURI(path);
    } catch {
        return path;
    }
}

export type WidgetDeps = {widgetEnabled: () => Promise<boolean>};

export async function registerWidgetRoutes(app: FastifyInstance, deps: WidgetDeps = {widgetEnabled: isWidgetEnabled}) {
    // Starting, closing or writing in a visitor's écoute: only from our own pages (#271)
    // Both hooks decide on the route the router matched, never the raw URL: the router decodes the
    // path first, so /v1/%77idget/session reaches the widget's handlers while not starting with /v1/widget/
    app.addHook('preHandler', async (req, reply) => {
        const route = matchedRoute(req);
        const widgetWrite = req.method === 'POST' && (route.startsWith('/v1/widget/') || route.startsWith('/v1/messages/widget/'));
        if (widgetWrite && !isSameSiteRequest(req.headers.origin)) {
            return reply.status(403).send({success: false, error: 'forbidden_origin'});
        }
    });

    // The widget switched off in the settings: every visitor route refuses, not only the display
    app.addHook('onRequest', async (req, reply) => {
        const route = matchedRoute(req);
        if (!isWidgetRoute(route) || await deps.widgetEnabled()) return;
        const {status, body} = widgetOffResponse(route);
        return reply.status(status).send(body);
    });

    app.get('/v1/widget/challenge', limitPerMinute(20), async () => createChallenge());

    // Is the listening service open right now (a permanence is running), and when does it reopen?
    app.get('/v1/widget/availability', limitPerMinute(60), async () => getPermanenceStatus());

    app.post('/v1/widget/session', limitPerMinute(20), async (req, reply) => {
        try {
            const visitorName = "utilisateur";
            const body = (req.body ?? {}) as { name?: string, forceNew?: boolean, pow?: unknown };
            const forceNew = body.forceNew === true;

            // Resume only a validly signed session: cookie values are never re-signed unverified.
            const existing = forceNew ? null : verifyWidgetSession(req.cookies);
            if (!existing) clearWidgetCookies(reply);

            let channelId = existing?.channelId ?? '';
            let uid = existing?.uid ?? '';

            if (channelId) {
                const ticket = await prisma.ticket.findUnique({where: {channelId}});
                if (!ticket) {
                    clearWidgetCookies(reply);
                    // Instead of failing, we will just proceed to create a new one below by clearing channelId
                    channelId = '';
                    uid = '';
                } else {
                    // Valid existing ticket session, return immediately to avoid re-broadcasting updateRequest
                    const {exp, sig} = existing!;
                    return reply.send({
                        success: true,
                        channelId,
                        ticketId: ticket.id,
                        credentials: {channelId, uid, exp, sig},
                        status: ticket.statusName
                    });
                }
            }

            // Resuming a session is free; opening a new ticket requires a proof of work, checked
            // first so unverified requests never reach the database.
            if (!verifyPow(body.pow)) return reply.status(403).send({success: false, error: 'pow_required'});

            // New écoutes only while a permanence is running (an open écoute can still be resumed above)
            const availability = await getPermanenceStatus();
            if (!availability.open) {
                return reply.status(403).send({success: false, error: 'permanence_closed', nextOpening: availability.nextOpening, ...(availability.paused ? {paused: true} : {})});
            }

            // A few new écoutes an hour per address, and a waiting queue of bounded length (lib/widgetOpenLimit.ts)
            const waiting = await prisma.ticket.count({where: {source: 'web', statusName: 'waiting'}});
            if (waiting >= MAX_WAITING_WEB_ECOUTES || !takeOpening(req.ip)) {
                return reply.status(429).send({success: false, error: 'too_many_ecoutes'});
            }

            const syntheticId = `web:${crypto.randomUUID()}`;
            const ua = req.headers['user-agent'] || 'unknown';

            const status = await prisma.ticketStatus.findUnique({where: {name: 'waiting'}});
            if (!status) return reply.status(500).send({success: false, error: 'status_missing'});

            const ticket = await prisma.ticket.create({
                data: {
                    discordUserID: syntheticId,
                    source: 'web',
                    metadata: {userAgent: ua, visitorName},
                    createdAt: new Date(),
                    updatedAt: new Date(),
                    statusName: status.name,
                    statusLabel: status.label,
                },
            });

            let channelName = String(ticket.id).padStart(5, '0');
            channelName = 'Ticket-' + channelName;
            const channel = await prisma.channel.create({data: {name: channelName}});

            const updatedTicket = await prisma.ticket.update({
                where: {id: ticket.id},
                data: {
                    updatedAt: new Date(),
                    channelName: channel.name,
                    channelId: channel.id,
                },
            });

            channelId = updatedTicket.channelId!;
            // Ensure cookies are set for the new session immediately
            const now = Date.now();
            const exp = now + 24 * 60 * 60 * 1000;
            if (!uid) uid = `guest_${crypto.randomUUID()}`;
            const sig = signWidgetSession(channelId, uid, exp);

            setWidgetCookie(reply, 'widget_channel', channelId);
            setWidgetCookie(reply, 'widget_uid', uid);
            setWidgetCookie(reply, 'widget_exp', String(exp));
            setWidgetCookie(reply, 'widget_sig', sig);
            setWidgetCookie(reply, 'widget_public', '1');

            await broadcast(null, 'updateRequest', {channelId});
            // A new écoute waits for a volunteer: the desktop app tells those who may assign it
            await broadcast(null, 'ticketOpened', {ticketId: updatedTicket.id, channelId});
            pushTicketOpened(updatedTicket.id, channelId);

            return reply.send({
                success: true,
                channelId,
                ticketId: ticket.id,
                credentials: {channelId, uid, exp, sig}
            });
        } catch (e) {
            console.error('[widget] session error:', e);
            return reply.status(500).send({success: false, error: 'internal_error'});
        }
    });

    // Ticket id and status for the visitor's own session (cookie-bound), nothing else.
    app.get('/v1/widget/status', async (req, reply) => {
        try {
            const session = verifyWidgetSession(req.cookies);
            if (!session) return reply.status(401).send({success: false, error: 'no_active_session'});
            const {channelId} = session;

            const ticket = await prisma.ticket.findUnique({
                where: {channelId},
                select: {id: true, statusName: true, voice: true},
            });
            if (!ticket) return reply.status(404).send({success: false, error: 'ticket_not_found'});

            return reply.send({success: true, ticket});
        } catch (e) {
            console.error('[widget] status error:', e);
            return reply.status(500).send({success: false, error: 'internal_error'});
        }
    });

    app.post('/v1/widget/close', limitPerMinute(10), async (req, reply) => {
        try {
            const session = verifyWidgetSession(req.cookies);
            if (!session) return reply.status(401).send({success: false, error: 'no_active_session'});
            const {channelId} = session;

            const ticket = await prisma.ticket.findUnique({where: {channelId}});
            if (!ticket) return reply.status(404).send({success: false, error: 'ticket_not_found'});

            if (ticket.statusName === 'closed' || ticket.statusName === 'commented') {
                clearWidgetCookies(reply);
                return reply.send({success: true, status: ticket.statusName});
            }

            // Perform closure logic
            const status = await prisma.ticketStatus.findUnique({where: {name: 'closed'}});
            if (!status) return reply.status(500).send({success: false, error: 'status_missing'});

            const updated = await prisma.ticket.update({
                where: {id: ticket.id},
                include: {status: true},
                data: {
                    statusName: status.name,
                    statusLabel: status.label,
                    // Anonymize the ticket on close to prevent linkage on reopen
                    discordUserID: pseudonymize(ticket.discordUserID),
                },
            });

            // Broadcast status update
            // A closed écoute has no call any more
            await endVoiceCall(channelId);
            await broadcast(channelId, 'ticketStatusUpdate', {
                channelId,
                statusId: status.id,
                statusName: status.name
            });
            await broadcast(null, 'updateRequest', {channelId});

            // We do NOT clear cookies here anymore, so the user can still read the chat until they clear it.
            // Only the status: never the ticket's internal fields (#271)
            return reply.send({success: true, status: updated.statusName});
        } catch (e) {
            console.error('[widget] close error:', e);
            return reply.status(500).send({success: false, error: 'internal_error'});
        }
    });

    app.get('/v1/messages/widget/:channelId', async (req, reply) => {
        try {
            const {channelId} = req.params as { channelId: string };

            if (verifyWidgetSession(req.cookies)?.channelId !== channelId) {
                return reply.status(401).send({success: false, error: 'unauthorized'});
            }

            const {limit: limitStr, before: beforeStr} = req.query as any;
            const limit = Math.max(1, Math.min(100, limitStr ? parseInt(String(limitStr), 10) : 60));
            const before = beforeStr ? new Date(parseInt(String(beforeStr), 10)) : undefined;

            // Team notes of the écoute are never shown to the visitor
            const where: any = before ? {channelId, internal: false, createdAt: {lt: before}} : {channelId, internal: false};

            const raw = await prisma.message.findMany({
                where,
                orderBy: {createdAt: 'desc'},
                take: limit,
            });

            const out: any[] = [];
            for (const msg of raw) {
                const contentBuffer: any = (msg as any).content as any;
                const content = Buffer.isBuffer(contentBuffer)
                    ? contentBuffer.toString('utf8')
                    : Buffer.from(new Uint8Array(Object.values(contentBuffer ?? {}))).toString('utf8');

                let author;
                if (!msg.userId) {
                    author = {
                        id: 'guest',
                        image: null,
                        name: 'Utilisateur',
                        role: null,
                    };
                } else if (msg.userId.startsWith('guest_')) {
                    author = {
                        id: msg.userId,
                        image: null,
                        name: 'Utilisateur',
                        role: null,
                    };
                } else {
                    // The same alias as the realtime messages (apps/ws visitorView.ts): no id, image or
                    // role by which the visitor could tell one volunteer from another
                    author = {id: 'staff', image: null, name: 'Bénévole Écoutant', role: null};
                }

                out.push({
                    id: msg.id,
                    author,
                    content: neutralizeHtml(content),
                    timestamp: new Date(msg.createdAt).getTime(),
                    channel: {id: channelId},
                    reactions: [],
                });
            }
            return out.reverse();
        } catch (e) {
            console.error('[widget] messages error:', e);
            return reply.status(500).send({success: false, error: 'internal_error'});
        }
    });

    app.post('/v1/messages/widget/:channelId', limitPerMinute(30), async (req, reply) => {
        try {
            const {channelId} = req.params as { channelId: string };
            const session = verifyWidgetSession(req.cookies);

            if (!session || session.channelId !== channelId) {
                return reply.status(401).send({success: false, error: 'unauthorized'});
            }

            const {uid} = session;
            const body = (req.body ?? {}) as { content?: string };
            if (typeof body.content !== 'string' || body.content.trim().length === 0 || body.content.length > 2000) {
                return reply.status(400).send({success: false, error: 'invalid_content'});
            }
            const content = neutralizeHtml(body.content);

            const ticket = await prisma.ticket.findFirst({
                where: {channelId}
            });
            // The écoute ended: the visitor reads it, no longer writes in it (#266)
            if (!ticket || !isTicketWritable(ticket)) return reply.status(409).send({success: false, error: 'ticket_closed'});

            const message = await prisma.message.create({
                data: {
                    userId: null,
                    channelId: channelId,
                    ticketId: ticket?.id,
                    content: Buffer.from(content, 'utf8'),
                    createdAt: new Date(),
                }
            });

            const messageData = {
                id: message.id,
                author: {
                    id: uid,
                    image: null,
                    name: 'Utilisateur',
                    role: null,
                },
                content: content,
                timestamp: message.createdAt.getTime(),
                channel: {id: channelId},
                reactions: [],
            };

            await broadcast(channelId, 'message', messageData);
            pushTicketMessage(channelId, null);

            return reply.send({success: true, message: messageData});
        } catch (e) {
            console.error('[widget] message error:', e);
            return reply.status(500).send({success: false, error: 'internal_error'});
        }
    });
}
