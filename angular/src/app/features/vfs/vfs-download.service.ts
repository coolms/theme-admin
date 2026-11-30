import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { Store } from '@ngxs/store';
import { AppConfigState } from '@coolms/core-angular';

/** The answer of `GET /vfs/files/download-link?path=`: a short-lived signed URL that downloads the file. */
interface DownloadLinkDto {
    readonly url: string;
}

/**
 * Downloads a VFS file the way a browser can: a navigation carries no token, so the file is not linked
 * to directly. The link is asked for with the token (`GET /vfs/files/download-link?path=`), and the
 * browser then goes to the signed URL it answers, which serves the file as an attachment. The request
 * fails with 404 when this user may not read the file; the caller shows its own error.
 */
@Injectable({ providedIn: 'root' })
export class VfsDownloadService {
    private readonly http  = inject(HttpClient);
    private readonly store = inject(Store);

    private get apiBase(): string {
        return this.store.selectSnapshot(AppConfigState.manifest)?.apiBase ?? '/api/v1';
    }

    /** The signed download URL for a VFS path. */
    link(path: string): Observable<string> {
        return this.http
            .get<DownloadLinkDto>(`${this.apiBase}/vfs/files/download-link`, { params: { path } })
            .pipe(map(answer => {
                if (typeof answer?.url !== 'string' || answer.url === '') {
                    throw new Error(`No download link for "${path}".`);
                }
                return answer.url;
            }));
    }

    /** Asks for the file's download link, then goes to it; emits once the browser was sent there. */
    download(path: string): Observable<void> {
        return this.link(path).pipe(map(url => this.open(url)));
    }

    /**
     * Sends the browser to a download URL through a temporary anchor: the answer is an attachment, so the
     * page stays where it is.
     */
    open(url: string): void {
        const a = document.createElement('a');
        a.href = url;
        // Saved, never navigated to: an answer that is not an attachment (an error, an expired link) leaves the page
        // as it is. The server's Content-Disposition name still wins.
        a.download = '';
        a.rel = 'noopener';
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        a.remove();
    }
}
