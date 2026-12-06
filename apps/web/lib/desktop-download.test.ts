import {test} from "node:test";
import assert from "node:assert/strict";
import {DOWNLOADED_MS, desktopOsFor, offerDue, pickInstaller} from "./desktop-download";

const UA = {
    windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
    mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
    iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    android: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36",
    androidTablet: "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
    linux: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
    chromebook: "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
};

test("offered on Windows and macOS computers only", () => {
    assert.equal(desktopOsFor(UA.windows), "windows");
    assert.equal(desktopOsFor(UA.mac), "mac");
    for (const ua of [UA.iphone, UA.android, UA.androidTablet, UA.linux, UA.chromebook, "", null]) assert.equal(desktopOsFor(ua), null, String(ua));
    // An iPad says "Macintosh", but has a touch screen
    assert.equal(desktopOsFor(UA.mac, 5), null);
    // Nor in the desktop app itself
    assert.equal(desktopOsFor(`${UA.windows} SolarDesktop/1.0.5`), null);
});

test("the installer of the latest release for each system", () => {
    const base = "https://github.com/Le-Trefle-2-0/Solar/releases/download/v1.0.5";
    const assets = ["latest.json", "Solar-Android.apk", "Solar.app.tar.gz", "Solar.app.tar.gz.sig", "Solar_1.0.5_universal.dmg", "Solar_1.0.5_x64-setup.exe", "Solar_1.0.5_x64-setup.exe.sig"]
        .map(name => ({name, browser_download_url: `${base}/${name}`}));
    assert.equal(pickInstaller(assets, "windows"), `${base}/Solar_1.0.5_x64-setup.exe`);
    assert.equal(pickInstaller(assets, "mac"), `${base}/Solar_1.0.5_universal.dmg`);
    assert.equal(pickInstaller(assets.filter(a => !a.name.endsWith(".dmg")), "mac"), null);
    assert.equal(pickInstaller([{name: "x-setup.exe", browser_download_url: "https://evil.example/x-setup.exe"}], "windows"), null);
    assert.equal(pickInstaller(null, "windows"), null);
});

test("the offer comes back once its date has passed", () => {
    const now = 1_800_000_000_000;
    assert.equal(offerDue(null, now), true);
    assert.equal(offerDue(String(now + DOWNLOADED_MS), now), false);
    assert.equal(offerDue(String(now - 1), now), true);
    assert.equal(offerDue("n'importe quoi", now), true);
});
