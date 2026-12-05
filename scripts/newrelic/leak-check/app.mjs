/**
 * For the leak check only: a Fastify service that receives and handles fake personal and
 * medical data in every way a Solar service can (path, query, headers, body, logs, errors,
 * outgoing calls, and the New Relic API itself), then lets the agent send what it gathered.
 */
import {createRequire} from 'node:module';
import Fastify from 'fastify';
import {MARKERS} from './markers.mjs';

const require = createRequire(import.meta.url);
const newrelic = require('newrelic');
const [NAME, ILLNESS, EMAIL, PHONE, IP, TOKEN] = MARKERS;

const app = Fastify({logger: {level: 'info'}});
app.get('/v1/users/:id', async (request) => {
    request.log.info({email: EMAIL, phone: PHONE}, `profil de ${NAME}`);
    newrelic.addCustomAttribute('diagnostic', ILLNESS);
    newrelic.addCustomAttributes({email: EMAIL});
    newrelic.recordCustomEvent('Patient', {name: NAME, illness: ILLNESS});
    newrelic.recordLogEvent?.({message: `${NAME} ${ILLNESS}`, level: 'info'});
    newrelic.noticeError(new Error(`noticed ${NAME} ${ILLNESS}`), {email: EMAIL});
    return {id: request.params.id, name: NAME};
});
app.post('/v1/notes', async (request) => {
    // Prisma's errors are like this one: several lines, with the values sent
    const error = new Error(`Invalid \`prisma.note.create()\` invocation:\n\n{ data: { text: "${ILLNESS}", author: "${NAME}" } }\nUnique constraint failed on ${EMAIL}`);
    error.cause = new Error(`cause ${PHONE} ${request.body?.text}`);
    throw error;
});
app.get('/v1/string-error', async () => {
    throw `${NAME} ${ILLNESS}`;
});
app.get('/v1/outgoing', async (request) => {
    const base = `http://127.0.0.1:${app.server.address().port}`;
    // A Discord webhook carries its token in the path, Apple a device token
    await fetch(`${base}/api/webhooks/123456789012345678/${TOKEN}?wait=true&email=${encodeURIComponent(EMAIL)}`).catch(() => {});
    await fetch(`${base}/v1/users/${encodeURIComponent(NAME)}`, {headers: {authorization: `Bearer ${TOKEN}`}}).catch(() => {});
    return {ok: request.query.q};
});
app.get('/api/webhooks/:id/:token', async () => ({ok: true}));

await app.listen({port: 0, host: '127.0.0.1'});
const base = `http://127.0.0.1:${app.server.address().port}`;
const headers = {'x-forwarded-for': IP, 'user-agent': `${NAME}-browser`, cookie: `session=${TOKEN}`, 'x-patient': ILLNESS};

const agent = newrelic.agent;
if (!agent) {
    console.error('LEAK-CHECK: the agent did not start');
    process.exit(3);
}
for (let i = 0; i < 100 && agent._state !== 'started'; i++) await new Promise((r) => setTimeout(r, 50));
if (agent._state !== 'started') {
    console.error(`LEAK-CHECK: the agent did not connect (${agent._state})`);
    process.exit(3);
}

const calls = [
    fetch(`${base}/v1/users/${encodeURIComponent(EMAIL)}?q=${encodeURIComponent(ILLNESS)}&phone=${PHONE}`, {headers}),
    fetch(`${base}/v1/notes?name=${encodeURIComponent(NAME)}`, {method: 'POST', headers: {...headers, 'content-type': 'application/json'}, body: JSON.stringify({text: ILLNESS, email: EMAIL})}),
    fetch(`${base}/v1/string-error`, {headers}),
    fetch(`${base}/v1/outgoing?q=${encodeURIComponent(NAME)}`, {headers}),
    fetch(`${base}/${encodeURIComponent(ILLNESS)}/${encodeURIComponent(EMAIL)}`, {headers}),
    fetch(`${base}/health`),
];
for (const call of calls) await call.then((r) => r.text()).catch(() => {});

await app.close();
// Ends on its own once the agent has sent everything (process.exit here trips libuv on Windows)
newrelic.shutdown({collectPendingData: true, timeout: 5000}, () => {
    setTimeout(() => process.exit(0), 5000).unref();
});
