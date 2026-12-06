import {afterEach, beforeEach, test} from 'node:test';
import assert from 'node:assert/strict';
import {CONSENT_KEY, CONSENT_MAX_AGE_MS, readConsent, saveConsent} from './consent';
import {
    conversionPayload,
    conversionTarget,
    holdGoogleAdsForChat,
    initGoogleAds,
    isDiscordInvite,
    markGoogleAdsLoaded,
    onGoogleAdsReady,
    revokeGoogleAds,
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
    fakeWindow.location = {pathname: '/benevoles', hostname: 'letrefle.org', origin: 'https://letrefle.org'};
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

test('nothing is sent without consent, nor before the tag loads, nor outside public pages', () => {
    const calls: unknown[][] = [];
    fakeWindow.gtag = (...args: unknown[]) => calls.push(args);
    assert.equal(initGoogleAds(), false);
    assert.equal(trackConversion('application'), false);

    saveConsent('granted');
    fakeWindow.location.pathname = '/app/home';
    markGoogleAdsLoaded();
    assert.equal(trackConversion('application'), false);
    fakeWindow.location.pathname = '/benevoles';
    assert.equal(trackConversion('application'), true);
    assert.deepEqual(calls.at(-1), ['event', 'conversion', {send_to: 'AW-17667230207/5GReCMH-kMUdEP-TsuhB'}]);

    saveConsent('denied');
    revokeGoogleAds();
    assert.equal(trackConversion('waitlist'), false);
    assert.ok(cookies.some(c => c.startsWith('_gcl_au=; Max-Age=0')));
    assert.ok(!cookies.some(c => c.startsWith('other=')));
});

test('after consent: default denied, then granted without ad personalisation, no automatic page view', () => {
    delete fakeWindow.gtag;
    saveConsent('granted');
    assert.equal(initGoogleAds(), true);
    const layer = fakeWindow.dataLayer.map((args: IArguments) => [...args]);
    assert.deepEqual(layer[0], ['consent', 'default', {ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied'}]);
    const config = layer.find((args: unknown[]) => args[0] === 'config');
    assert.equal(config[1], 'AW-17667230207');
    assert.equal(config[2].send_page_view, false);
    assert.deepEqual(layer.at(-2), ['consent', 'update', {ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'denied', analytics_storage: 'granted'}]);
});

test('the page view of the page where the visitor accepts, right after the consent update', () => {
    delete fakeWindow.gtag;
    fakeWindow.location.pathname = '/don';
    saveConsent('granted');
    assert.equal(initGoogleAds(), true);
    const layer = fakeWindow.dataLayer.map((args: IArguments) => [...args]);
    const update = layer.findIndex((args: unknown[]) => args[0] === 'consent' && args[1] === 'update');
    assert.deepEqual(layer[update + 1], ['event', 'page_view', {send_to: 'AW-17667230207', page_location: 'https://letrefle.org/don', page_path: '/don'}]);
    assert.equal(layer.filter((args: unknown[]) => args[1] === 'page_view').length, 1);
    // The same page once gtag.js has loaded: not twice
    markGoogleAdsLoaded();
    assert.equal(trackPageView('/don'), false);
});

test('no page view without consent, and none at all on /auth or /app', () => {
    const calls: unknown[][] = [];
    fakeWindow.gtag = (...args: unknown[]) => calls.push(args);
    markGoogleAdsLoaded();
    fakeWindow.location.pathname = '/confidentialite';
    assert.equal(initGoogleAds(), false);
    assert.equal(trackPageView('/confidentialite'), false);
    saveConsent('denied');
    assert.equal(trackPageView('/confidentialite'), false);

    saveConsent('granted');
    fakeWindow.location.pathname = '/app/home';
    assert.equal(initGoogleAds(), true);
    for (const path of ['/app', '/app/home', '/auth/sign-in', '/auth/sign-up']) assert.equal(trackPageView(path), false, path);
    assert.equal(calls.some(args => args[1] === 'page_view'), false);
});

test('one page view per client-side navigation, without the query', () => {
    const calls: unknown[][] = [];
    fakeWindow.gtag = (...args: unknown[]) => calls.push(args);
    saveConsent('granted');
    markGoogleAdsLoaded();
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
    saveConsent('granted');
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

test('once the chat window opens: consent denied, nothing sent, no new setup', () => {
    const calls: unknown[][] = [];
    fakeWindow.gtag = (...args: unknown[]) => calls.push(args);
    saveConsent('granted');
    markGoogleAdsLoaded();
    assert.equal(trackConversion('application'), true);
    holdGoogleAdsForChat();
    assert.deepEqual(calls.at(-1), ['consent', 'update', {ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied'}]);
    assert.equal(trackConversion('application'), false);
    assert.equal(initGoogleAds(), false);
    assert.equal(trackPageView('/don/success'), false);
    assert.equal(calls.some(args => args[1] === 'page_view'), false);
});
