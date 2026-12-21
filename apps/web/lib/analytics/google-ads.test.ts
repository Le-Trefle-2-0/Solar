import {afterEach, beforeEach, test} from 'node:test';
import assert from 'node:assert/strict';
import {CONSENT_KEY, CONSENT_MAX_AGE_MS, readConsent, saveConsent} from './consent';
import {
    applyGoogleAdsConsent,
    bootGoogleAds,
    conversionPayload,
    conversionTarget,
    googleAdsBootScript,
    holdGoogleAdsForChat,
    isDiscordInvite,
    markGoogleAdsLoaded,
    onGoogleAdsReady,
    pageLocation,
    trackConversion,
    trackPageView,
} from './google-ads';
import {isPublicPage} from '../public-pages';

const ENV = {
    NEXT_PUBLIC_GOOGLE_ADS_ID: 'AW-17667230207',
    NEXT_PUBLIC_GADS_LABEL_DONATION: 'NJItCL7-kMUdEP-TsuhB',
    NEXT_PUBLIC_GADS_LABEL_APPLICATION: '5GReCMH-kMUdEP-TsuhB',
    NEXT_PUBLIC_GADS_LABEL_WAITLIST: 'TezNCP7DlcUdEP-TsuhB',
    NEXT_PUBLIC_GADS_LABEL_DISCORD: '4mrCCOKCl8UdEP-TsuhB',
};

function memoryStorage() {
    const data = new Map<string, string>();
    return {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => void data.set(k, String(v)),
        removeItem: (k: string) => void data.delete(k),
    };
}

let cookies: string[];
let fakeWindow: any;

beforeEach(() => {
    Object.assign(process.env, ENV);
    cookies = [];
    fakeWindow = new EventTarget() as any;
    fakeWindow.localStorage = memoryStorage();
    fakeWindow.location = {pathname: '/benevoles', search: '', hostname: 'letrefle.org', origin: 'https://letrefle.org'};
    fakeWindow.document = {
        get cookie() {
            return '_gcl_au=1.1.2; other=1';
        },
        set cookie(value: string) {
            cookies.push(value);
        },
    };
    (globalThis as any).window = fakeWindow;
});

afterEach(() => {
    delete (globalThis as any).window;
    for (const key of Object.keys(ENV)) delete process.env[key];
});

test('public pages: the site, never the volunteers\' space, sign-in or settings', () => {
    for (const path of ['/', '/benevoles', '/benevoles/abc', '/don', '/don/success', '/confidentialite']) assert.ok(isPublicPage(path), path);
    for (const path of ['/app', '/app/home', '/auth/sign-in', '/settings', '/vocal/1', '/donx', null]) assert.ok(!isPublicPage(path), String(path));
});

test('send_to is ID/label, and nothing without an id', () => {
    assert.equal(conversionTarget('donation'), 'AW-17667230207/NJItCL7-kMUdEP-TsuhB');
    assert.equal(conversionTarget('waitlist'), 'AW-17667230207/TezNCP7DlcUdEP-TsuhB');
    delete process.env.NEXT_PUBLIC_GOOGLE_ADS_ID;
    assert.equal(conversionTarget('application'), null);
});

test('Discord: the invitation link, sent as a beacon', () => {
    assert.equal(conversionTarget('discord'), 'AW-17667230207/4mrCCOKCl8UdEP-TsuhB');
    assert.deepEqual(conversionPayload('discord'), {send_to: 'AW-17667230207/4mrCCOKCl8UdEP-TsuhB', transport_type: 'beacon'});
    for (const href of ['https://discord.gg/letrefle', 'https://discord.gg/letrefle/', 'https://Discord.gg/LeTrefle?event=1']) assert.ok(isDiscordInvite(href), href);
    for (const href of ['https://discord.gg/other', 'https://discord.gg.evil.example/letrefle', '/benevoles', '', null]) assert.ok(!isDiscordInvite(href), String(href));
    delete process.env.NEXT_PUBLIC_GADS_LABEL_DISCORD;
    assert.equal(conversionPayload('discord'), null);
});

test('payloads carry nothing personal', () => {
    assert.deepEqual(conversionPayload('application', {value: 5, transactionId: 'x'}), {send_to: 'AW-17667230207/5GReCMH-kMUdEP-TsuhB'});
    assert.deepEqual(
        conversionPayload('donation', {value: 20.004, transactionId: '9001', email: 'a@b.fr'} as any),
        {send_to: 'AW-17667230207/NJItCL7-kMUdEP-TsuhB', value: 20, currency: 'EUR', transaction_id: '9001'},
    );
    assert.equal(conversionPayload('donation', {value: 20, transactionId: 'a@b.fr'}), null);
    assert.equal(conversionPayload('donation', {value: 0, transactionId: '9001'}), null);
    assert.equal(conversionPayload('donation', {value: 20}), null);
});

