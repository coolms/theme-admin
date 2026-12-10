import { Injectable } from '@angular/core';
import { VfsNodeDto } from '@coolms/ui-angular';

/**
 * Shared icon logic for VFS nodes. A folder that belongs to the API (a route node) is drawn as an outline, an ordinary
 * folder filled; the lock of a folder the person may not read ({@link readLock}) stands on either.
 *
 * Used by VfsFilesComponent and VfsTreeComponent so the icon/color
 * semantics are defined in a single place.
 *
 * CSS classes referenced here (.vfs-icon--*) are declared globally
 * in styles.scss so they work inside any component.
 */
@Injectable({ providedIn: 'root' })
export class VfsIconService {

    /**
     * Whether a node belongs to the API, as the server says it (`isRoute`, on a row the person may not read too). A
     * server that does not say it yet marks every route folder `isSystem`, on the rows the person may read.
     */
    private isRoute(node: VfsNodeDto): boolean {
        const said = (node as unknown as { isRoute?: unknown }).isRoute;
        return typeof said === 'boolean' ? said : node.isSystem;
    }

    /** Bootstrap Icons class name for the primary icon of a node. */
    nodeIcon(node: VfsNodeDto): string {
        if (node.type === 'directory') return this.isRoute(node) ? 'bi-folder2' : 'bi-folder-fill';
        if (node.type === 'package')   return 'bi-file-earmark-text';
        if (node.type === 'resource')  return 'bi-link-45deg';
        if (node.type === 'symlink')   return 'bi-arrow-return-right';
        const mime = node.mimeType ?? '';
        if (mime.startsWith('image/'))                    return 'bi-file-earmark-image';
        if (mime.startsWith('text/'))                     return 'bi-file-earmark-text';
        if (mime.startsWith('video/'))                    return 'bi-file-earmark-play';
        if (mime.startsWith('audio/'))                    return 'bi-file-earmark-music';
        if (mime.includes('pdf'))                         return 'bi-file-earmark-pdf';
        if (mime.includes('zip') || mime.includes('tar')) return 'bi-file-earmark-zip';
        return 'bi-file-earmark';
    }

    /**
     * Why the person may not read a node, when the server says so: its answer for `vfs.node.read` is `denied` or
     * `elevate`. The sentence is the server's (`capabilityReasons`); null when the node may be read. An answer without
     * a sentence gives an empty string: the node still carries the lock, with no words of the admin's own.
     */
    readLock(node: VfsNodeDto): string | null {
        const raw = node as unknown as { capabilities?: unknown; capabilityReasons?: unknown };
        const states = raw.capabilities;
        const state = states !== null && typeof states === 'object' && !Array.isArray(states)
            ? (states as Record<string, unknown>)['vfs.node.read'] : undefined;
        if (state !== 'denied' && state !== 'elevate') {
            return null;
        }
        const reasons = raw.capabilityReasons;
        const reason = reasons !== null && typeof reasons === 'object' && !Array.isArray(reasons)
            ? (reasons as Record<string, unknown>)['vfs.node.read'] : undefined;
        return typeof reason === 'string' ? reason : '';
    }

    /** CSS color-class for the icon element. */
    nodeIconClass(node: VfsNodeDto): string {
        if (node.type === 'directory') return this.isRoute(node) ? 'vfs-icon--route' : 'vfs-icon--directory';
        if (node.type === 'resource')  return 'vfs-icon--resource';
        if (node.type === 'package')   return 'vfs-icon--package';
        if (node.type === 'symlink')   return 'vfs-icon--symlink';
        return '';
    }

    /**
     * Badge icon overlaid in the bottom-right corner of the primary icon,
     * or null when no badge is needed.
     *
     * A small folder badge on resource/package containers signals navigability
     * without overriding the semantic type icon.
     */
    nodeIconBadge(node: VfsNodeDto): string | null {
        if (node.isContainer && (node.type === 'resource' || node.type === 'package')) {
            return 'bi-folder2';
        }
        return null;
    }
}
