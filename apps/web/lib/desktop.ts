/**
 * Bridge to the Solar desktop app (apps/desktop). In a browser every call is a no-op: isDesktop()
 * is false and the rest returns quietly.
 *
 * The app exposes a handful of commands, to Solar's own server only (see apps/desktop/src-tauri).
 */

type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

function invoker(): Invoke | null {
    if (typeof window === 'undefined') return null;
    const tauri = (window as unknown as { __TAURI__?: { core?: { invoke?: Invoke } } }).__TAURI__;
    return tauri?.core?.invoke ?? null;
}

export function isDesktop(): boolean {
    return invoker() !== null;
}

type Result<T> = { ok: true, value: T } | { ok: false, error: string };

/** Commands that succeed without a value resolve to null: success is `ok`, not the value. */
async function call<T>(command: string, args?: Record<string, unknown>): Promise<Result<T>> {
    const invoke = invoker();
    if (!invoke) return {ok: false, error: "pas dans l'application de bureau"};
    try {
        return {ok: true, value: await invoke<T>(command, args)};
    } catch (e) {
        console.warn(`[desktop] ${command} failed`, e);
        return {ok: false, error: typeof e === 'string' ? e : e instanceof Error ? e.message : JSON.stringify(e)};
    }
}

const pageActive = () => typeof document !== 'undefined' && document.visibilityState === 'visible' && document.hasFocus();

/** The app's answer, or its error (the test button shows it). */
export async function windowActiveCheck(): Promise<{ ok: true, active: boolean } | { ok: false, error: string }> {
    const result = await call<boolean>('window_active');
    return result.ok ? {ok: true, active: result.value} : {ok: false, error: result.error};
}

const valueOf = <T>(result: Result<T>): T | null => result.ok ? result.value : null;

/** Whether the volunteer is looking at the app: its window shown, not minimized, and in front. */
export async function isWindowActive(): Promise<boolean> {
    if (!isDesktop()) return pageActive();
    const active = await call<boolean>('window_active');
    // The app could not tell. Not the page's focus: inside the app it stays "focused" when the
    // window is minimized or behind another one. A notice too many beats a missed écoute.
    return active.ok ? active.value : false;
}

/** A native notification. Never put an écoute's content in it: it shows on the lock screen. */
export async function showNotification(title: string, body: string): Promise<boolean> {
    return (await call<null>('notify', {title, body})).ok;
}

/** From the settings: a notification right away, whatever the window; the error when refused. */
export async function sendTestNotification(): Promise<{ ok: true } | { ok: false, error: string }> {
    const result = await call<null>('notify', {
        title: 'Notification de test',
        body: 'Les notifications de Solar fonctionnent sur cet ordinateur.',
    });
    return result.ok ? {ok: true} : {ok: false, error: result.error};
}

export async function isAutostartEnabled(): Promise<boolean | null> {
    return valueOf(await call<boolean>('autostart_enabled'));
}

export async function setAutostart(enabled: boolean): Promise<boolean> {
    return (await call<null>('set_autostart', {enabled})).ok;
}

/**
 * What the window's close button does: true, it quits Solar; false (the default), Solar stays in
 * the tray. Null when the app is too old to know (the setting is then not offered).
 */
export async function closeQuits(): Promise<boolean | null> {
    return valueOf(await call<boolean>('close_quits'));
}

export async function setCloseQuits(enabled: boolean): Promise<boolean> {
    return (await call<null>('set_close_quits', {enabled})).ok;
}

export async function desktopVersion(): Promise<string | null> {
    return valueOf(await call<string>('app_version'));
}

/** Sent by the settings page when the volunteer changes their choices, read by DesktopNotifications. */
export const PREFERENCES_CHANGED_EVENT = 'solar:notification-preferences';
