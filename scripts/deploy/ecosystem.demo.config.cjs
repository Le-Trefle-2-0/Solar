/**
 * The review demo (scripts/deploy/demo.sh): a second Solar on the same machine and the same
 * release as the production, for App Store reviewers, on demo.letrefle.org and its api., ws. and
 * voice. subdomains, with its own database. Started only for a review (`demo.sh start`), stopped
 * otherwise: it uses no memory in between.
 *
 * Named demo-* and not solar-*: solar-deploy stops and restarts /^solar-/, and must never start
 * the demo by itself. Its settings come from $SOLAR_HOME/shared/demo.env (written by
 * `demo.sh setup`), and override the production's .env, which each service reads too: everything
 * that reaches the outside world (e-mails, Discord, GitHub, payments, monitoring) is emptied, so
 * the demo can only talk to itself.
 */
const fs = require('node:fs');
const path = require('node:path');

const home = process.env.SOLAR_HOME || path.join(process.env.HOME || '/home/solar', 'solar');
const current = path.join(home, 'current');
const app = (name) => path.join(current, 'apps', name);

/** KEY=value lines (quotes removed), as in a .env */
function readEnv(file) {
    const out = {};
    let text = '';
    try {
        text = fs.readFileSync(file, 'utf8');
    } catch {
        return out;
    }
    for (const line of text.split(/\r?\n/)) {
        const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
        if (!m) continue;
        out[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2');
    }
    return out;
}

const demo = readEnv(path.join(home, 'shared', 'demo.env'));
const domain = demo.DEMO_DOMAIN || 'demo.letrefle.org';
const PORT = {web: 3100, api: 3101, ws: 3102, voice: 3103, storage: 3104};
const local = (port) => `http://127.0.0.1:${port}`;

/** Emptied: set (even empty), the production's .env no longer fills them in */
const CUT_OFF = [
    'RESEND_API_KEY', 'DISCORD_CLIENT_ID', 'DISCORD_CLIENT_SECRET', 'DISCORD_TOKEN', 'DISCORD_GUILD_ID',
    'GITHUB_ISSUES_TOKEN', 'GITHUB_PROJECT_TOKEN', 'HELLOASSO_CLIENT_ID', 'HELLOASSO_CLIENT_SECRET', 'HELLOASSO_ORGANIZATION_SLUG',
    'MS_CLIENT_ID', 'MS_CLIENT_SECRET', 'MS_TENANT_ID', 'GROQ_API_KEY', 'NEW_RELIC_LICENSE_KEY', 'REDIS_URL',
    'STATUSPAGE_API_KEY',
];

const env = {
    ...Object.fromEntries(CUT_OFF.map((k) => [k, ''])),
    NODE_ENV: 'production',
    SOLAR_DEMO: '1',
    DATABASE_URL: demo.DATABASE_URL || '',
    // Its own secrets: nothing signed by the demo is accepted by the production
    BETTER_AUTH_SECRET: demo.BETTER_AUTH_SECRET || '',
    INTERNAL_API_SECRET: demo.INTERNAL_API_SECRET || '',
    WS_GUEST_SECRET: demo.WS_GUEST_SECRET || '',
    WS_BROADCAST_SECRET: demo.WS_BROADCAST_SECRET || '',
    STORAGE_SECRET: demo.STORAGE_SECRET || '',
    DISCORD_ID_HASH_SECRET: demo.DISCORD_ID_HASH_SECRET || '',
    // Public addresses (read at run time; the site's NEXT_PUBLIC_* follow the page's domain, lib/service-url.ts)
    BETTER_AUTH_URL: `https://${domain}`,
    NEXT_PUBLIC_WS_URL: `https://ws.${domain}`,
    API_CORS_ORIGIN: `https://${domain}`,
    WS_CORS_ORIGIN: `https://${domain}`,
    VOICE_CORS_ORIGIN: `https://${domain}`,
    // Between the demo's services only
    INTERNAL_AUTH_URL: local(PORT.web),
    API_INTERNAL_URL: local(PORT.api),
    API_BASE_URL: local(PORT.api),
    API_PORT: String(PORT.api),
    WS_PORT: String(PORT.ws),
    WS_INTERNAL_URL: local(PORT.ws),
    VOICE_PORT: String(PORT.voice),
    VOICE_INTERNAL_URL: local(PORT.voice),
    STORAGE_PORT: String(PORT.storage),
    STORAGE_INTERNAL_URL: local(PORT.storage),
    // Voice: its own audio ports (opened by demo.sh setup)
    MEDIASOUP_MIN_PORT: '40101',
    MEDIASOUP_MAX_PORT: '40150',
    NEW_RELIC_APP_NAME: '',
};

const service = (name, rest) => ({
    name,
    max_restarts: 5,
    min_uptime: '20s',
    restart_delay: 2000,
    time: true,
    env,
    ...rest,
});

module.exports = {
    apps: [
        service('demo-web', {cwd: app('web'), script: path.join(current, 'node_modules', 'next', 'dist', 'bin', 'next'), args: `start -p ${PORT.web}`}),
        service('demo-api', {cwd: app('api'), script: 'dist/index.js'}),
        service('demo-ws', {cwd: app('ws'), script: 'dist/index.js'}),
        service('demo-voice', {cwd: app('voice'), script: 'dist/index.js'}),
        service('demo-storage', {cwd: app('storage'), script: 'dist/index.js'}),
    ],
    PORT,
};
