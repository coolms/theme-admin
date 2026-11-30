/**
 * A call's line, drawn from the structured notice the server sends with a call event (and with a conversation whose
 * last item is a call), never from its text: the words, the icon, and whether the call went wrong. A message with no
 * notice, or with a type or state this client does not know, keeps the server's text.
 */
export interface CallNotice {
    readonly type: 'call';
    readonly state: 'ended' | 'missed' | 'cancelled' | 'declined';
    readonly video: boolean;
    /** The talk time of an ended call; null when it never connected. */
    readonly durationSeconds: number | null;
}

const STATES: ReadonlySet<string> = new Set(['ended', 'missed', 'cancelled', 'declined']);

/** The notice as a call this client can draw; null for none, another type, or a state it does not know. */
export function callNoticeOf(raw: unknown): CallNotice | null {
    if (raw === null || typeof raw !== 'object') return null;
    const n = raw as Record<string, unknown>;
    if (n['type'] !== 'call' || typeof n['state'] !== 'string' || !STATES.has(n['state'])) return null;
    const seconds = n['durationSeconds'];

    return {
        type: 'call',
        state: n['state'] as CallNotice['state'],
        video: n['video'] === true,
        durationSeconds: typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0 ? Math.floor(seconds) : null,
    };
}

/**
 * A call's length with its units, never a clock time: 45 "45 s", 180 "3 min", 185 "3 min 5 s", 3600 "1 h",
 * 4335 "1 h 12 min" (an hour or more leaves out the seconds).
 */
export function callDuration(seconds: number): string {
    const s = Math.max(0, Math.floor(seconds));
    if (s < 60) return `${s} s`;
    const h = Math.floor(s / 3600);
    const min = Math.floor((s % 3600) / 60);
    if (h > 0) return min > 0 ? `${h} h ${min} min` : `${h} h`;
    const rest = s % 60;

    return rest > 0 ? `${min} min ${rest} s` : `${min} min`;
}

/** The call's words: "Call ended · 3 min 5 s", "Missed call", "Video call cancelled" and so on. */
export function callWords(n: CallNotice): string {
    const call = n.video ? 'Video call' : 'Call';
    switch (n.state) {
        case 'ended':
            return n.durationSeconds !== null && n.durationSeconds > 0 ? `${call} ended · ${callDuration(n.durationSeconds)}` : `${call} ended`;
        case 'missed':
            return n.video ? 'Missed video call' : 'Missed call';
        case 'cancelled':
            return `${call} cancelled`;
        case 'declined':
            return `${call} declined`;
    }
}

/** A call that went wrong (missed, cancelled, declined) is marked so; an ended call is not. */
export function callWentWrong(n: CallNotice): boolean {
    return n.state !== 'ended';
}

/** The call's icon in the admin's icon set: a camera for a video call, a phone for any other. */
export function callIcon(n: CallNotice): string {
    return n.video ? 'bi-camera-video' : 'bi-telephone';
}
