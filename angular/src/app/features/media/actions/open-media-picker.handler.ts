import { Injectable } from '@angular/core';
import { Dialog } from '@angular/cdk/dialog';
import { Store } from '@ngxs/store';
import { firstValueFrom } from 'rxjs';
import { AppConfigState } from '@coolms/core-angular';
import type { EditorActionContext, EditorActionHandler } from '@coolms/editor-angular';
import {
    MediaPickerHostComponent, MediaPickerHostData, MediaPickerHostResult,
} from '../media-picker-host.component';
import { mediaAssetSourceUrl } from '../media.types';

/**
 * Handles `media.openPicker` -- opens MediaPickerHostComponent in single-asset
 * mode and dispatches the picked asset onto the active Tiptap chain via the
 * `mediaWidget` extension's `insertMedia` command (or as plain HTML when the
 * user has flipped insertMode in the picker UI).
 *
 * A document (its schema has a plain `image`) holds a picture's bytes, not a
 * reference to the library: a saved Word file would be without it. There the
 * dialog offers images only, and the ORIGINAL goes in through the editor's
 * `insertPicture`, which reads it as the person signed in and has the page say
 * so when it cannot be had.
 *
 * Cancelled dialogs no-op; misshapen results log via the registry's normal
 * try/catch. The handler is `@Injectable({})` so DI can deliver it through
 * the APP_INITIALIZER factory in `provideCoolmsEditorMedia()` -- Dialog is
 * pulled lazily through `ctx.injector` so the handler stays test-friendly.
 */
@Injectable()
export class OpenMediaPickerHandler implements EditorActionHandler {
    async execute(_params: Readonly<Record<string, unknown>>, ctx: EditorActionContext): Promise<void> {
        const dialog = ctx.injector.get(Dialog);
        const intoDocument = ctx.editor.schema.nodes['image'] !== undefined;
        const data: MediaPickerHostData = {
            // Sensible defaults for the Insert-media flow. The picker user can
            // still flip mode, size, etc. inside the dialog.
            options: {
                bindValue:    'uuid',
                bindTarget:   'asset',
                display:      'preset:medium',
                accept:       intoDocument ? 'image/*' : '*',
                recentlyUsed: true,
                hoverPreview: true,
            },
            initialMode: 'single',
            ...(intoDocument ? { purpose: 'image' as const } : {}),
        };
        const ref = dialog.open<MediaPickerHostResult | null>(MediaPickerHostComponent, {
            data,
            backdropClass: 'cdk-overlay-dark-backdrop',
        });

        const result = await firstValueFrom(ref.closed);
        if (!result || ctx.editor.isDestroyed) return;

        if (intoDocument) {
            if (result.type !== 'widget') return;
            const apiBase = ctx.injector.get(Store).selectSnapshot(AppConfigState.manifest)?.apiBase ?? '';
            const address = mediaAssetSourceUrl(apiBase, result.path) ?? result.previewUrl ?? '';
            ctx.editor.chain().focus().insertPicture(address, result.alt).run();

            return;
        }

        // Result shape from MediaPickerHost:
        //   { type: 'widget', uuid, size, kind, mime, path, previewUrl, alt, width, height, align, caption }
        //   { type: 'plain',  html }
        //   { type: 'gallery', path, galleryType, cols, limit, depth, align } -- only fires when
        //                                                                       user toggled to gallery
        if (result.type === 'widget') {
            ctx.editor.chain().focus().insertMedia({
                uuid:       result.uuid,
                size:       result.size,
                kind:       result.kind,
                alt:        result.alt,
                previewUrl: result.previewUrl,
                width:      result.width,
                height:     result.height,
                align:      result.align,
                caption:    result.caption,
            }).run();
        } else if (result.type === 'plain') {
            ctx.editor.chain().focus().insertContent(result.html).run();
        } else if (result.type === 'gallery') {
            // User flipped to gallery mode mid-flow. Route to the gallery
            // command so the inserted node matches the user's final intent.
            ctx.editor.chain().focus().insertGallery({
                collectionId: result.collectionId,
                name:         result.name,
                galleryType:  result.galleryType,
                cols:         result.cols,
                limit:        result.limit,
                depth:        result.depth,
            }).run();
        }
    }
}
