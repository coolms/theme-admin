import { callDuration, callIcon, callNoticeOf, callWentWrong, callWords } from './call-notice.util';

/** A call's line from its notice: the same rule and the same words as the workspace's web and app clients. */
describe('a call line from its notice', () => {
    const call = (state: string, video = false, durationSeconds: number | null = null) =>
        callNoticeOf({ type: 'call', state, video, durationSeconds, callerId: 'u-1' })!;

    it('writes a duration with its units, never as a clock time', () => {
        expect([45, 180, 185, 3600, 4335].map(callDuration)).toEqual(['45 s', '3 min', '3 min 5 s', '1 h', '1 h 12 min']);
        expect([0, 59, 60, 61, 3599, 3660].map(callDuration)).toEqual(['0 s', '59 s', '1 min', '1 min 1 s', '59 min 59 s', '1 h 1 min']);
    });

    it('says each state in the same words for a call and a video call', () => {
        expect(['ended', 'missed', 'cancelled', 'declined'].map(s => callWords(call(s, false, s === 'ended' ? 185 : null)))).toEqual([
            'Call ended · 3 min 5 s', 'Missed call', 'Call cancelled', 'Call declined',
        ]);
        expect(['ended', 'missed', 'cancelled', 'declined'].map(s => callWords(call(s, true)))).toEqual([
            'Video call ended', 'Missed video call', 'Video call cancelled', 'Video call declined',
        ]);
        // No talk time, a zero or a negative one: the call ended, with no length.
        expect([null, 0, -5, Number.NaN].map(d => callWords(call('ended', false, d)))).toEqual(['Call ended', 'Call ended', 'Call ended', 'Call ended']);
        expect(callWords(callNoticeOf({ type: 'call', state: 'ended', video: false, durationSeconds: '185' })!)).toBe('Call ended');
        expect(callWords(call('ended', true, 4335))).toBe('Video call ended · 1 h 12 min');
    });

    it('marks only a call that went wrong; a video call has its own icon', () => {
        expect(['ended', 'missed', 'cancelled', 'declined'].map(s => callWentWrong(call(s)))).toEqual([false, true, true, true]);
        expect(callIcon(call('ended'))).toBe('bi-telephone');
        expect(callIcon(call('missed', true))).toBe('bi-camera-video');
    });

    it('draws nothing from no notice, another type, or a state it does not know: the server\'s text stays', () => {
        for (const raw of [null, undefined, 'call', {}, ['call'], { type: 'recording', state: 'on' }, { type: 'call', state: 'ringing' }, { type: 'call' }]) {
            expect(callNoticeOf(raw)).withContext(JSON.stringify(raw) ?? 'undefined').toBeNull();
        }
    });
});
