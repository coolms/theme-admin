import { ownerNameOf } from './vfs-owner-name';

/** The owner a file's detail names: a person's name, else "No name", never the uid the server falls back to. */
describe('ownerNameOf', () => {
    const uid = '01a2677c-6d49-7000-8a21-ff28d90fa729';

    it('names the owner as the server names them', () => {
        expect(ownerNameOf({ uid, uname: 'Ada Lovelace' })).toBe('Ada Lovelace');
    });

    it('says No name when the server names no one', () => {
        expect(ownerNameOf({ uid, uname: null })).toBe('No name');
        expect(ownerNameOf({ uid, uname: '' })).toBe('No name');
    });

    it('never shows the uid, even when the server answers it in place of a name', () => {
        expect(ownerNameOf({ uid, uname: uid })).toBe('No name');
    });

    it('shows the label the server gives a deleted account, as any name', () => {
        expect(ownerNameOf({ uid, uname: 'Deleted account' })).toBe('Deleted account');
    });
});
