import { type VfsNodeDto } from '@coolms/ui-angular';
import { VfsHomeLabelService } from './vfs-home-label.service';

/** One name for a node wherever it is shown: a home folder by its owner, any other by its own name. */
describe('VfsHomeLabelService -- the name a node is shown by', () => {
    const ID = '019f0000-0000-7000-8000-000000000001';
    const node = (o: Record<string, unknown>) => ({ type: 'directory', title: null, uname: '', ...o } as unknown as VfsNodeDto);
    const home = (o: Record<string, unknown> = {}) => node({ name: ID, path: `/home/${ID}`, ...o });

    it('shows a home folder by the name the server keeps for it, on the first answer', () => {
        const names = new VfsHomeLabelService();
        expect(names.nameOf(home({ title: 'Emma Clark', uname: 'emma@example.test' }))).toBe('Emma Clark');
        names.register([home({ uname: 'emma@example.test' })]);
        expect(names.nameOf(home({ title: 'Emma Clark' })), 'also once the identifier is known').toBe('Emma Clark');
    });

    it('shows one without a name by its owner once a listing told it, and by its id before', () => {
        const names = new VfsHomeLabelService();
        expect(names.nameOf(home())).toBe(ID);
        names.register([home({ uname: 'emma@example.test' })]);
        expect(names.nameOf(home())).toBe('emma@example.test');
    });

    it('shows every other node by its own name, whatever title it has', () => {
        const names = new VfsHomeLabelService();
        expect(names.nameOf(node({ name: 'plans', path: `/home/${ID}/plans`, title: 'Our plans' }))).toBe('plans');
        expect(names.nameOf(node({ type: 'file', name: 'a.txt', path: '/a.txt', title: 'Intro' }))).toBe('a.txt');
    });
});
