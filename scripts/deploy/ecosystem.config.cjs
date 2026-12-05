/**
 * The services under pm2, for a server installed with scripts/deploy/install.sh.
 *
 * Every path goes through $SOLAR_HOME/current, the link to the release in service: a restart
 * (pm2 reload, done by solar-deploy) starts the new release, and switching the link back is a
 * rollback. The .env is the one in $SOLAR_HOME/shared, linked into each release.
 *
 * New Relic is paused until the .env has NEW_RELIC_LICENSE_KEY: the services start as they did
 * before it (the site through npm). With the key, each service starts through
 * scripts/newrelic/preload.mjs, New Relic's agent locked so that no personal or medical data leaves;
 * after adding or removing the key, `FORCE=1 solar-deploy deploy` starts them the other way.
 */
const fs = require('node:fs');
const path = require('node:path');

const home = process.env.SOLAR_HOME || path.join(process.env.HOME || '/home/solar', 'solar');
const current = path.join(home, 'current');
const app = (name) => path.join(current, 'apps', name);
const preload = path.join(current, 'scripts', 'newrelic', 'preload.mjs');

/** A licence key in the release's .env (or the environment), and the preload to use it. */
function monitoringEnabled() {
    if (process.env.NEW_RELIC_LICENSE_KEY) return fs.existsSync(preload);
    try {
        const env = fs.readFileSync(path.join(current, '.env'), 'utf8');
        return /^\s*NEW_RELIC_LICENSE_KEY\s*=\s*["']?[^\s"'#]/m.test(env) && fs.existsSync(preload);
    } catch {
        return false;
    }
}
const monitoring = monitoringEnabled();

const common = {
    // Starting again after a crash, but not in a loop: pm2 stops after 15 quick failures
    max_restarts: 15,
    min_uptime: '20s',
    restart_delay: 2000,
    // Logs in ~/.pm2/logs, rotated by pm2-logrotate (install.sh)
    time: true,
    ...(monitoring ? {node_args: ['--import', preload]} : {}),
};
// The name under which New Relic shows the service
const service = (name, label, rest) => ({
    name,
    ...common,
    env: {NODE_ENV: 'production', NEW_RELIC_APP_NAME: `Solar ${label}`},
    ...rest,
});

module.exports = {
    apps: [
        service('solar-api', 'API', {cwd: app('api'), script: 'dist/index.js'}),
        service('solar-ws', 'WebSocket', {cwd: app('ws'), script: 'dist/index.js'}),
        service('solar-voice', 'Voice', {cwd: app('voice'), script: 'dist/index.js'}),
        service('solar-storage', 'Storage', {cwd: app('storage'), script: 'dist/index.js'}),
        service('solar-bot', 'Bot', {cwd: app('bot'), script: 'dist/index.js'}),
        // Next.js: `next start` from the web workspace (port 3000); with New Relic, by node itself and
        // not through npm, so that the agent loads in the site and not in npm
        monitoring
            ? service('solar-web', 'Site', {cwd: app('web'), script: path.join(current, 'node_modules', 'next', 'dist', 'bin', 'next'), args: 'start -p 3000'})
            : service('solar-web', 'Site', {cwd: app('web'), script: 'npm', args: 'run start'}),
    ],
};
