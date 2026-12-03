import { VfsNodeDto } from '@coolms/ui-angular';
import { VfsIconService } from './vfs-icon.service';

/**
 * The small folder badge in File System (decided 2026-12-03): a page holds its language variants, so it is badged and
 * the badge's tooltip says so; a resource with children of its own is not badged.
 */
describe('VfsIconService: the folder badge', () => {
    const icons = new VfsIconService();
    const node = (type: string, isContainer: boolean): VfsNodeDto => ({ type, isContainer } as unknown as VfsNodeDto);

    it('a page that holds its language variants is badged', () => {
        expect(icons.nodeIconBadge(node('package', true))).toBe('bi-folder2');
    });

    it('a resource with children, a plain file and a folder are not', () => {
        expect(icons.nodeIconBadge(node('resource', true))).toBeNull();
        expect(icons.nodeIconBadge(node('file', false))).toBeNull();
        expect(icons.nodeIconBadge(node('directory', true))).toBeNull();
    });
});
