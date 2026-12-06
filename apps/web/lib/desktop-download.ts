/**
 * The desktop app's download, offered to members on a computer (components/desktop-app-offer.tsx,
 * Paramètres › À propos): which installer suits this computer, and the latest one on GitHub's
 * releases (app/api/desktop/download). Nothing on phones and tablets, nor in the desktop app itself.
 */

export type DesktopOs = "windows" | "mac";

export const RELEASES_URL = "https://github.com/Le-Trefle-2-0/Solar/releases/latest";
export const LATEST_RELEASE_API = "https://api.github.com/repos/Le-Trefle-2-0/Solar/releases/latest";

export const OS_LABELS: Record<DesktopOs, string> = {windows: "Windows", mac: "macOS"};

/**
 * The computer's system when an installer exists for it: Windows or macOS, never a phone or a
 * tablet (an iPad says "Macintosh" but has a touch screen), nor Linux or ChromeOS, nor the desktop
 * app itself.
 */
export function desktopOsFor(userAgent: string | null | undefined, maxTouchPoints = 0): DesktopOs | null {
    const ua = userAgent ?? "";
    if (!ua || /SolarDesktop\//.test(ua)) return null;
    if (/Android|iPhone|iPad|iPod|Mobile|CrOS/.test(ua)) return null;
    if (/Windows NT/.test(ua)) return "windows";
    if (/Macintosh|Mac OS X/.test(ua)) return maxTouchPoints > 1 ? null : "mac";
    return null;
}

export type ReleaseAsset = { name: string; browser_download_url: string };

/** The installer of a release for that system: the Windows setup, the macOS disk image. */
export function pickInstaller(assets: ReleaseAsset[] | null | undefined, os: DesktopOs): string | null {
    const pattern = os === "windows" ? /-setup\.exe$/i : /\.dmg$/i;
    const asset = (Array.isArray(assets) ? assets : []).find(a => typeof a?.name === "string" && pattern.test(a.name));
    const url = asset?.browser_download_url;
    return typeof url === "string" && url.startsWith("https://github.com/") ? url : null;
}

/** The offer on arrival, in localStorage: when it may come back */
export const OFFER_KEY = "solar.desktopOffer";
const DAY = 24 * 60 * 60 * 1000;
/** « Plus tard »: a month */
export const LATER_MS = 30 * DAY;
/** Downloaded: three months, the time to install it (an installed app no longer sees it) */
export const DOWNLOADED_MS = 90 * DAY;

export function offerDue(stored: string | null | undefined, now = Date.now()): boolean {
    const until = Number(stored);
    return !stored || !Number.isFinite(until) || until <= now;
}
