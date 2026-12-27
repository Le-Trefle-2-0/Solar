import {test} from "node:test";
import assert from "node:assert/strict";
import {followSiteDomain} from "./service-url";

test("on the site's own domain, the configured addresses", () => {
    assert.equal(followSiteDomain("https://api.letrefle.org", "https://letrefle.org", "letrefle.org"), "https://api.letrefle.org");
});

test("on the demo domain, the services named after it", () => {
    assert.equal(followSiteDomain("https://api.letrefle.org", "https://letrefle.org", "demo.letrefle.org"), "https://api.demo.letrefle.org");
    assert.equal(followSiteDomain("wss://ws.letrefle.org/socket", "https://letrefle.org", "demo.letrefle.org"), "wss://ws.demo.letrefle.org/socket");
    assert.equal(followSiteDomain("https://letrefle.org", "https://letrefle.org", "demo.letrefle.org"), "https://demo.letrefle.org");
});

test("an address of another domain, or nothing configured, is kept", () => {
    assert.equal(followSiteDomain("https://status.example.org", "https://letrefle.org", "demo.letrefle.org"), "https://status.example.org");
    assert.equal(followSiteDomain("", "https://letrefle.org", "demo.letrefle.org"), "");
    assert.equal(followSiteDomain("http://localhost:3001", "http://localhost:3000", "localhost:3000"), "http://localhost:3001");
});
