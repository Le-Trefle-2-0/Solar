/**
 * Inviting volunteers from a spreadsheet (Bénévoles > Inviter depuis un fichier): the file is read
 * in the administrator's browser and never sent anywhere; only the invitations are. These pure
 * functions turn its rows into names and e-mail addresses, so they are tested on their own.
 */

export type Grid = string[][];

/**
 * A CSV file's rows. The separator is the one the first line uses most (French Excel writes ";"),
 * quoted fields may hold separators, quotes ("") and line breaks.
 */
export function parseCsv(text: string): Grid {
    const clean = text.replace(/^﻿/, "");
    const firstLine = clean.split(/\r?\n/, 1)[0] ?? "";
    const separator = [";", ",", "\t"].map(s => ({s, n: firstLine.split(s).length - 1})).sort((a, b) => b.n - a.n)[0];
    const sep = separator.n > 0 ? separator.s : ",";

    const rows: Grid = [];
    let row: string[] = [];
    let field = "";
    let quoted = false;
    for (let i = 0; i < clean.length; i++) {
        const c = clean[i];
        if (quoted) {
            if (c === '"' && clean[i + 1] === '"') {
                field += '"';
                i++;
            } else if (c === '"') quoted = false;
            else field += c;
        } else if (c === '"' && field === "") quoted = true;
        else if (c === sep) {
            row.push(field);
            field = "";
        } else if (c === "\n" || c === "\r") {
            if (c === "\r" && clean[i + 1] === "\n") i++;
            row.push(field);
            rows.push(row);
            row = [];
            field = "";
        } else field += c;
    }
    if (field !== "" || row.length) {
        row.push(field);
        rows.push(row);
    }
    // Empty lines (often at the end) are not volunteers
    return rows.map(r => r.map(c => c.trim())).filter(r => r.some(c => c !== ""));
}

/** Which column holds what (index in the row), as the administrator confirms it. */
export type Mapping = {
    email: number | null;
    name: number | null;
    firstName: number | null;
    lastName: number | null;
    /** Whether the administrative file (documents) is asked of this volunteer: a yes/no column */
    documents: number | null;
};

const normalize = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]/g, "");

/** A first guess from the titles of the columns ("E-mail", "Prénom", "Nom de famille"…). */
export function guessMapping(header: string[]): Mapping {
    const find = (...names: string[]) => {
        const i = header.findIndex(h => names.includes(normalize(h)));
        return i === -1 ? null : i;
    };
    // Titles like "Validation admin", "Dossier à compléter", "Documents d'adhésion"
    const documents = header.findIndex(h => ["document", "adhesion", "validation", "dossier"].some(w => normalize(h).includes(w)));
    return {
        documents: documents === -1 ? null : documents,
        email: find("email", "mail", "courriel", "adressemail", "adresseemail", "adressemel", "emailaddress"),
        firstName: find("prenom", "firstname", "givenname"),
        lastName: find("nom", "nomdefamille", "lastname", "surname", "familyname"),
        name: find("nomcomplet", "fullname", "name", "identite", "prenometnom", "nomprenom"),
    };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const YES = new Set(["true", "vrai", "oui", "yes", "o", "y", "1", "x"]);
const NO = new Set(["false", "faux", "non", "no", "n", "0"]);

/**
 * A yes/no cell, as Excel (TRUE/FALSE, VRAI/FAUX, a ticked box) or a person (oui, non, x, 1, 0)
 * writes it: null when empty, undefined when it reads as neither.
 */
export function yesNo(cell: string): boolean | null | undefined {
    const v = cell.trim().toLowerCase().replace(/[✓✔☑]/g, "x");
    if (!v) return null;
    if (YES.has(v)) return true;
    if (NO.has(v)) return false;
    return undefined;
}

/** documents: the row's own answer (null: the column is not used or the cell is empty) */
export type Invitee = {line: number; name: string; email: string; documents: boolean | null};
export type Rejected = {line: number; reason: string};

/**
 * The invitations a sheet gives. Each row needs a valid e-mail address and a name (the "name"
 * column, or first and last names together); an address seen twice in the file, or already
 * holding an account, is left out, and so is a documents cell that is neither yes nor no.
 */
export function invitees(rows: Grid, mapping: Mapping, hasHeader: boolean, existing: Set<string> = new Set()): {
    valid: Invitee[];
    rejected: Rejected[];
} {
    const valid: Invitee[] = [];
    const rejected: Rejected[] = [];
    const seen = new Set<string>();
    const cell = (row: string[], i: number | null) => (i === null ? "" : (row[i] ?? "").trim());
    rows.forEach((row, index) => {
        if (hasHeader && index === 0) return;
        const line = index + 1;
        const email = cell(row, mapping.email).toLowerCase();
        const name = cell(row, mapping.name) || [cell(row, mapping.firstName), cell(row, mapping.lastName)].filter(Boolean).join(" ");
        if (!EMAIL.test(email)) return rejected.push({line, reason: email ? `Adresse invalide : ${email}` : "Pas d'adresse e-mail"});
        if (!name) return rejected.push({line, reason: "Pas de nom"});
        const documents = yesNo(cell(row, mapping.documents));
        if (documents === undefined) {
            return rejected.push({line, reason: `Documents : « ${cell(row, mapping.documents)} » n'est ni oui ni non`});
        }
        if (seen.has(email)) return rejected.push({line, reason: `En double dans le fichier : ${email}`});
        seen.add(email);
        if (existing.has(email)) return rejected.push({line, reason: `A déjà un compte : ${email}`});
        valid.push({line, name: name.slice(0, 120), email, documents});
    });
    return {valid, rejected};
}
