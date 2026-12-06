/**
 * Minutes before a permanence's end when new écoutes stop: same default and bounds as the API
 * (apps/api/src/lib/permanenceStatus.ts). 0: until the end.
 */
export const DEFAULT_RECEPTION_CUTOFF = 15;
export const MAX_RECEPTION_CUTOFF = 120;

/** The stored value, the default when unset or unreadable. */
export function parseCutoff(value: string | null | undefined): number {
    if (value === null || value === undefined || value.trim() === "") return DEFAULT_RECEPTION_CUTOFF;
    const n = Number(value);
    return Number.isInteger(n) && n >= 0 && n <= MAX_RECEPTION_CUTOFF ? n : DEFAULT_RECEPTION_CUTOFF;
}
