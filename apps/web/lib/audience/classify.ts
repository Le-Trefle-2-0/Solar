/**
 * Audience du site: how a hit of the public site is described before it is stored. Pure functions,
 * tested on their own (classify.test.ts). Nothing here reads or keeps the IP address: the country
 * comes from the browser's time zone, the device from its user agent, the source from the
 * referring site's host name and the campaign parameters of the address.
 */

export type Source = "direct" | "search" | "ai" | "social" | "site" | "email" | "ads" | "campaign";
export type Device = "mobile" | "tablet" | "desktop";

export const SOURCE_LABELS: Record<Source, string> = {
    direct: "Accès direct",
    search: "Moteurs de recherche",
    ai: "Assistants IA",
    social: "Réseaux sociaux",
    site: "Sites externes",
    email: "E-mail et newsletter",
    ads: "Publicité",
    campaign: "Campagnes",
};

export const DEVICE_LABELS: Record<Device, string> = {mobile: "Téléphone", tablet: "Tablette", desktop: "Ordinateur"};

/** A visit is a tab's pages until it stays idle this long. */
export const VISIT_IDLE_MS = 30 * 60 * 1000;
/** Time on a page is capped: a tab left open overnight says nothing about reading. */
export const MAX_PAGE_DURATION_MS = 30 * 60 * 1000;
/** Visits and their pages are erased this many months after they began. */
export const AUDIENCE_RETENTION_MONTHS = 25;

/**
 * The sections never counted: the volunteers' space, sign-in, settings, calls and the API. The
 * listening chat opens in a window over the public pages and is never counted either.
 */
// /discord: the écoute inside Discord (its Activity); /candidature: a person's private application link
const EXCLUDED = ["/app", "/auth", "/settings", "/vocal", "/api", "/_next", "/discord", "/candidature"];

export function isCountedPath(path: string): boolean {
    if (!path.startsWith("/")) return false;
    return !EXCLUDED.some(p => path === p || path.startsWith(p + "/"));
}

/**
 * The path as stored: no query string nor fragment, at most 255 characters, an order's number
 * replaced (only its buyer should know it), and any long token-like segment too (a link received
 * by e-mail that ends on a page that does not exist).
 */
