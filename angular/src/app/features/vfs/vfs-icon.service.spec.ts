import { VfsIconService } from './vfs-icon.service';
import { type VfsNodeDto } from '@coolms/ui-angular';

/** Every folder is drawn alike: a system folder and a person's own look the same. */
describe('VfsIconService -- folders', () => {
    const icons = new VfsIconService();
    const folder = (isSystem: boolean) => ({ type: 'directory', isSystem } as unknown as VfsNodeDto);

    it('draws a system folder and an ordinary one the same', () => {
        expect(icons.nodeIcon(folder(true))).toBe(icons.nodeIcon(folder(false)));
        expect(icons.nodeIconClass(folder(true))).toBe(icons.nodeIconClass(folder(false)));
        expect(icons.nodeIcon(folder(true))).toBe('bi-folder-fill');
    });
});
