/**
 * Monitoring for the public status page (#346), run by GitHub every 5 minutes
 * (.github/workflows/status.yml): outside the server, so that an outage there does not stop it.
 *
 * Each component of the Statuspage page follows one check. A failure first shows the component
 * « dégradé », a second in a row « panne majeure » (one missed check is not an outage); a check
 * that passes brings it back to « opérationnel ». A component in maintenance (set by
 * solar-deploy during a deployment, or by hand) is left alone, and so is one whose check cannot
 * tell (the database or the bot while the API does not answer, a bot that never reported).
 *
 *   STATUSPAGE_API_KEY   secret of the repository (Statuspage › API info)
 *   STATUSPAGE_PAGE_ID   variable of the repository
 *   STATUS_COMPONENTS    variable: {"site": "<component id>", "api": …, "realtime": …, "voice": …,
 *                        "database": …, "bot": …}; a component left out is not checked
 *   STATUS_SITE_URL, STATUS_API_URL, STATUS_WS_URL, STATUS_VOICE_URL  (optional, see DEFAULTS)
 *
 * Without the key or the page, it says so and stops without failing: the page is not set up yet.
 */

import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

const DEFAULTS = {
    site: 'https://letrefle.org/',
    api: 'https://api.letrefle.org',
    ws: 'https://ws.letrefle.org',
    voice: 'https://voice.letrefle.org',
};

const STATUSPAGE = 'https://api.statuspage.io/v1';

/** The status a component moves to after a check (`ok` null: cannot tell), or null to leave it. */
export function nextStatus(current, ok) {
    if (ok === null || current === 'under_maintenance') return null;
    if (ok) return current === 'operational' ? null : 'operational';
    if (current === 'operational') return 'degraded_performance';
    if (current === 'degraded_performance' || current === 'partial_outage') return 'major_outage';
    return null;
}

/** What each check says from the answers: true, false, or null (cannot tell). */
export function verdicts({site, api, ws, voice, status}) {
    return {
        site: site !== null && site < 400,
        api: api === 200,
        realtime: ws === 200,
        voice: voice === 200,
        database: status ? status.database === 'ok' : null,
        bot: status ? (status.bot === 'ok' ? true : status.bot === 'down' ? false : null) : null,
    };
}

async function httpStatus(url) {
    try {
        const res = await fetch(url, {redirect: 'manual', signal: AbortSignal.timeout(10_000), headers: {'user-agent': 'solar-status-check'}});
        return res.status;
    } catch {
        return null;
    }
}

async function publicStatus(apiUrl) {
    try {
        const res = await fetch(`${apiUrl}/v1/status`, {signal: AbortSignal.timeout(10_000)});
        return res.ok ? await res.json() : null;
    } catch {
        return null;
    }
}

async function main(env = process.env) {
    const key = env.STATUSPAGE_API_KEY;
    const page = env.STATUSPAGE_PAGE_ID;
    let components;
    try {
        components = JSON.parse(env.STATUS_COMPONENTS || '{}');
    } catch {
        throw new Error('STATUS_COMPONENTS is not valid JSON');
    }
    if (!key || !page || !Object.keys(components).length) {
        console.log('Page de statut non configurée (STATUSPAGE_API_KEY, STATUSPAGE_PAGE_ID, STATUS_COMPONENTS) : rien à vérifier.');
        return;
    }
    const url = {
        site: env.STATUS_SITE_URL || DEFAULTS.site,
        api: (env.STATUS_API_URL || DEFAULTS.api).replace(/\/$/, ''),
        ws: (env.STATUS_WS_URL || DEFAULTS.ws).replace(/\/$/, ''),
        voice: (env.STATUS_VOICE_URL || DEFAULTS.voice).replace(/\/$/, ''),
    };
    const [site, api, ws, voice, status] = await Promise.all([
        httpStatus(url.site), httpStatus(`${url.api}/health`), httpStatus(`${url.ws}/health`), httpStatus(`${url.voice}/health`), publicStatus(url.api),
    ]);
    const results = verdicts({site, api, ws, voice, status});

    const headers = {authorization: `OAuth ${key}`, 'content-type': 'application/json'};
    const res = await fetch(`${STATUSPAGE}/pages/${page}/components`, {headers, signal: AbortSignal.timeout(15_000)});
    if (!res.ok) throw new Error(`Statuspage answered ${res.status} for the components`);
    const current = new Map((await res.json()).map(c => [c.id, c.status]));

    let failed = false;
    for (const [name, id] of Object.entries(components)) {
        if (!(name in results)) {
            console.warn(`Composant inconnu : ${name}`);
            continue;
        }
        const ok = results[name];
        const from = current.get(id);
        if (!from) {
            console.warn(`${name} : composant ${id} introuvable sur la page`);
            continue;
        }
        const to = nextStatus(from, ok);
        console.log(`${name} : ${ok === null ? 'indéterminé' : ok ? 'répond' : 'ne répond pas'} (${from}${to ? ` → ${to}` : ''})`);
        if (!to) continue;
        const update = await fetch(`${STATUSPAGE}/pages/${page}/components/${id}`, {
            method: 'PATCH', headers, body: JSON.stringify({component: {status: to}}), signal: AbortSignal.timeout(15_000),
        });
        if (!update.ok) {
            failed = true;
            console.error(`${name} : Statuspage a répondu ${update.status}`);
        }
    }
    if (failed) process.exitCode = 1;
}

// Run, not imported by the tests
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
    main().catch(e => {
        console.error(e instanceof Error ? e.message : e);
        process.exit(1);
    });
}
