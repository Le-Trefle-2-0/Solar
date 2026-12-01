/**
 * The services under pm2, for a server installed with scripts/deploy/install.sh.
 *
 * Every path goes through $SOLAR_HOME/current, the link to the release in service: a restart
 * (pm2 reload, done by solar-deploy) starts the new release, and switching the link back is a
 * rollback. The .env is the one in $SOLAR_HOME/shared, linked into each release.
 */
const path = require('node:path');

const home = process.env.SOLAR_HOME || path.join(process.env.HOME || '/home/solar', 'solar');
const current = path.join(home, 'current');
const app = (name) => path.join(current, 'apps', name);

const env = {NODE_ENV: 'production'};
const common = {
    env,
    // Starting again after a crash, but not in a loop: pm2 stops after 15 quick failures
    max_restarts: 15,
    min_uptime: '20s',
    restart_delay: 2000,
    // Logs in ~/.pm2/logs, rotated by pm2-logrotate (install.sh)
    time: true,
};

module.exports = {
    apps: [
        {name: 'solar-api', cwd: app('api'), script: 'dist/index.js', ...common},
        {name: 'solar-ws', cwd: app('ws'), script: 'dist/index.js', ...common},
        {name: 'solar-voice', cwd: app('voice'), script: 'dist/index.js', ...common},
        {name: 'solar-storage', cwd: app('storage'), script: 'dist/index.js', ...common},
        {name: 'solar-bot', cwd: app('bot'), script: 'dist/index.js', ...common},
        // Next.js: `next start` from the web workspace (port 3000)
        {name: 'solar-web', cwd: app('web'), script: 'npm', args: 'run start', ...common},
    ],
};