export function normalisePath(raw: string): string | null {
    let path = raw.split(/[?#]/)[0] || "/";
    try {
        path = decodeURI(path);
    } catch {
        // Kept encoded
    }
    if (!isCountedPath(path)) return null;
    path = path.replace(/^\/boutique\/commande\/[^/]+/, "/boutique/commande/…");
    path = path.split("/").map(s => /^[A-Za-z0-9_-]{24,}$/.test(s) && /\d/.test(s) ? "…" : s).join("/");
    if (path.length > 1) path = path.replace(/\/+$/, "");
    return path.slice(0, 255) || "/";
}

const SEARCH = [
    /(^|\.)google\.[a-z.]+$/, /(^|\.)bing\.com$/, /(^|\.)duckduckgo\.com$/, /(^|\.)qwant\.com$/, /(^|\.)ecosia\.org$/,
    /(^|\.)search\.yahoo\.com$/, /(^|\.)yahoo\.com$/, /(^|\.)yandex\.[a-z]+$/, /(^|\.)baidu\.com$/, /(^|\.)startpage\.com$/,
    /^search\.brave\.com$/, /(^|\.)lilo\.org$/, /(^|\.)search\.lilo\.org$/, /(^|\.)naver\.com$/, /(^|\.)seznam\.cz$/,
];
const AI = [
    /(^|\.)chatgpt\.com$/, /(^|\.)chat\.openai\.com$/, /(^|\.)perplexity\.ai$/, /(^|\.)claude\.ai$/, /^gemini\.google\.com$/,
    /^copilot\.microsoft\.com$/, /(^|\.)mistral\.ai$/, /(^|\.)you\.com$/, /(^|\.)deepseek\.com$/,
];
const SOCIAL = [
    /(^|\.)facebook\.com$/, /^fb\.me$/, /(^|\.)instagram\.com$/, /^t\.co$/, /(^|\.)twitter\.com$/, /(^|\.)x\.com$/,
    /(^|\.)linkedin\.com$/, /^lnkd\.in$/, /(^|\.)youtube\.com$/, /^youtu\.be$/, /(^|\.)tiktok\.com$/, /(^|\.)reddit\.com$/,
    /(^|\.)pinterest\.[a-z.]+$/, /(^|\.)discord\.com$/, /^discord\.gg$/, /(^|\.)discordapp\.com$/, /(^|\.)snapchat\.com$/,
    /(^|\.)threads\.net$/, /(^|\.)bsky\.app$/, /(^|\.)whatsapp\.com$/, /^wa\.me$/, /^t\.me$/, /(^|\.)telegram\.org$/,
    /(^|\.)twitch\.tv$/, /(^|\.)mastodon\.[a-z]+$/, /(^|\.)linktr\.ee$/,
];
const MAIL = [
    /(^|\.)mail\.google\.com$/, /(^|\.)outlook\.(live|office|office365)\.com$/, /(^|\.)mail\.yahoo\.com$/, /(^|\.)mail\.proton\.me$/,
    /(^|\.)webmail\./, /(^|\.)mail\.orange\.fr$/, /(^|\.)laposte\.net$/, /(^|\.)zimbra\./,
];
/** Android apps send their package as referrer (android-app://…) */
const ANDROID_APPS: Record<string, Source> = {
    "com.google.android.googlequicksearchbox": "search",
    "com.google.android.gm": "email",
    "com.microsoft.office.outlook": "email",
    "com.facebook.katana": "social",
    "com.instagram.android": "social",
    "com.twitter.android": "social",
    "com.linkedin.android": "social",
    "com.discord": "social",
    "com.zhiliaoapp.musically": "social",
    "org.telegram.messenger": "social",
    "com.whatsapp": "social",
    "com.openai.chatgpt": "ai",
};

/** The referring site's host, "www." removed; null for none, ours or an unreadable one. */
export function referrerHost(referrer: string | null | undefined, ownHosts: readonly string[]): string | null {
    if (!referrer) return null;
    let url: URL;
    try {
        url = new URL(referrer);
    } catch {
        return null;
    }
    if (url.protocol === "android-app:") return `android-app:${url.hostname}`.slice(0, 100);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (!host || ownHosts.some(h => host === h.replace(/^www\./, ""))) return null;
    return host.slice(0, 100);
}

export type Campaign = {source?: string | null; medium?: string | null; campaign?: string | null; ads?: boolean};

const clean = (v: string | null | undefined) => {
    const s = (v ?? "").trim().toLowerCase().slice(0, 100);
    return s || null;
};

/** The campaign parameters of an address (utm_source, utm_medium, utm_campaign) and whether an ad click brought it. */
export function campaignOf(search: string): Campaign {
    const q = new URLSearchParams(search);
    return {
        source: clean(q.get("utm_source")),
        medium: clean(q.get("utm_medium")),
        campaign: clean(q.get("utm_campaign")),
        // Only that there is one: the click identifier itself is never read nor kept. Not fbclid,
        // which Facebook adds to every link shared there, paid or not
        ads: q.has("gclid") || q.has("gbraid") || q.has("wbraid") || q.has("msclkid"),
    };
}

const matches = (host: string, list: RegExp[]) => list.some(r => r.test(host));

/** Where a visit came from. */
export function sourceOf(host: string | null, campaign: Campaign = {}): Source {
    const medium = campaign.medium ?? "";
    if (campaign.ads || /^(cpc|ppc|paid|paidsearch|paid_social|display|ads?)$/.test(medium)) return "ads";
    if (/^(e-?mail|newsletter)$/.test(medium) || campaign.source === "newsletter") return "email";
    if (host?.startsWith("android-app:")) {
        const app = ANDROID_APPS[host.slice("android-app:".length)];
        if (app) return app;
    }
    if (host && matches(host, AI)) return "ai";
    // Before the search engines: mail.google.com is a mailbox
    if (host && matches(host, MAIL)) return "email";
    if (host && matches(host, SEARCH)) return "search";
    if (host && matches(host, SOCIAL)) return "social";
    if (/^(social|social-media|socialmedia)$/.test(medium)) return "social";
    if (campaign.source || campaign.medium || campaign.campaign) return "campaign";
    if (host) return "site";
    return "direct";
}

/** Crawlers, previews, monitoring and headless browsers: not counted. */
export function isBot(ua: string | null | undefined): boolean {
    if (!ua) return true;
    return /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|embedly|preview|headless|lighthouse|pagespeed|gtmetrix|pingdom|uptime|monitor|curl|wget|python|httpclient|axios|node-fetch|go-http|java\/|scrapy|phantomjs|selenium|puppeteer|playwright/i.test(ua);
}

/** Chrome's major version at a date: a new one about every four weeks (131 on 12 November 2024). */
export function currentChromeVersion(now = new Date()): number {
    return 131 + Math.floor((now.getTime() - Date.UTC(2024, 10, 12)) / (28 * 24 * 3600_000));
}

/** Chromium versions this far behind (more than two years) are robots' disguises, not people's browsers. */
const CHROME_VERSIONS_BEHIND = 30;

export type HitRequest = {
    userAgent: string | null | undefined;
    /** Accept-Language: every browser sends one, many robots none */
    acceptLanguage?: string | null;
    /** Sec-Fetch-Site: a hit sent from another site's page is not one of our visits */
    fetchSite?: string | null;
};

/**
 * Whether a hit comes from a program rather than a person: a robot that says so, a request without
 * the headers every browser sends, from another site, or a Chrome years out of date (the user
 * agent most scrapers copy). Data-centre robots that run the pages' scripts are mostly stopped in
 * the browser (components/audience-tracker.tsx: nothing is sent before a sign of a person).
 */
export function looksAutomated(req: HitRequest, now = new Date()): boolean {
    const ua = req.userAgent;
    if (isBot(ua) || !ua) return true;
    if (!req.acceptLanguage?.trim()) return true;
    if (req.fetchSite && req.fetchSite !== "same-origin") return true;
    const chrome = /(?:Chrome|CriOS)\/(\d+)\./.exec(ua);
    if (chrome && Number(chrome[1]) < currentChromeVersion(now) - CHROME_VERSIONS_BEHIND) return true;
    return false;
}

/** Robots in data centres run on universal time; people's devices are set to where they live. */
export const isServerTimezone = (tz: string | null | undefined) => !!tz && /^(UTC|GMT|Etc\/.*|Universal|Zulu)$/i.test(tz);

/** The kind of device, from the user agent (and Client Hints' "mobile" flag when sent). */
export function deviceOf(ua: string, mobileHint?: string | null): Device {
    if (/iPad|Tablet|PlayBook|Silk|Kindle|SM-T\d|Nexus (7|9|10)/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) return "tablet";
    if (mobileHint === "?1" || /Mobi|iPhone|iPod|Android|Windows Phone|BlackBerry|Opera Mini/i.test(ua)) return "mobile";
    return "desktop";
}

export function browserOf(ua: string): string | null {
    const rules: [RegExp, string][] = [
        [/SamsungBrowser\//, "Samsung Internet"], [/OPR\/|Opera/, "Opera"], [/Edg(A|iOS)?\//, "Edge"],
        [/YaBrowser\//, "Yandex"], [/Vivaldi\//, "Vivaldi"], [/DuckDuckGo\//, "DuckDuckGo"], [/Brave/, "Brave"],
        [/FxiOS\/|Firefox\//, "Firefox"], [/CriOS\/|Chrome\//, "Chrome"], [/Version\/[\d.]+.*Safari\//, "Safari"],
        [/Safari\//, "Safari"],
    ];
    for (const [re, name] of rules) if (re.test(ua)) return name;
    return null;
}

export function osOf(ua: string): string | null {
    const rules: [RegExp, string][] = [
        [/iPhone|iPad|iPod/, "iOS"], [/Android/, "Android"], [/Windows/, "Windows"], [/CrOS/, "ChromeOS"],
        [/Mac OS X|Macintosh/, "macOS"], [/Linux/, "Linux"],
    ];
    for (const [re, name] of rules) if (re.test(ua)) return name;
    return null;
}

/** The browser's language, two lowercase letters. */
export function languageOf(lang: string | null | undefined): string | null {
    const m = (lang ?? "").match(/^([a-zA-Z]{2,3})(?:[-_]|$)/);
    return m ? m[1].toLowerCase().slice(0, 5) : null;
}

/**
 * The country of a time zone (IANA name, as Intl gives it), for the zones the association's
 * visitors are likely to use: France and its overseas territories, the French-speaking countries
 * and Europe. Others give their continent ("Europe", "America"…).
 */
const ZONE_COUNTRY: Record<string, string> = {
    "Europe/Paris": "FR", "Europe/Monaco": "MC", "Europe/Brussels": "BE", "Europe/Luxembourg": "LU", "Europe/Zurich": "CH",
    "Europe/Busingen": "DE", "Europe/Berlin": "DE", "Europe/London": "GB", "Europe/Dublin": "IE", "Europe/Madrid": "ES",
    "Atlantic/Canary": "ES", "Europe/Andorra": "AD", "Europe/Lisbon": "PT", "Atlantic/Madeira": "PT", "Atlantic/Azores": "PT",
    "Europe/Rome": "IT", "Europe/Amsterdam": "NL", "Europe/Vienna": "AT", "Europe/Prague": "CZ", "Europe/Warsaw": "PL",
    "Europe/Copenhagen": "DK", "Europe/Stockholm": "SE", "Europe/Oslo": "NO", "Europe/Helsinki": "FI", "Europe/Athens": "GR",
    "Europe/Bucharest": "RO", "Europe/Budapest": "HU", "Europe/Sofia": "BG", "Europe/Kiev": "UA", "Europe/Kyiv": "UA",
    "Europe/Istanbul": "TR", "Europe/Moscow": "RU", "Europe/Belgrade": "RS", "Europe/Zagreb": "HR", "Europe/Ljubljana": "SI",
    "Europe/Bratislava": "SK", "Europe/Vilnius": "LT", "Europe/Riga": "LV", "Europe/Tallinn": "EE", "Europe/Malta": "MT",
    "Asia/Nicosia": "CY", "Europe/Nicosia": "CY",
    // French overseas departments and territories
    "Indian/Reunion": "RE", "Indian/Mayotte": "YT", "America/Guadeloupe": "GP", "America/Martinique": "MQ",
    "America/Cayenne": "GF", "America/Miquelon": "PM", "America/St_Barthelemy": "BL", "America/Marigot": "MF",
    "Pacific/Noumea": "NC", "Pacific/Tahiti": "PF", "Pacific/Marquesas": "PF", "Pacific/Gambier": "PF", "Pacific/Wallis": "WF",
    "Indian/Kerguelen": "TF",
    // French-speaking Africa, Maghreb, Middle East
    "Africa/Casablanca": "MA", "Africa/Algiers": "DZ", "Africa/Tunis": "TN", "Africa/Dakar": "SN", "Africa/Abidjan": "CI",
    "Africa/Bamako": "ML", "Africa/Ouagadougou": "BF", "Africa/Niamey": "NE", "Africa/Lome": "TG", "Africa/Porto-Novo": "BJ",
    "Africa/Conakry": "GN", "Africa/Douala": "CM", "Africa/Libreville": "GA", "Africa/Brazzaville": "CG",
    "Africa/Kinshasa": "CD", "Africa/Lubumbashi": "CD", "Africa/Bangui": "CF", "Africa/Ndjamena": "TD",
    "Africa/Nouakchott": "MR", "Africa/Djibouti": "DJ", "Indian/Antananarivo": "MG", "Indian/Comoro": "KM",
    "Indian/Mauritius": "MU", "Indian/Mahe": "SC", "Africa/Kigali": "RW", "Africa/Bujumbura": "BI", "Africa/Cairo": "EG",
    "Africa/Johannesburg": "ZA", "Africa/Lagos": "NG", "Asia/Beirut": "LB", "Asia/Jerusalem": "IL",
    // The Americas
    "America/Montreal": "CA", "America/Toronto": "CA", "America/Vancouver": "CA", "America/Halifax": "CA",
    "America/Winnipeg": "CA", "America/Edmonton": "CA", "America/Moncton": "CA", "America/St_Johns": "CA",
    "America/New_York": "US", "America/Chicago": "US", "America/Denver": "US", "America/Los_Angeles": "US",
    "America/Phoenix": "US", "America/Anchorage": "US", "Pacific/Honolulu": "US", "America/Port-au-Prince": "HT",
    "America/Mexico_City": "MX", "America/Sao_Paulo": "BR", "America/Argentina/Buenos_Aires": "AR",
    "America/Bogota": "CO", "America/Lima": "PE", "America/Santiago": "CL",
    // Asia, Oceania
    "Asia/Tokyo": "JP", "Asia/Shanghai": "CN", "Asia/Hong_Kong": "HK", "Asia/Singapore": "SG", "Asia/Kolkata": "IN",
    "Asia/Dubai": "AE", "Asia/Bangkok": "TH", "Asia/Ho_Chi_Minh": "VN", "Asia/Saigon": "VN", "Asia/Phnom_Penh": "KH",
    "Asia/Vientiane": "LA", "Asia/Seoul": "KR", "Australia/Sydney": "AU", "Australia/Melbourne": "AU",
    "Pacific/Auckland": "NZ", "Indian/Maldives": "MV",
};

/** The country (ISO code) of a time zone, its continent when the zone is not listed, null when unreadable. */
export function regionOfTimezone(tz: string | null | undefined): string | null {
    if (!tz || !/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(tz)) return null;
    if (ZONE_COUNTRY[tz]) return ZONE_COUNTRY[tz];
    const continent = tz.split("/")[0];
    return ["Europe", "Africa", "America", "Asia", "Australia", "Pacific", "Indian", "Atlantic", "Antarctica"].includes(continent)
        ? continent
        : null;
}

const CONTINENTS: Record<string, string> = {
    Europe: "Europe (autre pays)", Africa: "Afrique (autre pays)", America: "Amériques (autre pays)",
    Asia: "Asie (autre pays)", Australia: "Australie", Pacific: "Pacifique (autre)", Indian: "Océan Indien (autre)",
    Atlantic: "Atlantique (autre)", Antarctica: "Antarctique",
};

/** A region as shown: the country's French name, or the continent. */
export function regionLabel(region: string | null): string {
    if (!region) return "Inconnue";
    if (CONTINENTS[region]) return CONTINENTS[region];
    try {
        return new Intl.DisplayNames(["fr"], {type: "region"}).of(region) ?? region;
    } catch {
        return region;
    }
}

export function languageLabel(language: string | null): string {
    if (!language) return "Inconnue";
    try {
        const name = new Intl.DisplayNames(["fr"], {type: "language"}).of(language) ?? language;
        return name.charAt(0).toUpperCase() + name.slice(1);
    } catch {
        return language;
    }
}
