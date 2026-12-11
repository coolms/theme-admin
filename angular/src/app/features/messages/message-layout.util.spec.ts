import { compactTime, messageLayoutOf, RUN_GAP_MS, startsRun } from './message-layout.util';

describe('message-layout.util', () => {
    it('a visitor conversation reads as bubbles, every other kind as rows', () => {
        expect(messageLayoutOf('dynamic_chat')).toBe('bubbles');
        for (const kind of ['direct', 'group', 'internal', 'self_notes', '', null, undefined]) {
            expect(messageLayoutOf(kind), String(kind)).toBe('rows');
        }
    });

    describe('startsRun', () => {
        const at = (sender: string, iso: string | null) => ({ senderParticipantId: sender, createdAt: iso });

        it('the first message of a day group starts a run', () => {
            expect(startsRun(at('a', '2026-12-01T09:51:00Z'), null)).toBe(true);
        });
        it('another sender starts a run', () => {
            expect(startsRun(at('b', '2026-12-01T09:52:00Z'), at('a', '2026-12-01T09:51:00Z'))).toBe(true);
        });
        it('the same sender within five minutes joins the run; exactly five minutes still joins', () => {
            expect(startsRun(at('a', '2026-12-01T09:56:00Z'), at('a', '2026-12-01T09:51:00Z'))).toBe(false);
            expect(RUN_GAP_MS).toBe(300000);
        });
        it('the same sender more than five minutes later starts a run', () => {
            expect(startsRun(at('a', '2026-12-01T09:56:01Z'), at('a', '2026-12-01T09:51:00Z'))).toBe(true);
        });
        it('an unreadable time never joins the run above', () => {
            expect(startsRun(at('a', null), at('a', '2026-12-01T09:51:00Z'))).toBe(true);
            expect(startsRun(at('a', '2026-12-01T09:52:00Z'), at('a', 'not a time'))).toBe(true);
        });
    });

    describe('compactTime', () => {
        it('drops the day period of a 12-hour time', () => {
            expect(compactTime('9:51 AM')).toBe('9:51');
            expect(compactTime('12:05 PM')).toBe('12:05');
            expect(compactTime('9:51 PM')).toBe('9:51');
            expect(compactTime('9:51 p.m.')).toBe('9:51');
        });
        it('keeps a 24-hour time as it is', () => {
            expect(compactTime('09:51')).toBe('09:51');
            expect(compactTime('21:05')).toBe('21:05');
            expect(compactTime('')).toBe('');
        });
    });
});
