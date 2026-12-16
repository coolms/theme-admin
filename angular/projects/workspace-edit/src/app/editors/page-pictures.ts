import { Injectable, inject, signal } from '@angular/core';
import type { EditorActionContext, EditorActionHandler } from '@coolms/editor-angular';

/** The toolbar action that adds a picture: in the admin the media library's, here a file of the person's own. */
export const PICTURE_ACTION = 'media.openPicker';

export const PICTURE_UNREADABLE = 'This picture cannot be read. Choose a PNG, JPEG, GIF or WebP file.';
export const PICTURE_NOT_HERE = 'A picture can only be added to a Word document here.';

/** No side of a picture put into a document is longer, in pixels: sharp on paper across a page. */
const LONGEST_SIDE = 2000;
/** A PNG or GIF up to this many bytes goes in as it is. */
const KEPT_BYTES = 1_000_000;
/** The room a picture has on a page, in points, which a document's sizes are in: the text of an A4 page and its height. */
const ROOM = { width: 450, height: 640 } as const;
const POINTS_PER_PIXEL = 0.75;

export interface Picture {
    readonly src: string;
    /** In points. */
    readonly width: number;
    readonly height: number;
}

/** The size a picture is put in at, in points: its own, made smaller to fit the page, never larger. */
export function sizeOnPage(width: number, height: number): { width: number; height: number } {
    const own = { width: width * POINTS_PER_PIXEL, height: height * POINTS_PER_PIXEL };
    const by = Math.min(1, ROOM.width / own.width, ROOM.height / own.height);
    return { width: Math.max(1, Math.round(own.width * by)), height: Math.max(1, Math.round(own.height * by)) };
}

const dataUrl = (file: Blob): Promise<string> => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error('unread'));
    reader.readAsDataURL(file);
});

function hasTransparency(canvas: CanvasRenderingContext2D, width: number, height: number): boolean {
    const { data } = canvas.getImageData(0, 0, width, height);
    for (let at = 3; at < data.length; at += 4) if (data[at] < 255) return true;
    return false;
}

/**
 * A file as a document holds it. A photograph is always written anew: upright as the camera meant it, and without what
 * the camera wrote beside it, such as the place it was taken at. Null for a file that is no picture a browser can read.
 */
export async function readPicture(file: Blob): Promise<Picture | null> {
    let bitmap: ImageBitmap;
    try {
        bitmap = await createImageBitmap(file);
    } catch {
        return null;
    }
    try {
        const size = sizeOnPage(bitmap.width, bitmap.height);
        const by = Math.min(1, LONGEST_SIDE / Math.max(bitmap.width, bitmap.height));
        if (by === 1 && file.size <= KEPT_BYTES && (file.type === 'image/png' || file.type === 'image/gif')) return { src: await dataUrl(file), ...size };
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bitmap.width * by));
        canvas.height = Math.max(1, Math.round(bitmap.height * by));
        const context = canvas.getContext('2d');
        if (context === null) return null;
        context.imageSmoothingQuality = 'high';
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const see = file.type !== 'image/jpeg' && hasTransparency(context, canvas.width, canvas.height);
        return { src: see ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.85), ...size };
    } finally {
        bitmap.close();
    }
}

/** Asks the person for one picture of their own; null when they choose none. */
export function choosePicture(): Promise<File | null> {
    return new Promise((resolve) => {
        const field = document.createElement('input');
        field.type = 'file';
        field.accept = 'image/png,image/jpeg,image/gif,image/webp';
        field.addEventListener('change', () => resolve(field.files?.[0] ?? null));
        field.addEventListener('cancel', () => resolve(null));
        field.click();
    });
}

/** Why the last picture was not put in, for the page to say; null when there is nothing to say. */
@Injectable({ providedIn: 'root' })
export class PictureRefusal {
    readonly sentence = signal<string | null>(null);
}

/** Puts a picture chosen from the person's computer where the cursor is; the document holds the picture itself. */
@Injectable({ providedIn: 'root' })
export class InsertPictureHandler implements EditorActionHandler {
    private readonly refusal = inject(PictureRefusal);

    async execute(_params: Readonly<Record<string, unknown>>, { editor }: EditorActionContext): Promise<void> {
        this.refusal.sentence.set(null);
        if (editor.schema.nodes['image'] === undefined) {
            this.refusal.sentence.set(PICTURE_NOT_HERE);
            return;
        }
        const file = await choosePicture();
        if (file === null) return;
        const picture = await readPicture(file);
        if (editor.isDestroyed) return;
        if (picture === null) {
            this.refusal.sentence.set(PICTURE_UNREADABLE);
            return;
        }
        editor.chain().focus().insertContent({ type: 'image', attrs: picture }).run();
    }
}
