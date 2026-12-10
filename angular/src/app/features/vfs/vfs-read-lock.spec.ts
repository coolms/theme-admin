import { VfsIconService } from './vfs-icon.service';
import { type VfsNodeDto } from '@coolms/ui-angular';

/**
 * A node the person may not read carries a lock, with the server's sentence: its answer for `vfs.node.read` is
 * `denied` or `elevate`, and the sentence is its `capabilityReasons` entry, never the admin's own words.
 */
describe('VfsIconService -- a node the person may not read', () => {
    const icons = new VfsIconService();
    const node = (state?: string, reason?: string) => ({
        type: 'directory',
        capabilities: state === undefined ? [] : { 'vfs.node.read': state },
        capabilityReasons: reason === undefined ? {} : { 'vfs.node.read': reason },
    } as unknown as VfsNodeDto);

    it('locks a node the server refuses, with its sentence', () => {
        expect(icons.readLock(node('denied', 'Only the owner can open it.'))).toBe('Only the owner can open it.');
        expect(icons.readLock(node('elevate', 'Elevate your session to open it.'))).toBe('Elevate your session to open it.');
    });

    it('locks one refused without a sentence, saying nothing of its own', () => {
        expect(icons.readLock(node('denied'))).toBe('');
    });

    it('leaves a readable node, and one with no answer, unlocked', () => {
        expect(icons.readLock(node('allowed'))).toBeNull();
        expect(icons.readLock(node())).toBeNull();
    });
});
