import {randomBytes, randomInt} from "crypto";

/** Server only: secrets and references of orders. */

const REFERENCE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

/** Short reference given to the buyer, without look-alike characters: "B-7K3Q9X". */
export function newOrderReference(): string {
    let s = "";
    for (let i = 0; i < 6; i++) s += REFERENCE_ALPHABET[randomInt(REFERENCE_ALPHABET.length)];
    return `B-${s}`;
}

/** Secret of an order's page. */
export const newAccessToken = () => randomBytes(24).toString("base64url");

