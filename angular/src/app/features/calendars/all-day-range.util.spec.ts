import { daysShown, daysStored } from './all-day-range.util';

describe("an all-day event's days", () => {
    it('stored with the end the day after, read with the last day itself', () => {
        expect(daysShown('2026-11-09', '2026-11-12')).toEqual({ start: '2026-11-09', end: '2026-11-11' });
        expect(daysShown('2026-11-09', '2026-11-10')).toEqual({ start: '2026-11-09', end: '2026-11-09' });
    });

    it('with no end, or one not after its start, it is its first day alone', () => {
        for (const end of [null, '2026-11-09', '2026-11-08']) {
            expect(daysShown('2026-11-09', end)).toEqual({ start: '2026-11-09', end: '2026-11-09' });
        }
    });

    it('read and stored again, nothing moves, across a month, a year and a leap day too', () => {
        for (const [start, end] of [['2026-11-09', '2026-11-12'], ['2026-11-30', '2026-12-01'], ['2026-12-31', '2027-01-02'], ['2028-02-28', '2028-03-01']]) {
            const shown = daysShown(start, end);
            expect(daysStored(shown.start, shown.end)).toEqual({ start, end });
        }
    });
});
