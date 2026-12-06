import {afterEach, beforeEach, test} from 'node:test';
import assert from 'node:assert/strict';
import {clearJwtCache, getJwt} from './api';

/** A JWT whose "exp" is `inMs` from now (only its payload is read) */
function jwt(inMs: number, n: number): string {
    const payload = Buffer.from(JSON.stringify({exp: Math.floor((Date.now() + inMs) / 1000), n})).toString('base64url');
    return `h.${payload}.s`;
}

let calls = 0;
let next = () => jwt(15 * 60_000, calls);
const realFetch = globalThis.fetch;

beforeEach(() => {
    calls = 0;
    next = () => jwt(15 * 60_000, calls);
    clearJwtCache();
    // A browser: the token is kept there, and never on the server
    (globalThis as {window?: unknown}).window = {location: {origin: 'http://localhost:3000'}};
    globalThis.fetch = (async () => {
        calls++;
        await new Promise(r => setTimeout(r, 5));
        return new Response(JSON.stringify({token: next()}), {headers: {'content-type': 'application/json'}});
    }) as typeof fetch;
});

afterEach(() => {
    globalThis.fetch = realFetch;
    delete (globalThis as {window?: unknown}).window;
});

test('calls made together share one token request', async () => {
    const tokens = await Promise.all(Array.from({length: 10}, () => getJwt()));
    assert.equal(calls, 1);
    assert.equal(new Set(tokens).size, 1);
    await getJwt();
    assert.equal(calls, 1, 'a valid token is kept');
});

test('a token about to expire is replaced', async () => {
    next = () => jwt(10_000, calls);
    const first = await getJwt();
    next = () => jwt(15 * 60_000, calls);
    const second = await getJwt();
    assert.equal(calls, 2);
    assert.notEqual(first, second);
});

test('a refused request is not kept, the next call asks again', async () => {
    globalThis.fetch = (async () => {
        calls++;
        return new Response('no', {status: 401});
    }) as typeof fetch;
    assert.equal(await getJwt(), null);
    assert.equal(await getJwt(), null);
    assert.equal(calls, 2);
});
