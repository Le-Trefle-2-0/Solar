import {test} from "node:test";
import assert from "node:assert/strict";
import {
    amountInWords,
    articlesFor,
    DEFAULT_BILLING_CONFIG,
    documentNumber,
    donorAddressLines,
    missingForInvoices,
    missingForReceipts,
    numberInWords,
    parseBillingConfig,
    parisYear,
    receiptDonor,
} from "./billing";

test("numbers are written out the French way", () => {
    const cases: [number, string][] = [
        [0, "zéro"], [1, "un"], [16, "seize"], [17, "dix-sept"], [21, "vingt et un"], [22, "vingt-deux"],
        [70, "soixante-dix"], [71, "soixante et onze"], [72, "soixante-douze"], [80, "quatre-vingts"],
        [81, "quatre-vingt-un"], [90, "quatre-vingt-dix"], [91, "quatre-vingt-onze"], [99, "quatre-vingt-dix-neuf"],
        [100, "cent"], [101, "cent un"], [200, "deux cents"], [201, "deux cent un"], [280, "deux cent quatre-vingts"],
        [1000, "mille"], [1001, "mille un"], [2000, "deux mille"], [80_000, "quatre-vingt mille"],
        [200_000, "deux cent mille"], [1_000_000, "un million"], [2_500_000, "deux millions cinq cent mille"],
    ];
    for (const [n, words] of cases) assert.equal(numberInWords(n), words, String(n));
});

test("amounts read as euros and centimes", () => {
    assert.equal(amountInWords(100), "un euro");
    assert.equal(amountInWords(2000), "vingt euros");
    assert.equal(amountInWords(1250), "douze euros et cinquante centimes");
    assert.equal(amountInWords(101), "un euro et un centime");
    assert.equal(amountInWords(100_000_000), "un million d'euros");
});

test("documents are numbered per year, without gaps in the format", () => {
    assert.equal(documentNumber("F", 2026, 7), "F-2026-0007");
    assert.equal(documentNumber("RF", 2027, 12345), "RF-2027-12345");
    assert.equal(parisYear(new Date("2026-12-31T23:30:00Z")), 2027);
    assert.equal(parisYear(new Date("2026-12-31T22:30:00Z")), 2026);
});

test("a malformed configuration issues nothing", () => {
    assert.deepEqual(parseBillingConfig("nope"), DEFAULT_BILLING_CONFIG);
    const c = parseBillingConfig(JSON.stringify({invoices: {enabled: true, prefix: "f-1"}, receipts: {articles: ["200", "999"], quality: "x"}}));
    assert.equal(c.invoices.enabled, true);
    assert.equal(c.invoices.prefix, "F");
    assert.deepEqual(c.receipts.articles, ["200"]);
    assert.equal(c.receipts.quality, "general_interest");
    assert.equal(c.receipts.enabled, false);
});

test("what a document still needs is named", () => {
    assert.ok(missingForInvoices(DEFAULT_BILLING_CONFIG).includes("son adresse"));
    const complete = {
        ...DEFAULT_BILLING_CONFIG,
        organization: {...DEFAULT_BILLING_CONFIG.organization, address: "1 rue X", postalCode: "75001", city: "Paris", purpose: "Écoute"},
        receipts: {...DEFAULT_BILLING_CONFIG.receipts, signatoryName: "A. B.", signatoryTitle: "Trésorier"},
    };
    assert.deepEqual(missingForInvoices(complete), []);
    assert.deepEqual(missingForReceipts(complete), []);
    assert.match(missingForReceipts({...complete, receipts: {...complete.receipts, quality: "public_utility"}}).join(), /décret/);
});

test("a receipt needs the donor's full address", () => {
    assert.equal(donorAddressLines({address: "1 rue X", postalCode: "75001", city: null}), null);
    assert.deepEqual(donorAddressLines({address: "1 rue X", postalCode: "75001", city: "Paris", country: "FRA"}), ["1 rue X", "75001 Paris"]);
    assert.deepEqual(donorAddressLines({address: "Rue Y 2", postalCode: "1000", city: "Bruxelles", country: "BEL"}), ["Rue Y 2", "1000 Bruxelles", "BEL"]);
});

test("the letter template's settings: defaults for older configurations, cleared values kept", () => {
    const old = parseBillingConfig(JSON.stringify({organization: {name: "Le Trèfle 2.0"}, receipts: {signatoryName: "A"}}));
    assert.equal(old.organization.tagline, DEFAULT_BILLING_CONFIG.organization.tagline);
    assert.equal(old.organization.legalForm, "Association loi 1901");
    assert.equal(old.receipts.letter, DEFAULT_BILLING_CONFIG.receipts.letter);
    assert.equal(old.receipts.signatoryEmail, "");
    const cleared = parseBillingConfig(JSON.stringify({organization: {tagline: "", legalForm: ""}, receipts: {letter: ""}}));
    assert.equal(cleared.organization.tagline, "");
    assert.equal(cleared.organization.legalForm, "");
    assert.equal(cleared.receipts.letter, "");
});

test("a receipt is made out to the company when there is one", () => {
    const address = {address: "1 rue X", postalCode: "75001", city: "Paris", country: "France"};
    const person = receiptDonor({...address, firstName: "Camille", lastName: "Exemple"});
    assert.deepEqual(person, {name: "Camille Exemple", addressLines: ["1 rue X", "75001 Paris"]});
    assert.deepEqual(articlesFor(person!, ["200", "978"]), ["200", "978"]);
    const donor = {...address, firstName: "Camille", companyName: "Exemple SAS", companyLegalForm: "SAS", companyNumber: "732829320"};
    const company = receiptDonor(donor);
    assert.deepEqual(company, {
        name: "Exemple SAS", addressLines: ["1 rue X", "75001 Paris"], company: {legalForm: "SAS", number: "732829320"},
    });
    assert.deepEqual(articlesFor(company!, ["200", "978"]), ["238 bis"]);
    // Incomplete: no receipt
    assert.equal(receiptDonor({...donor, companyNumber: null}), null);
    assert.equal(receiptDonor({...donor, companyLegalForm: null}), null);
    assert.equal(receiptDonor({...donor, city: ""}), null);
    assert.ok(receiptDonor({...donor, companyNumber: null, country: "Belgique"}));
    assert.equal(receiptDonor(address), null);
});
