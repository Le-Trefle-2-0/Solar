import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mcpRouteAllowed, scopesOf} from './mcpAccess.js';

const read = scopesOf('openid solar:read');
const write = scopesOf('openid solar:read solar:write');
const req = (method: string, url: string | undefined, extra: {params?: unknown; body?: unknown} = {}) =>
    ({method, routeOptions: {url}, ...extra});

test('MCP tokens open the listed routes only', () => {
    assert.equal(mcpRouteAllowed(req('GET', '/v1/events'), read), true);
    assert.equal(mcpRouteAllowed(req('GET', '/v1/events/:id'), read), true);
    assert.equal(mcpRouteAllowed(req('GET', '/v1/admin/stats'), read), true);
    // Écoutes, their history and transmissions, users, anything else
    for (const url of ['/v1/tickets', '/v1/tickets/:id', '/v1/ticket/:id/info', '/v1/users/:id', '/v1/admin/team', '/v1/events/:id/remove-user', undefined]) {
        assert.equal(mcpRouteAllowed(req('GET', url), write), false, String(url));
        assert.equal(mcpRouteAllowed(req('POST', url), write), false, String(url));
    }
    // The method counts
    assert.equal(mcpRouteAllowed(req('DELETE', '/v1/events/:id'), write), false);
    assert.equal(mcpRouteAllowed(req('POST', '/v1/events'), write), false);
});

test('changes need solar:write', () => {
    const body = {roleSlotId: 's1'};
    assert.equal(mcpRouteAllowed(req('POST', '/v1/events/:id/register', {body}), read), false);
    assert.equal(mcpRouteAllowed(req('POST', '/v1/events/:id/register', {body}), write), true);
    assert.equal(mcpRouteAllowed(req('POST', '/v1/messages', {body: {channelId: 'benevoles', content: 'x'}}), read), false);
    assert.equal(mcpRouteAllowed(req('POST', '/v1/messages', {body: {channelId: 'benevoles', content: 'x'}}), write), true);
});

test('the planning only for the member themselves', () => {
    for (const body of [{userId: 'someone'}, {adminBypass: true}, {confirmOverCap: true}]) {
        assert.equal(mcpRouteAllowed(req('POST', '/v1/events/:id/register', {body}), write), false);
        assert.equal(mcpRouteAllowed(req('POST', '/v1/events/:id/unregister', {body}), write), false);
    }
    assert.equal(mcpRouteAllowed(req('POST', '/v1/events/:id/unregister', {body: {}}), write), true);
    assert.equal(mcpRouteAllowed(req('POST', '/v1/events/:id/unregister', {}), write), true);
});

test('the volunteers chats only, never an écoute nor a conversation', () => {
    assert.equal(mcpRouteAllowed(req('GET', '/v1/messages/:channelId', {params: {channelId: '1'}}), read), true);
    assert.equal(mcpRouteAllowed(req('GET', '/v1/messages/:channelId', {params: {channelId: 'benevoles'}}), read), true);
    for (const channelId of ['ticket-channel', 'dm-a-b', 'permanence-x', '', undefined]) {
        assert.equal(mcpRouteAllowed(req('GET', '/v1/messages/:channelId', {params: {channelId}}), write), false);
        assert.equal(mcpRouteAllowed(req('POST', '/v1/messages', {body: {channelId, content: 'x'}}), write), false);
    }
});
