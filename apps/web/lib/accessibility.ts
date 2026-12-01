/**
 * Display preferences of this device (Paramètres > Accessibilité), kept in the browser like the
 * theme. They are applied as attributes of <html>, which globals.css reads; the script in the root
 * layout applies them before the first paint.
 */

export type TextSize = 'normal' | 'large' | 'larger';
/** The site's font, Atkinson Hyperlegible (made for low vision) or OpenDyslexic. */
export type ReadingFont = 'default' | 'legible' | 'dyslexic';
/** Space between messages and the size of avatars in conversations. */
export type Density = 'comfortable' | 'compact';

export type AccessibilityPrefs = {
    textSize: TextSize;
    font: ReadingFont;
    density: Density;
    /** Animations and transitions off, whatever the system says. */
    reduceMotion: boolean;
    /** Darker secondary text and borders. */
    highContrast: boolean;
    underlineLinks: boolean;
    /** A thicker, always visible focus outline. */
    strongFocus: boolean;
};

export const ACCESSIBILITY_KEY = 'solar-accessibility';

export const DEFAULT_ACCESSIBILITY: AccessibilityPrefs = {
    textSize: 'normal',
    font: 'default',
    density: 'comfortable',
    reduceMotion: false,
    highContrast: false,
    underlineLinks: false,
    strongFocus: false,
};

export function readAccessibility(): AccessibilityPrefs {
    try {
        const saved = JSON.parse(localStorage.getItem(ACCESSIBILITY_KEY) ?? '{}');
        return {...DEFAULT_ACCESSIBILITY, ...(saved && typeof saved === 'object' ? saved : {})};
    } catch {
        return DEFAULT_ACCESSIBILITY;
    }
}

/** The attributes for these preferences: only the ones that differ from the default are set. */
export function accessibilityAttributes(prefs: AccessibilityPrefs): Record<string, string | null> {
    return {
        'data-text-size': prefs.textSize === 'normal' ? null : prefs.textSize,
        'data-font': prefs.font === 'default' ? null : prefs.font,
        'data-density': prefs.density === 'comfortable' ? null : prefs.density,
        'data-reduce-motion': prefs.reduceMotion ? 'on' : null,
        'data-contrast': prefs.highContrast ? 'high' : null,
        'data-underline-links': prefs.underlineLinks ? 'on' : null,
        'data-strong-focus': prefs.strongFocus ? 'on' : null,
    };
}

export function applyAccessibility(prefs: AccessibilityPrefs) {
    const root = document.documentElement;
    for (const [name, value] of Object.entries(accessibilityAttributes(prefs))) {
        if (value === null) root.removeAttribute(name);
        else root.setAttribute(name, value);
    }
}

export function saveAccessibility(prefs: AccessibilityPrefs) {
    try {
        localStorage.setItem(ACCESSIBILITY_KEY, JSON.stringify(prefs));
    } catch {
        // Private browsing without storage: applied for this visit only
    }
    applyAccessibility(prefs);
}

/** Changes some preferences, keeping the others as saved (two sections of the settings share them). */
export function updateAccessibility(patch: Partial<AccessibilityPrefs>): AccessibilityPrefs {
    const next = {...readAccessibility(), ...patch};
    saveAccessibility(next);
    return next;
}

/** Runs in <head> before the page is drawn: no flash of the default text size or motion. */
export const ACCESSIBILITY_SCRIPT = `(function(){try{var p=JSON.parse(localStorage.getItem(${JSON.stringify(ACCESSIBILITY_KEY)})||'{}'),r=document.documentElement;` +
    `if(p.textSize&&p.textSize!=='normal')r.setAttribute('data-text-size',p.textSize);` +
    `if(p.font&&p.font!=='default')r.setAttribute('data-font',p.font);` +
    `if(p.density&&p.density!=='comfortable')r.setAttribute('data-density',p.density);` +
    `if(p.reduceMotion)r.setAttribute('data-reduce-motion','on');` +
    `if(p.highContrast)r.setAttribute('data-contrast','high');` +
    `if(p.underlineLinks)r.setAttribute('data-underline-links','on');` +
    `if(p.strongFocus)r.setAttribute('data-strong-focus','on');}catch(e){}})();`;
