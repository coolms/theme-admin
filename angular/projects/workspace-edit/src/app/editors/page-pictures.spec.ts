import { TestBed } from '@angular/core/testing';
import type { EditorActionContext } from '@coolms/editor-angular';
import { InsertPictureHandler, PICTURE_NOT_HERE, PICTURE_UNREADABLE, PictureRefusal, readPicture, sizeOnPage } from './page-pictures';

/** A picture of these pixels: opaque, or with one corner left clear. */
async function drawn(width: number, height: number, type: string, clear = false): Promise<Blob> {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#3366aa';
    context.fillRect(clear ? 1 : 0, 0, width, height);
    return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob!), type));
}

const pixels = async (src: string): Promise<[number, number]> => {
    const bitmap = await createImageBitmap(await (await fetch(src)).blob());
    return [bitmap.width, bitmap.height];
};

describe('a picture for a document', () => {
    it('keeps its own size, in points, and fits the page when it is larger', () => {
        expect(sizeOnPage(200, 100)).toEqual({ width: 150, height: 75 });
        expect(sizeOnPage(4000, 3000)).toEqual({ width: 450, height: 338 });
        expect(sizeOnPage(1000, 4000)).toEqual({ width: 160, height: 640 });
        expect(sizeOnPage(4000, 1)).toEqual({ width: 450, height: 1 });
    });

    it('a small PNG goes in byte for byte, a large one no longer than 2000 pixels', async () => {
        const small = await drawn(40, 20, 'image/png');
        const kept = (await readPicture(small))!;
        expect(new Uint8Array(await (await fetch(kept.src)).arrayBuffer())).toEqual(new Uint8Array(await small.arrayBuffer()));

        const large = (await readPicture(await drawn(3000, 1500, 'image/png')))!;
        expect(large).toMatchObject({ width: 450, height: 225 });
        expect(await pixels(large.src)).toEqual([2000, 1000]);
        expect(large.src).toMatch(/^data:image\/jpeg;/);
    });

    it('a photograph is written anew, with nothing the camera wrote beside it', async () => {
        const photo = new Uint8Array(await (await drawn(60, 40, 'image/jpeg')).arrayBuffer());
        const note = [...'Exif GPS here'].map((c) => c.charCodeAt(0));
        // The note as a JPEG comment, after the two bytes every JPEG starts with.
        const noted = new Blob([photo.slice(0, 2), new Uint8Array([0xff, 0xfe, 0, note.length + 2, ...note]), photo.slice(2)], { type: 'image/jpeg' });
        expect(await noted.text()).toContain('GPS here');
        const read = (await readPicture(noted))!;
        expect(await (await fetch(read.src)).text()).not.toContain('GPS here');
        expect(await pixels(read.src)).toEqual([60, 40]);
    });

    it('a WebP, which a Word document does not hold, becomes a JPEG, or a PNG where it is see-through', async () => {
        const opaque = await drawn(30, 30, 'image/webp');
        const clear = await drawn(30, 30, 'image/webp', true);
        expect([opaque.type, clear.type]).toEqual(['image/webp', 'image/webp']);
        expect((await readPicture(opaque))!.src).toMatch(/^data:image\/jpeg;/);
        expect((await readPicture(clear))!.src).toMatch(/^data:image\/png;/);
    });

    it('a file that is no picture is none', async () => {
        expect(await readPicture(new Blob(['not a picture'], { type: 'image/png' }))).toBeNull();
    });

    describe('the button', () => {
        const run = vi.fn();
        const insertContent = vi.fn(() => ({ run }));
        const context = (nodes: Record<string, unknown>) => ({
            editor: { schema: { nodes }, isDestroyed: false, chain: () => ({ focus: () => ({ insertContent }) }) },
        }) as unknown as EditorActionContext;
        /** The person answers the file question with this file, or with none. */
        const answer = (file: File | null) => vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
            Object.defineProperty(this, 'files', { value: file === null ? [] : [file] });
            this.dispatchEvent(new Event(file === null ? 'cancel' : 'change'));
        });
        const press = (nodes: Record<string, unknown> = { image: {} }) => TestBed.inject(InsertPictureHandler).execute({}, context(nodes));
        const said = () => TestBed.inject(PictureRefusal).sentence();

        beforeEach(() => { run.mockClear(); insertContent.mockClear(); });
        afterEach(() => vi.restoreAllMocks());

        it('puts the chosen picture where the cursor is', async () => {
            answer(new File([await drawn(40, 20, 'image/png')], 'a.png', { type: 'image/png' }));
            await press();
            expect(insertContent).toHaveBeenCalledExactlyOnceWith({ type: 'image', attrs: { src: expect.stringMatching(/^data:image\/png;base64,/), width: 30, height: 15 } });
            expect(run).toHaveBeenCalledOnce();
            expect(said()).toBeNull();
        });

        it('says why a file was not put in, and takes the words back at the next try', async () => {
            answer(new File(['no'], 'a.png', { type: 'image/png' }));
            await press();
            expect(said()).toBe(PICTURE_UNREADABLE);
            answer(null);
            await press();
            expect(said()).toBeNull();
            await press({});
            expect(said()).toBe(PICTURE_NOT_HERE);
            expect(insertContent).not.toHaveBeenCalled();
        });
    });
});
