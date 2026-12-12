import { leftBehindMessage } from './series-change.util';

/** What a refused series change would leave behind, put to the person by name in the admin's words. */
describe('the question about a refused series change', () => {
    it('names the events by title and date, an untitled one as such, and counts the skipped dates', () => {
        const message = leftBehindMessage({
            exceptions: [
                { id: 'e1', start: '2026-11-09T11:00:00+00:00', title: 'Review' },
                { id: 'e2', start: '2026-11-23T11:00:00+00:00', title: '' },
            ],
            skipDates: ['2026-11-16T10:00:00+00:00'],
        });

        expect(message).toContain('2 events changed one by one');
        expect(message).toContain('"Review" on 2026-11-09');
        expect(message).toContain('an untitled event on 2026-11-23');
        expect(message).toContain('A skipped date would skip nothing any more.');
        expect(message).toContain('Nothing changes until you choose.');
    });
});
