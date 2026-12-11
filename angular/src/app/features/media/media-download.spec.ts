import { createSpyObj, type SpyObj } from '../../../testing/spy-obj';
import { vi } from 'vitest';
import type { Mock } from 'vitest';
import { of, throwError } from 'rxjs';
import { ToastService } from '@coolms/ui-angular';

import { downloadMediaAsset } from './media-download';
import { MediaAssetDto } from './media.types';
import { VfsDownloadService } from '../vfs/vfs-download.service';

/**
 * Download in the Media Library goes through the file's signed download link (by its VFS path), never a
 * new tab on its display URL; a file this user may not read says so. An asset with no path (an answer
 * from a server that sends none) opens its original as before.
 */
describe('downloadMediaAsset', () => {
    let downloads: SpyObj<VfsDownloadService>;
    let toast: SpyObj<ToastService>;
    let windowOpen: Mock;

    function asset(path: string | null): MediaAssetDto {
        return {
            id: 'uuid-1',
            originalFilename: 'photo.jpg',
            originalUrl: '/api/v1/vfs/files/signed/n-1?u=1&k=preview&e=2&s=abc',
            path,
        } as unknown as MediaAssetDto;
    }

    beforeEach(() => {
        downloads = createSpyObj<VfsDownloadService>('VfsDownloadService', ['download']);
        toast = createSpyObj<ToastService>('ToastService', ['error']);
        windowOpen = vi.spyOn(window, 'open').mockReturnValue(undefined as never);
    });

    it('downloads through the download link of the asset path', () => {
        downloads.download.mockReturnValue(of(undefined));

        downloadMediaAsset(asset('/media/private/photo.jpg'), downloads, toast);

        expect(downloads.download).toHaveBeenCalledExactlyOnceWith('/media/private/photo.jpg');
        expect(windowOpen).not.toHaveBeenCalled();
        expect(toast.error).not.toHaveBeenCalled();
    });

    it('says the file cannot be downloaded when the link is refused', () => {
        downloads.download.mockReturnValue(throwError(() => new Error('404')));

        downloadMediaAsset(asset('/media/private/photo.jpg'), downloads, toast);

        expect(toast.error).toHaveBeenCalledExactlyOnceWith("You don't have access to this file.", 'photo.jpg');
        expect(windowOpen).not.toHaveBeenCalled();
    });

    it('opens the original as before when the asset has no path', () => {
        downloadMediaAsset(asset(null), downloads, toast);

        expect(downloads.download).not.toHaveBeenCalled();
        expect(windowOpen).toHaveBeenCalledExactlyOnceWith(asset(null).originalUrl, '_blank');
    });
});
