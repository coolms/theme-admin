import { UNNAMED_GROUP } from '@coolms/ui-angular';
import { userRow } from './users-list.component';
import { type IdentityUserDto } from './identity.types';

/** The Users grid's "Primary group" column: the group by label, a group without one "Unnamed group", never its key. */
describe('Users grid: the primary group by label', () => {
    const user = (primaryGroup: IdentityUserDto['primaryGroup']): IdentityUserDto =>
        ({ id: 'u1', identifier: 'ann@example.test', firstName: 'Ann', lastName: null, primaryGroup } as unknown as IdentityUserDto);

    it('shows the label', () => {
        expect(userRow(user({ id: 'g1', name: 'editors', label: 'Editors' }))['primaryGroup']).toBe('Editors');
    });

    it('a group without a label is "Unnamed group", never its key', () => {
        expect(userRow(user({ id: 'g1', name: 'editors-key', label: null }))['primaryGroup']).toBe(UNNAMED_GROUP);
        expect(userRow(user({ id: 'g1', name: 'editors-key', label: '  ' }))['primaryGroup']).toBe(UNNAMED_GROUP);
    });

    it('no primary group: the empty cell', () => {
        expect(userRow(user(null))['primaryGroup']).toBe('—');
    });
});
