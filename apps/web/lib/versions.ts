/** Solar's versions (x.y.z, one for the whole project: scripts/version.mjs) */

export const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

export const isVersion = (v: unknown): v is string => typeof v === "string" && SEMVER.test(v);

/** Negative, zero or positive, as a is lower than, equal to or higher than b */
export function compareVersions(a: string, b: string): number {
    const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
    for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
    return 0;
}

/** The version in service (set at build time from package.json); null in a build without it */
export function currentVersion(): string | null {
    const v = process.env.NEXT_PUBLIC_APP_VERSION;
    return isVersion(v) ? v : null;
}
