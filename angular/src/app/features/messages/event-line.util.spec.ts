import { eventLine } from './event-line.util';

/** A conversation event is a centred line, never a message: its words, then the time it happened. */
describe('a conversation event line', () => {
    it('says the event and its time, joined by a middle dot', () => {
        expect(eventLine('📞 Call cancelled', '10:12')).toBe('📞 Call cancelled · 10:12');
        expect(eventLine('📞 Call ended · 3:05', '9:51 AM')).toBe('📞 Call ended · 3:05 · 9:51 AM');
    });

    it('with no time, the words alone; with no words, the time alone', () => {
        expect(eventLine('📞 Missed call', '')).toBe('📞 Missed call');
        expect(eventLine(null, '10:12')).toBe('10:12');
        expect(eventLine('  ', '')).toBe('');
    });
});
