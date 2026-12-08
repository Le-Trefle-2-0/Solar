import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
    compareVersions,
    getCargoLockVersion,
    getCargoTomlVersion,
    getExpoVersion,
    getJsonVersion,
    nextVersion,
    setCargoLockVersion,
    setCargoTomlVersion,
    setExpoVersion,
    setJsonVersion,
} from './version.mjs';

test('next version: patch, minor, major, exact, never lower', () => {
    assert.equal(nextVersion('1.2.3', 'patch'), '1.2.4');
    assert.equal(nextVersion('1.2.3', 'minor'), '1.3.0');
    assert.equal(nextVersion('1.2.3', 'major'), '2.0.0');
    assert.equal(nextVersion('1.2.3', '1.10.0'), '1.10.0');
    assert.throws(() => nextVersion('1.2.3', '1.2.2'));
    assert.throws(() => nextVersion('1.2.3', 'beta'));
});

test('each file: only the version changes, the rest is kept as it is', () => {
    const pkg = '{\n  "name": "web",\n  "version": "0.1.0",\n  "dependencies": {"x": "1.0.0"}\n}\n';
    assert.equal(setJsonVersion(pkg, '1.0.0'), pkg.replace('"version": "0.1.0"', '"version": "1.0.0"'));
    assert.equal(getJsonVersion(setJsonVersion(pkg, '1.0.0')), '1.0.0');

    const toml = '[package]\nname = "solar-desktop"\nversion = "0.1.0"\n\n[dependencies]\ntauri = { version = "2.13" }\n';
    assert.equal(getCargoTomlVersion(setCargoTomlVersion(toml, '1.0.0')), '1.0.0');
    assert.ok(setCargoTomlVersion(toml, '1.0.0').includes('tauri = { version = "2.13" }'));

    const lock = '[[package]]\nname = "serde"\nversion = "1.0.0"\n\n[[package]]\nname = "solar-desktop"\r\nversion = "0.1.0"\n';
    const lockAfter = setCargoLockVersion(lock, 'solar-desktop', '1.0.1');
    assert.equal(getCargoLockVersion(lockAfter, 'solar-desktop'), '1.0.1');
    assert.equal(getCargoLockVersion(lockAfter, 'serde'), '1.0.0');

    const app = '{\n  "expo": {\n    "name": "Solar",\n    "version": "1.0.0",\n    "runtimeVersion": {"policy": "fingerprint"}\n  }\n}\n';
    assert.equal(getExpoVersion(setExpoVersion(app, '1.1.0')), '1.1.0');
});

test('versions compared number by number, not as text', () => {
    assert.ok(compareVersions('1.0.6', '1.0.5') > 0);
    assert.equal(compareVersions('1.0.5', '1.0.5'), 0);
    assert.ok(compareVersions('1.0.4', '1.0.5') < 0);
    assert.ok(compareVersions('1.0.10', '1.0.9') > 0);
    assert.ok(compareVersions('1.1.0', '1.0.99') > 0);
    assert.ok(compareVersions('2.0.0', '1.99.99') > 0);
});
