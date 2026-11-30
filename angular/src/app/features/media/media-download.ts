import { ToastService } from '@coolms/ui-angular';
import { downloadRefusal } from '../vfs/download-refusal';
import { VfsDownloadService } from '../vfs/vfs-download.service';
import { MediaAssetDto } from './media.types';

/**
 * Downloads a media asset's original: through the file's signed download link when its VFS path is
 * known, so the browser needs no token and gets the file as an attachment. An asset without a path (an
 * answer from a server that sends none) opens its original URL in a new tab, as before. A refusal says
 * which case it is in an error toast ({@link downloadRefusal}).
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
        error: (err: unknown) => toast.error(downloadRefusal(err), asset.originalFilename || undefined),
    });
}
