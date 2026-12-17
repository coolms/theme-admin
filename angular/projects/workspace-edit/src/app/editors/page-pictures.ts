import { Injectable, inject, signal } from '@angular/core';
import { Extension, type Editor } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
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

/** Puts the person's own pictures where the cursor is; the document holds the pictures themselves. */
@Injectable({ providedIn: 'root' })
export class InsertPictureHandler implements EditorActionHandler {
    private readonly refusal = inject(PictureRefusal);

    /** The toolbar's button: one picture, chosen. */
    async execute(_params: Readonly<Record<string, unknown>>, { editor }: EditorActionContext): Promise<void> {
        if (!this.hasRoom(editor)) return;
        const file = await choosePicture();
        if (file !== null) await this.put(editor, [file]);
    }

    /** Files pasted or dropped, put in one after the other; one that is no picture is said, and the others go in. */
    async put(editor: Editor, files: readonly File[]): Promise<void> {
        if (!this.hasRoom(editor)) return;
        for (const file of files) {
            const picture = await readPicture(file);
            if (editor.isDestroyed) return;
            if (picture === null) this.refusal.sentence.set(PICTURE_UNREADABLE);
            else editor.chain().focus().insertContent({ type: 'image', attrs: picture }).run();
        }
    }

    /** Whether this document can hold a picture; said where it cannot. The last words are taken back either way. */
    private hasRoom(editor: Editor): boolean {
        const room = editor.schema.nodes['image'] !== undefined;
        this.refusal.sentence.set(room ? null : PICTURE_NOT_HERE);
        return room;
    }
}

/** A file dropped anywhere on the page leaves the page open: a browser would go to the file, and unsaved changes with it. */
export function keepPage(event: DragEvent): void {
    if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
}

/** The part of the editor, by its name in a profile, that takes pictures pasted and dropped. */
export const PICTURES_TAKEN = 'pagePictures';

/**
 * Takes pictures pasted and files dropped. Text that brings a picture of itself, as a word processor and a spreadsheet
 * copy it, is pasted as the text it is. A dropped file that is no picture is said.
 */
export function takesPictures(pictures: InsertPictureHandler): Extension {
    return Extension.create({
        name: PICTURES_TAKEN,
        addProseMirrorPlugins() {
            const { editor } = this;
            return [new Plugin({
                key: new PluginKey(PICTURES_TAKEN),
                props: {
                    handlePaste: (view, event) => {
                        const copied = event.clipboardData;
                        const files = [...(copied?.files ?? [])].filter((file) => file.type.startsWith('image/'));
                        if (!view.editable || files.length === 0 || copied?.getData('text/plain').trim() !== '') return false;
                        void pictures.put(editor, files);
                        return true;
                    },
                    handleDrop: (view, event) => {
                        const files = [...(event.dataTransfer?.files ?? [])];
                        if (files.length === 0) return false;
                        event.preventDefault();
                        const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
                        if (at !== null) view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(at.pos))));
                        void pictures.put(editor, files);
                        return true;
                    },
                },
            })];
        },
    });
}