test('consent is kept 6 months at most', () => {
    const store = memoryStorage();
    const now = Date.now();
    saveConsent('granted', store, now);
    assert.equal(readConsent(store, now + CONSENT_MAX_AGE_MS - 1000), 'granted');
    assert.equal(readConsent(store, now + CONSENT_MAX_AGE_MS + 1000), null);
    assert.equal(store.getItem(CONSENT_KEY), null);
    store.setItem(CONSENT_KEY, '{"choice":"maybe","at":1}');
    assert.equal(readConsent(store, now), null);
});

/** Runs the layout's boot script in the fake window; returns the script elements it added. */
function runBootScript(script = googleAdsBootScript()) {
    const added: any[] = [];
    fakeWindow.document.createElement = () => ({});
    fakeWindow.document.head = {appendChild: (el: any) => added.push(el)};
    new Function('window', 'document', 'location', 'localStorage', script)(fakeWindow, fakeWindow.document, fakeWindow.location, fakeWindow.localStorage);
    return added;
}

const layer = () => (fakeWindow.dataLayer ?? []).map((args: IArguments) => [...args]);

test('boot script: consent denied by default, redaction, url passthrough, then gtag.js in the head', () => {
    fakeWindow.location.search = '?email=a@b.fr&gclid=Cj0_x-1';
    const added = runBootScript();
    assert.equal(added.length, 1);
    assert.equal(added[0].src, 'https://www.googletagmanager.com/gtag/js?id=AW-17667230207');
    assert.equal(added[0].async, true);
    const calls = layer();
    assert.deepEqual(calls[0], ['consent', 'default', {ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied', wait_for_update: 500}]);
    assert.deepEqual(calls[1], ['set', 'ads_data_redaction', true]);
    assert.deepEqual(calls[2], ['set', 'url_passthrough', true]);
    assert.deepEqual(calls[3], ['set', 'page_location', 'https://letrefle.org/benevoles?gclid=Cj0_x-1']);
    // No choice yet: no update
    assert.ok(!calls.some((args: unknown[]) => args[1] === 'update'));
    const config = calls.find((args: unknown[]) => args[0] === 'config');
    assert.deepEqual(config, ['config', 'AW-17667230207', {
        send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false,
        allow_enhanced_conversions: false, url_passthrough: true,
    }]);
    // Once only
    assert.equal(fakeWindow.__trefleGadsBoot(), true);
    assert.equal(added.length, 1);
    // gtag.js loaded: the event the component listens to
    let loaded = false;
    fakeWindow.addEventListener('trefle:google-ads-loaded', () => loaded = true);
    added[0].onload();
    assert.ok(loaded && fakeWindow.__trefleGadsLoaded);
});

test('boot script: the stored choice is replayed before the config and the first page view', () => {
    saveConsent('granted', fakeWindow.localStorage);
    runBootScript();
    let calls = layer();
    const update = calls.findIndex((args: unknown[]) => args[1] === 'update');
    assert.deepEqual(calls[update], ['consent', 'update', {ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'denied', analytics_storage: 'granted'}]);
    assert.ok(update < calls.findIndex((args: unknown[]) => args[0] === 'config'));
    assert.equal(bootGoogleAds(), true);
    assert.equal(trackPageView('/benevoles'), true);
    calls = layer();
    assert.ok(update < calls.findIndex((args: unknown[]) => args[1] === 'page_view'));
    // The same choice is not sent again
    applyGoogleAdsConsent('granted');
    assert.equal(layer().filter((args: unknown[]) => args[1] === 'update').length, 1);
});

test('boot script: nothing on /auth, /app, in the écoute inside Discord or during a conversation', () => {
    for (const pathname of ['/auth/sign-in', '/app/home', '/settings', '/vocal/1']) {
        fakeWindow.location.pathname = pathname;
        delete fakeWindow.dataLayer;
        delete fakeWindow.__trefleGadsBooted;
        assert.equal(runBootScript().length, 0, pathname);
        assert.equal(fakeWindow.dataLayer, undefined, pathname);
    }
    // A client-side navigation to a public page starts it then
    fakeWindow.location.pathname = '/don';
    assert.equal(fakeWindow.__trefleGadsBoot(), true);

    delete fakeWindow.__trefleGadsBooted;
    delete fakeWindow.dataLayer;
    fakeWindow.location.pathname = '/';
    fakeWindow.location.search = '?frame_id=1';
    assert.equal(runBootScript().length, 0);
    fakeWindow.location.search = '';
    fakeWindow.localStorage.setItem('widget_channel_id', '42');
    assert.equal(runBootScript().length, 0);
    assert.equal(googleAdsBootScript('not-an-id'), '');
});

test('page location: origin and path, and only the ad click ids of the query', () => {
    assert.equal(pageLocation('https://letrefle.org', '/don', '?email=a@b.fr&gclid=Cj0KCQ_x-1&utm_source=x&wbraid=abc'),
        'https://letrefle.org/don?gclid=Cj0KCQ_x-1&wbraid=abc');
    assert.equal(pageLocation('https://letrefle.org', '/', '?gbraid=a%40b'), 'https://letrefle.org/');
    assert.equal(pageLocation('https://letrefle.org', '/faq', ''), 'https://letrefle.org/faq');
});

test('conversions and page views leave without consent (gtag makes them cookieless), never outside public pages', () => {
    const calls: unknown[][] = [];
    fakeWindow.gtag = (...args: unknown[]) => calls.push(args);
    assert.equal(trackConversion('application'), false, 'not before gtag.js has loaded');

    markGoogleAdsLoaded();
    assert.equal(trackConversion('discord'), true);
    assert.deepEqual(calls.at(-1), ['event', 'conversion', {send_to: 'AW-17667230207/4mrCCOKCl8UdEP-TsuhB', transport_type: 'beacon'}]);
    fakeWindow.location.pathname = '/app/home';
    assert.equal(trackConversion('application'), false);
    fakeWindow.location.pathname = '/benevoles';

    saveConsent('denied');
    assert.equal(trackConversion('waitlist'), true);
    assert.deepEqual(calls.at(-1), ['event', 'conversion', {send_to: 'AW-17667230207/TezNCP7DlcUdEP-TsuhB'}]);
    assert.equal(trackPageView('/faq'), true);
});

test('accept, then refuse: consent updated, Google cookies removed, the tag keeps going', () => {
    const calls: unknown[][] = [];
    fakeWindow.gtag = (...args: unknown[]) => calls.push(args);
    applyGoogleAdsConsent('denied');
    applyGoogleAdsConsent('granted');
    assert.deepEqual(calls.at(-1), ['consent', 'update', {ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'denied', analytics_storage: 'granted'}]);
    applyGoogleAdsConsent('denied');
    assert.deepEqual(calls.at(-1), ['consent', 'update', {ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied'}]);
    assert.ok(cookies.some(c => c.startsWith('_gcl_au=; Max-Age=0')));
    assert.ok(!cookies.some(c => c.startsWith('other=')));
    assert.notEqual(fakeWindow['ga-disable-AW-17667230207'], true);
});

test('page view: none on /auth or /app, the ad click ids kept', () => {
    const calls: unknown[][] = [];
    fakeWindow.gtag = (...args: unknown[]) => calls.push(args);
    for (const path of ['/app', '/app/home', '/auth/sign-in', '/auth/sign-up']) assert.equal(trackPageView(path), false, path);
    assert.equal(calls.some(args => args[1] === 'page_view'), false);
    fakeWindow.location.pathname = '/don';
    fakeWindow.location.search = '?gclid=abc123&email=a@b.fr';
    assert.equal(trackPageView('/don'), true);
    assert.deepEqual(calls.at(-2), ['set', 'page_location', 'https://letrefle.org/don?gclid=abc123']);
    assert.deepEqual(calls.at(-1), ['event', 'page_view', {send_to: 'AW-17667230207', page_location: 'https://letrefle.org/don?gclid=abc123', page_path: '/don'}]);
});

test('one page view per client-side navigation, without the query', () => {
    const calls: unknown[][] = [];
    fakeWindow.gtag = (...args: unknown[]) => calls.push(args);
    trackPageView('/app');
    const views = () => calls.filter(args => args[1] === 'page_view').map(args => args[2] as {page_path: string});

    assert.equal(trackPageView('/benevoles/abc?email=a@b.fr#form'), true);
    assert.deepEqual(views(), [{send_to: 'AW-17667230207', page_location: 'https://letrefle.org/benevoles/abc', page_path: '/benevoles/abc'}]);
    // The same route again (the effect run twice, a query change): nothing more
    assert.equal(trackPageView('/benevoles/abc'), false);
    assert.equal(trackPageView('/benevoles/abc?page=2'), false);
    assert.equal(views().length, 1);
    // Another page, then back through the volunteers' space: one each
    assert.equal(trackPageView('/'), true);
    assert.equal(trackPageView('/app/home'), false);
    assert.equal(trackPageView('/'), true);
    assert.deepEqual(views().map(v => v.page_path), ['/benevoles/abc', '/', '/']);
    assert.ok(views().every(v => !JSON.stringify(v).includes('?')));
});

test('a ready callback runs once the tag can send, and a throwing gtag breaks nothing', () => {
    markGoogleAdsLoaded();
    let runs = 0;
    const stop = onGoogleAdsReady(() => runs++);
    assert.equal(runs, 1);
    stop();
    markGoogleAdsLoaded();
    assert.equal(runs, 1);
    fakeWindow.gtag = () => {
        throw new Error('blocked');
    };
    assert.equal(trackConversion('donation', {value: 10, transactionId: '1'}), false);
});

test('once the chat window opens: tag switched off, consent denied, nothing sent, no new setup', () => {
    const calls: unknown[][] = [];
    fakeWindow.gtag = (...args: unknown[]) => calls.push(args);
    markGoogleAdsLoaded();
    assert.equal(trackConversion('application'), true);
    holdGoogleAdsForChat();
    assert.equal(fakeWindow['ga-disable-AW-17667230207'], true);
    assert.deepEqual(calls.at(-1), ['consent', 'update', {ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied'}]);
    assert.equal(trackConversion('application'), false);
    assert.equal(bootGoogleAds(), false);
    assert.equal(trackPageView('/don/success'), false);
    assert.equal(calls.some(args => args[1] === 'page_view'), false);
});
