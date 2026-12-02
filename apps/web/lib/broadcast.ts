/** `options.userId`: that member's own connections only (room ignored). */
export async function broadcast(room: string | null, event: string, data: any, options: {userId?: string} = {}) {
    try {
        let base = process.env.WS_INTERNAL_URL || process.env.NEXT_PUBLIC_WS_URL || 'http://localhost:5000';
        if (base.startsWith('ws://')) base = 'http://' + base.slice('ws://'.length);
        if (base.startsWith('wss://')) base = 'https://' + base.slice('wss://'.length);
        const secret = process.env.WS_BROADCAST_SECRET;
        if (!secret) {
            console.error('[web] WS_BROADCAST_SECRET is not set, broadcast skipped');
            return;
        }

        console.log(`[web] Broadcasting event "${event}" to room "${room}"`);

        const response = await fetch(`${base}/broadcast`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-ws-secret': secret,
            },
            body: JSON.stringify({
                room,
                event,
                data,
                ...(options.userId ? {userId: options.userId} : {}),
            }),
        });

        if (!response.ok) {
            console.warn(`[web] Broadcast failed with status ${response.status}: ${await response.text()}`);
        } else {
            console.log(`[web] Broadcast of "${event}" successful`);
        }
    } catch (err) {
        console.warn('[web] Failed to broadcast:', err);
    }
}
