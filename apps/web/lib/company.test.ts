import {test} from "node:test";
import assert from "node:assert/strict";
import {companyNumberLabel, companySchema, isCompanyNumber} from "./company";

const company = {
    name: "Exemple SAS", legalForm: "SAS", number: "732 829 320",
    address: "1 rue X", postalCode: "75001", city: "Paris", country: "France",
};

test("SIREN and SIRET are checked by their key", () => {
    assert.ok(isCompanyNumber("732829320"));
    assert.ok(isCompanyNumber("73282932000074"));
    assert.ok(isCompanyNumber("35600000000048"));
    // La Poste: not a Luhn number, its digits add up to a multiple of 5
    assert.ok(isCompanyNumber("35600000000001"));
    for (const wrong of ["", "732829321", "73282932000075", "7328293200", "000000000", "00000000000000", "abcdefghi"]) {
        assert.equal(isCompanyNumber(wrong), false, wrong);
    }
});

test("numbers are stored bare and printed in groups", () => {
    assert.equal(companySchema.parse(company).number, "732829320");
    assert.equal(companySchema.parse({...company, number: "732.829.320-00074"}).number, "73282932000074");
    assert.equal(companyNumberLabel("732829320"), "SIREN : 732 829 320");
    assert.equal(companyNumberLabel("73282932000074"), "SIRET : 732 829 320 00074");
});

test("a French company needs its number, one abroad does not", () => {
    assert.equal(companySchema.safeParse({...company, number: ""}).success, false);
    assert.equal(companySchema.safeParse({...company, number: "", country: ""}).success, false);
    assert.equal(companySchema.safeParse({...company, number: "", country: "Belgique"}).success, true);
    assert.equal(companySchema.safeParse({...company, number: "123", country: "Belgique"}).success, false);
    assert.equal(companySchema.safeParse({...company, legalForm: " "}).success, false);
});
