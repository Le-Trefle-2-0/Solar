import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

// Tailwind silently skips an @source path that does not exist, and the classes those files use
// then vanish from the CSS. npm decides where a package lands (the app's node_modules or the
// repository root), so a reinstall can move one: this fails instead.
test('every @source in globals.css points to an existing path', () => {
    const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '../app');
    const css = readFileSync(resolve(appDir, 'globals.css'), 'utf8');
    const sources = [...css.matchAll(/@source\s+"([^"]+)"/g)].map(m => m[1]);
    assert.ok(sources.length > 0);
    for (const source of sources) {
        assert.ok(existsSync(resolve(appDir, source)), `@source "${source}" does not exist`);
    }
});
