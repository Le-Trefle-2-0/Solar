/**
 * A readable name for the device behind a session, from its user agent, for the "Sessions
 * actives" list. Solar's own apps first: the iPhone app sends "Solar/<build> CFNetwork/… Darwin/…",
 * the desktop app adds "SolarDesktop/<version>" to its webview's user agent.
 */

export type DeviceKind = 'phone' | 'computer';

export type Device = { label: string; kind: DeviceKind; app: boolean };

function system(ua: string): { name: string; kind: DeviceKind } | null {
    if (/iPhone/.test(ua)) return {name: 'iPhone', kind: 'phone'};
    if (/iPad/.test(ua)) return {name: 'iPad', kind: 'phone'};
    if (/Android/.test(ua)) return {name: 'Android', kind: 'phone'};
    if (/Windows/.test(ua)) return {name: 'Windows', kind: 'computer'};
    if (/Macintosh|Mac OS X/.test(ua)) return {name: 'macOS', kind: 'computer'};
    if (/CrOS/.test(ua)) return {name: 'ChromeOS', kind: 'computer'};
    if (/Linux/.test(ua)) return {name: 'Linux', kind: 'computer'};
    return null;
}

function browser(ua: string): string | null {
    if (/Edg(e|A|iOS)?\//.test(ua)) return 'Edge';
    if (/OPR\/|Opera/.test(ua)) return 'Opera';
    if (/SamsungBrowser\//.test(ua)) return 'Samsung Internet';
    if (/Firefox\/|FxiOS\//.test(ua)) return 'Firefox';
    if (/Chrome\/|CriOS\//.test(ua)) return 'Chrome';
    if (/Safari\//.test(ua) && /Version\//.test(ua)) return 'Safari';
    return null;
}

export function describeDevice(userAgent: string | null | undefined): Device {
    const ua = userAgent ?? '';
    if (!ua) return {label: 'Appareil inconnu', kind: 'computer', app: false};

    // iPhone app (Expo): the app's name and build, then the system's network stack
    if (/^Solar\/\d+ CFNetwork\//.test(ua) && /Darwin\//.test(ua)) {
        return {label: 'Application Solar · iPhone', kind: 'phone', app: true};
    }
    // Android app: React Native's network stack, which only names itself
    if (/^okhttp\//.test(ua)) return {label: 'Application Solar · Android', kind: 'phone', app: true};
    if (/SolarDesktop\//.test(ua)) {
        const os = system(ua);
        return {label: `Application Solar · ${os?.name ?? 'ordinateur'}`, kind: 'computer', app: true};
    }

    const os = system(ua);
    const name = browser(ua);
    if (name && os) return {label: `${name} · ${os.name}`, kind: os.kind, app: false};
    if (name || os) return {label: (name ?? os?.name)!, kind: os?.kind ?? 'computer', app: false};
    return {label: 'Appareil inconnu', kind: 'computer', app: false};
}
