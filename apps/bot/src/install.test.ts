import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ApplicationIntegrationType, InteractionContextType} from 'discord.js';
import {COMMANDS, commandsBody, ECOUTE_COMMAND, userInstallUrl, withUserInstall} from './install.js';

test('commands: /ecoute on the server, in the bot\'s private messages and on an account', () => {
    const ecoute = COMMANDS.find(c => c.name === ECOUTE_COMMAND)!;
    assert.deepEqual(ecoute.integrationTypes, [ApplicationIntegrationType.GuildInstall, ApplicationIntegrationType.UserInstall]);
    assert.ok(ecoute.contexts.includes(InteractionContextType.BotDM));
    assert.ok(COMMANDS.every(c => c.description.length <= 100), 'Discord limits descriptions to 100 characters');
});

test('installation on an account: added once, the server installation kept as it is', () => {
    const guild = {oauth2InstallParams: {scopes: ['bot', 'applications.commands'], permissions: {bitfield: 536890368n}}};
    const config = withUserInstall({[ApplicationIntegrationType.GuildInstall]: guild});
    assert.deepEqual(config, {
        0: {oauth2_install_params: {scopes: ['bot', 'applications.commands'], permissions: '536890368'}},
        1: {oauth2_install_params: {scopes: ['applications.commands'], permissions: '0'}},
    });
    // No install link set for the server in the portal: left without one
    assert.deepEqual(withUserInstall({[ApplicationIntegrationType.GuildInstall]: {oauth2InstallParams: null}})?.[0], {});
    assert.deepEqual(withUserInstall(null)?.[0], {});
    // Already installable on an account: nothing to change
    assert.equal(withUserInstall({[ApplicationIntegrationType.UserInstall]: {oauth2InstallParams: null}}), null);
});

test('account link: the application\'s commands only', () => {
    const url = new URL(userInstallUrl('1100000000000000000'));
    assert.equal(url.searchParams.get('integration_type'), '1');
    assert.equal(url.searchParams.get('scope'), 'applications.commands');
});

test('the Activity is launched only from the bot\'s private messages, never on a server', () => {
    const existing = [{type: 1, name: 'old'}, {type: 4, name: 'launch', handler: 2, contexts: [0, 1, 2]}];
    const body = commandsBody(existing) as {name: string; contexts: number[]}[];
    assert.deepEqual(body.map(c => c.name), [...COMMANDS.map(c => c.name), 'launch']);
    assert.deepEqual(body.at(-1)!.contexts, [InteractionContextType.BotDM]);
});
