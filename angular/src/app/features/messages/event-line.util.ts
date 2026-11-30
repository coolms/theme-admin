/**
 * A conversation event's line (a call, a recording, a member joining or leaving): not a message, so no author and no
 * avatar; the event's words, then the time it happened, e.g. "📞 Call cancelled · 10:12".
 */
export function eventLine(body: string | null | undefined, time: string): string {
    const words = (body ?? '').trim();

    return time === '' ? words : words === '' ? time : `${words} · ${time}`;
}
