import { ToastService } from '@coolms/ui-angular';
import { VfsDownloadService } from '../vfs/vfs-download.service';
import { MediaAssetDto } from './media.types';

/**
 * Downloads a media asset's original: through the file's signed download link when its VFS path is
 * known, so the browser needs no token and gets the file as an attachment. An asset without a path (an
 * answer from a server that sends none) opens its original URL in a new tab, as before. A file this
 * user may not read says so in an error toast.
 */
export function downloadMediaAsset(
    asset: MediaAssetDto | null | undefined,
    downloads: VfsDownloadService,
    toast: ToastService,
): void {
    if (!asset) return;
    const path = asset.path ?? '';
    if (path === '') {
        window.open(asset.originalUrl ?? '', '_blank');

        return;
    }
    downloads.download(path).subscribe({
        error: () => toast.error('This file cannot be downloaded', asset.originalFilename || undefined),
    });
}
