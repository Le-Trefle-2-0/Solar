import type {FastifyInstance} from 'fastify';
import {prisma} from '../../prisma.js';
import {limitPerMinute} from '../../lib/rateLimit.js';
import {issueVoiceToken} from '../../lib/voiceToken.js';
import {isValidApplicationLink} from '../../lib/applicationLink.js';
import {isCallOpen} from '../../lib/recruitmentInterviews.js';

/**
 * The voice token of the person whose interview it is, from their private application link
 * (/candidature/<id>/entretien?s=<signature>): for their booked slot, while its call is open.
 * The voice service then asks /v1/internal/voice/authorize, which checks the slot again.
 */
export async function registerRecruitmentInterviewRoutes(app: FastifyInstance) {
    app.post('/v1/recruitment/interview-token', limitPerMinute(20), async (req, reply) => {
        const {application: id, s} = (req.body ?? {}) as {application?: unknown; s?: unknown};
        if (!isValidApplicationLink(id, s)) return reply.status(404).send({error: 'invalid_link'});
        const slot = await prisma.recruitmentInterview.findUnique({
            where: {applicationId: id},
            select: {id: true, startsAt: true, durationMin: true, application: {select: {withdrawnAt: true}}},
        });
        if (!slot || slot.application?.withdrawnAt) return reply.status(404).send({error: 'no_interview'});
        if (!isCallOpen(slot)) {
            return reply.send({open: false, startsAt: slot.startsAt.toISOString(), durationMin: slot.durationMin});
        }
        return reply.send({
            open: true, startsAt: slot.startsAt.toISOString(), durationMin: slot.durationMin,
            token: issueVoiceToken(process.env.WS_GUEST_SECRET!, slot.id),
        });
    });
}
