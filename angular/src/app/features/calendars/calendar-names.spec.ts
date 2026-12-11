import { calendarOwnerName, calendarParentName } from './calendar-names';

/** The admin calendar page names people and calendars, never ids (Dmitry, 2026-12-11). */
describe('The calendar page names, not ids', () => {
    it('the owner is the name the calendar or its list row carries', () => {
        expect(calendarOwnerName({ id: 'c1', ownerLabel: 'Dmitry Popov' }, [])).toBe('Dmitry Popov');
        expect(calendarOwnerName({ id: 'c1', ownerLabel: null }, [{ id: 'c1', ownerLabel: 'Dmitry Popov' }])).toBe('Dmitry Popov');
    });

    it('no name served: "No name", never a cut id', () => {
        expect(calendarOwnerName({ id: 'c1', ownerLabel: null }, [])).toBe('No name');
        expect(calendarOwnerName({ id: 'c1', ownerLabel: '  ' }, [])).toBe('No name');
    });

    it('the calendar inherited from, by its name; a dash while unknown', () => {
        const list = [{ id: 'p1', label: 'Company holidays' }];
        expect(calendarParentName('p1', list)).toBe('Company holidays');
        expect(calendarParentName('p2', list)).toBe('—');
        expect(calendarParentName(null, list)).toBe('—');
    });
});
