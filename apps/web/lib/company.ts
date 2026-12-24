import {z} from "zod";

/**
 * Paying in the name of a company (or any other legal person): what its invoice and its tax
 * receipt need. Shared by the public forms, the actions and the finance pages.
 */

/** Offered while typing; anything else may be typed. */
export const LEGAL_FORMS = ["SAS", "SASU", "SARL", "EURL", "SA", "SCI", "SNC", "SELARL", "Entreprise individuelle",
    "Société coopérative", "Association", "Fondation", "Fonds de dotation"];

/** France, however it is written (HelloAsso gives "FRA"); an address without a country is in France. */
export const isFrance = (country: string | null | undefined) => !country?.trim() || /^(fr|fra|france)$/i.test(country.trim());

/** A SIREN or SIRET as stored: digits only. */
export const normalizeCompanyNumber = (value: string) => value.replace(/[\s.\u00a0\u202f-]/g, "");

const digitSum = (digits: string) => [...digits].reduce((s, d) => s + Number(d), 0);

function luhn(digits: string): boolean {
    const total = [...digits].reverse().reduce((sum, d, i) => {
        const n = Number(d) * (i % 2 ? 2 : 1);
        return sum + (n > 9 ? n - 9 : n);
    }, 0);
    return total % 10 === 0;
}

/** A real SIREN (9 digits) or SIRET (14), by its check digit. */
export function isCompanyNumber(value: string): boolean {
    if (/^0+$/.test(value)) return false;
    if (/^\d{9}$/.test(value)) return luhn(value);
    if (!/^\d{14}$/.test(value) || !luhn(value.slice(0, 9))) return false;
    // La Poste's establishments follow their own rule
    return luhn(value) || (value.startsWith("356000000") && digitSum(value) % 5 === 0);
}

/** "SIREN : 732 829 320" or "SIRET : 732 829 320 00074" */
export function companyNumberLabel(value: string): string {
    const siren = value.slice(0, 9).replace(/(\d{3})(?=\d)/g, "$1 ");
    return value.length === 14 ? `SIRET : ${siren} ${value.slice(9)}` : `SIREN : ${siren}`;
}

const line = (max: number) => z.string().trim().max(max);

/** A company as typed in a form, with the address its documents carry. */
export const companySchema = z.object({
    name: line(200).min(1, "Dénomination de l'entreprise requise"),
    legalForm: line(100).min(1, "Forme juridique de l'entreprise requise"),
    number: z.string().max(40).transform(normalizeCompanyNumber),
    address: line(255).min(1, "Adresse de l'entreprise requise"),
    postalCode: line(20).min(1, "Code postal de l'entreprise requis"),
    city: line(120).min(1, "Ville de l'entreprise requise"),
    country: line(80),
}).superRefine((c, ctx) => {
    // A company abroad has no SIREN
    if (!c.number && !isFrance(c.country)) return;
    if (!isCompanyNumber(c.number)) {
        ctx.addIssue({code: "custom", path: ["number"], message: "SIREN (9 chiffres) ou SIRET (14 chiffres) invalide"});
    }
});

export type CompanyInput = z.input<typeof companySchema>;

export const EMPTY_COMPANY: CompanyInput = {name: "", legalForm: "", number: "", address: "", postalCode: "", city: "", country: "France"};
