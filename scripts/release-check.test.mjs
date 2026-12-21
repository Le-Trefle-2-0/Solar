import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readiness} from './release-check.mjs';

const ok = {version: '1.1.0', base: '1.0.8', changelogProblems: [], milestone: 'Release 1.1.0', openIssues: []};

test('ready: version above stable, Nouveautés written, milestone closed', () => {
    const r = readiness(ok);
    assert.deepEqual(r.errors, []);
    assert.deepEqual(r.warnings, []);
    assert.equal(r.lines.filter(l => l.startsWith('- ✅')).length, 3);
});

test('a version not above stable blocks: no release would be made', () => {
    for (const base of ['1.1.0', '1.2.0']) {
        const r = readiness({...ok, base});
        assert.equal(r.errors.length, 1);
        assert.match(r.errors[0], /Actions › Release/);
    }
});

test('the Nouveautés not written block, each problem said', () => {
    const r = readiness({...ok, changelogProblems: ['a', 'b']});
    assert.deepEqual(r.errors, ['a', 'b']);
    assert.ok(r.lines.some(l => l.includes('2 problèmes')));
});

test('issues left in the milestone only warn, one by one', () => {
    const r = readiness({...ok, openIssues: [{number: 307, title: 'Bot : bascule'}, {number: 23, title: 'Fix typo'}]});
    assert.deepEqual(r.errors, []);
    assert.equal(r.warnings.length, 2);
    assert.match(r.warnings[0], /#307 « Bot : bascule »/);
});

test('without the milestone or stable\'s version, nothing blocks', () => {
    const r = readiness({...ok, base: null, milestone: null, openIssues: null});
    assert.deepEqual(r.errors, []);
    assert.ok(r.lines.some(l => l.includes('non vérifié')));
});
