import { type VfsNodeDto } from '@coolms/ui-angular';
import { VfsIconService } from './vfs-icon.service';

/** A folder of the API is an outline, an ordinary one is filled, and the lock stands on either. */
describe('VfsIconService -- folders', () => {
    const icons = new VfsIconService();
    const folder = (o: Record<string, unknown>) => ({ type: 'directory', isSystem: false, ...o } as unknown as VfsNodeDto);
    const refused = { capabilities: { 'vfs.node.read': 'denied' }, capabilityReasons: { 'vfs.node.read': 'Not yours to open.' } };

    it('draws a route folder as an outline and an ordinary one filled', () => {
        expect(icons.nodeIcon(folder({ isRoute: true }))).toBe('bi-folder2');
        expect(icons.nodeIconClass(folder({ isRoute: true }))).toBe('vfs-icon--route');
        expect(icons.nodeIcon(folder({ isRoute: false }))).toBe('bi-folder-fill');
        expect(icons.nodeIconClass(folder({ isRoute: false }))).toBe('vfs-icon--directory');
    });

    it('keeps the drawing of one the person may not read, with its lock', () => {
        expect(icons.nodeIcon(folder({ isRoute: true, ...refused }))).toBe('bi-folder2');
        expect(icons.readLock(folder({ isRoute: true, ...refused }))).toBe('Not yours to open.');
        expect(icons.nodeIcon(folder({ isRoute: false, ...refused }))).toBe('bi-folder-fill');
        expect(icons.readLock(folder({ isRoute: false, ...refused }))).toBe('Not yours to open.');
    });

    it('fills a system folder that is no route', () => {
        expect(icons.nodeIcon(folder({ isRoute: false, isSystem: true }))).toBe('bi-folder-fill');
    });

    it('goes by the system mark on a server that does not name routes yet', () => {
        expect(icons.nodeIcon(folder({ isSystem: true }))).toBe('bi-folder2');
        expect(icons.nodeIcon(folder({}))).toBe('bi-folder-fill');
    });
});
