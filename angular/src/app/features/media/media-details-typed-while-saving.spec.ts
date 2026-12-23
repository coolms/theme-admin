import { Dialog } from '@angular/cdk/dialog';
import { NO_ERRORS_SCHEMA, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Store } from '@ngxs/store';
import { Subject, of, throwError } from 'rxjs';
import { ToastService, UnsavedChangesService } from '@coolms/ui-angular';
import { CollectionDetailComponent } from './collection-detail.component';
import { MediaDetailComponent } from './media-detail.component';
import { MediaPageStateService } from './media-page-state.service';
import { MediaService } from './media.service';
import type { MediaAssetDto, NodeMetaDto } from './media.types';

/**
 * A picture's and a collection's words are saved per language. The answer to a save is shown only where it belongs:
 * never over words typed while it ran, nor over another file, collection or language opened meanwhile.
 */
describe('media details: a save answered after the work went on', () => {
    const asset = (id: string, title: string): MediaAssetDto =>
        ({ id, title, description: '', tags: [], mimeType: 'image/png', status: 'ready', focalPoint: [0.5, 0.5] }) as unknown as MediaAssetDto;
    let update: Subject<MediaAssetDto>;
    let meta: Subject<NodeMetaDto>;
    let assetSaved: MediaAssetDto[];
    let media: { [k: string]: ReturnType<typeof vi.fn> };

    beforeEach(() => {
        setUp();
        // The words and their save, without the drawing.
        for (const c of [MediaDetailComponent, CollectionDetailComponent]) {
            TestBed.overrideComponent(c, { set: { template: '', imports: [] } });
        }
    });

    function setUp(): void {
        update = new Subject();
        meta = new Subject();
        assetSaved = [];
        media = {
            update: vi.fn(() => update),
            get: vi.fn((id: string) => of(asset(id, 'Bild'))),
            getNodeMeta: vi.fn(() => of({ title: 'Shared', description: '', canWrite: true })),
            updateNodeMeta: vi.fn(() => meta),
            assetIcon: vi.fn(() => 'bi-file-earmark-image'),
        };
        TestBed.configureTestingModule({
            providers: [
                { provide: MediaService, useValue: media },
                { provide: Store, useValue: { selectSnapshot: () => ({ platformDefaults: { locale: 'en' } }) } },
                { provide: Dialog, useValue: {} },
                { provide: ToastService, useValue: { success: () => undefined, error: () => undefined } },
                {
                    provide: MediaPageStateService,
                    useValue: { assets: signal([]), assetSaved$: { next: (a: MediaAssetDto) => assetSaved.push(a) } },
                },
            ],
        });
    }

    describe('while another language loads', () => {
        const late = new Subject<never>();
        const down = throwError(() => new Error('down'));
        const cases = [
            { name: 'a file', type: MediaDetailComponent, inputs: { asset: asset('a1', 'Picture') }, read: 'get', write: 'update' },
            { name: 'a collection', type: CollectionDetailComponent, inputs: { path: '/media/shared' }, read: 'getNodeMeta', write: 'updateNodeMeta' },
        ] as const;

        for (const { name, type, inputs, read, write } of cases) {
            /** Drawn from its own template, the parts of it as plain elements. */
            const drawn = () => {
                TestBed.resetTestingModule();
                setUp();
                TestBed.overrideComponent(type, { set: { imports: [], schemas: [NO_ERRORS_SCHEMA] } });
                const f = TestBed.createComponent<MediaDetailComponent | CollectionDetailComponent>(type);
                for (const [key, value] of Object.entries(inputs)) f.componentRef.setInput(key, value);
                f.detectChanges();
                return f;
            };

            it(`${name}: nothing can be typed, saved or asked about, and the words let go never reach that language`, async () => {
                const asks = vi.spyOn(window, 'confirm').mockReturnValue(true);
                const f = drawn();
                const words = () => (f.nativeElement as HTMLElement).querySelector('[data-test=words]')!;
                const unsaved = TestBed.inject(UnsavedChangesService);
                f.componentInstance.titleControl.setValue('Typed');
                expect(unsaved.anyDirty()).toBe(true);
                expect(words().hasAttribute('inert')).toBe(false);

                media[read]!.mockReturnValue(late);
                f.componentInstance.switchLocale('de');
                f.detectChanges();

                expect(asks).toHaveBeenCalledOnce();
                expect(words().hasAttribute('inert')).toBe(true);
                expect(words().querySelector('input')).not.toBeNull();
                expect(unsaved.anyDirty()).toBe(false);
                expect(await f.componentInstance.save()).toBe(false);
                expect(media[write]).not.toHaveBeenCalled();
                asks.mockRestore();
            });

            it(`${name}: a language that cannot be read gives the words back, unsaved`, () => {
                const asks = vi.spyOn(window, 'confirm').mockReturnValue(true);
                const f = drawn();
                f.componentInstance.titleControl.setValue('Typed');
                media[read]!.mockReturnValue(down);
                f.componentInstance.switchLocale('de');
                f.detectChanges();
                expect(f.componentInstance.titleControl.value).toBe('Typed');
                expect(TestBed.inject(UnsavedChangesService).anyDirty()).toBe(true);
                expect((f.nativeElement as HTMLElement).querySelector('[data-test=words]')!.hasAttribute('inert')).toBe(false);
                asks.mockRestore();
            });
        }

        it('the point a picture is cut around cannot be moved', () => {
            const f = TestBed.createComponent(MediaDetailComponent);
            f.componentRef.setInput('asset', asset('a1', 'Picture'));
            f.detectChanges();
            media['get']!.mockReturnValue(late);
            f.componentInstance.switchLocale('de');
            const wrap = document.createElement('div');
            wrap.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect;
            f.componentInstance.startFocalDrag(new MouseEvent('mousedown'), wrap);
            document.dispatchEvent(new MouseEvent('mousemove', { clientX: 90, clientY: 90 }));
            document.dispatchEvent(new MouseEvent('mouseup'));
            expect([f.componentInstance.focalX(), f.componentInstance.focalY()]).toEqual([0.5, 0.5]);
        });

        it('a collection that cannot be read says so, and not that it has no description', () => {
            TestBed.resetTestingModule();
            setUp();
            media['getNodeMeta']!.mockReturnValue(down);
            TestBed.overrideComponent(CollectionDetailComponent, { set: { imports: [], schemas: [NO_ERRORS_SCHEMA] } });
            const f = TestBed.createComponent(CollectionDetailComponent);
            f.componentRef.setInput('path', '/media/shared');
            f.detectChanges();
            f.detectChanges();
            const page = f.nativeElement as HTMLElement;
            expect(page.querySelector('[role=alert]')?.textContent).toContain('could not be read');
            expect(page.textContent).not.toContain('No description');
        });
    });

    describe('a file', () => {
        function opened(a: MediaAssetDto) {
            const f = TestBed.createComponent(MediaDetailComponent);
            // As the page does: the saved file is handed back as the open one.
            f.componentInstance.saved.subscribe(saved => { f.componentRef.setInput('asset', saved); f.detectChanges(); });
            f.componentRef.setInput('asset', a);
            f.detectChanges();
            return f;
        }

        it('words typed while the save ran stay, unsaved', () => {
            const c = opened(asset('a1', 'Old')).componentInstance;
            c.titleControl.setValue('New');
            c.save();
            c.titleControl.setValue('New, and more');
            update.next(asset('a1', 'New'));
            expect(c.titleControl.value).toBe('New, and more');
            expect(c.dirty()).toBe(true);
            expect(c.saving()).toBe(false);
        });

        it('with none typed, the stored words are shown, clean', () => {
            const c = opened(asset('a1', 'Old')).componentInstance;
            c.titleControl.setValue('  New ');
            c.save();
            update.next(asset('a1', 'New'));
            expect(c.titleControl.value).toBe('New');
            expect(c.dirty()).toBe(false);
        });

        it('another language saved stays the one shown, so the next save cannot write its words over the main ones', () => {
            const c = opened(asset('a1', 'Picture')).componentInstance;
            c.switchLocale('de');
            c.titleControl.setValue('Neues Bild');
            c.save();
            expect(media['update']).toHaveBeenLastCalledWith('a1', expect.objectContaining({ title: 'Neues Bild' }), 'de');
            update.next(asset('a1', 'Neues Bild'));
            expect(c.activeLocale()).toBe('de');
            expect(c.titleControl.value).toBe('Neues Bild');
            c.save();
            expect(media['update']).toHaveBeenLastCalledWith('a1', expect.objectContaining({ title: 'Neues Bild' }), 'de');
        });

        it('saved in another language, the file handed on keeps its main words, so it opens with them next time', () => {
            const f = opened(asset('a1', 'Picture'));
            const handed: MediaAssetDto[] = [];
            f.componentInstance.saved.subscribe(saved => handed.push(saved));
            f.componentInstance.switchLocale('de');
            f.componentInstance.titleControl.setValue('Neues Bild');
            f.componentInstance.save();
            update.next({ ...asset('a1', 'Neues Bild'), tags: ['both'] });
            expect(handed).toHaveLength(1);
            expect(handed[0]).toMatchObject({ id: 'a1', title: 'Picture', tags: ['both'] });
        });

        it('a save answered after another file was opened does not open the first one again; the list hears of it', () => {
            const f = opened(asset('a1', 'Picture'));
            const handed: MediaAssetDto[] = [];
            f.componentInstance.saved.subscribe(saved => handed.push(saved));
            f.componentInstance.titleControl.setValue('New');
            f.componentInstance.save();
            f.componentRef.setInput('asset', asset('a2', 'Second'));
            f.detectChanges();
            update.next(asset('a1', 'New'));
            expect(handed).toEqual([]);
            expect(f.componentInstance.titleControl.value).toBe('Second');
            expect(assetSaved.map(a => a.title)).toEqual(['New']);
        });

        it('another file is shown in the main language with its own words, whatever was open', () => {
            const f = opened(asset('a1', 'Picture'));
            f.componentInstance.switchLocale('de');
            f.componentRef.setInput('asset', asset('a2', 'Second'));
            f.detectChanges();
            expect(f.componentInstance.activeLocale()).toBe('en');
            expect(f.componentInstance.titleControl.value).toBe('Second');
        });
    });

    describe('a collection', () => {
        function opened() {
            const f = TestBed.createComponent(CollectionDetailComponent);
            f.componentRef.setInput('path', '/media/shared');
            f.detectChanges();
            return f;
        }

        it('words typed while the save ran stay, unsaved; with none typed the stored ones are shown', () => {
            const c = opened().componentInstance;
            c.titleControl.setValue('New');
            c.save();
            c.titleControl.setValue('New, and more');
            meta.next({ title: 'New', description: '', canWrite: true });
            expect(c.titleControl.value).toBe('New, and more');
            expect(c.dirty()).toBe(true);

            c.save();
            meta.next({ title: 'New, and more', description: '', canWrite: true });
            expect(c.dirty()).toBe(false);
        });

        it('an answer for a collection no longer open is not shown over the one that is', () => {
            const f = opened();
            f.componentInstance.titleControl.setValue('New');
            f.componentInstance.save();
            media['getNodeMeta']!.mockReturnValue(of({ title: 'Other', description: '', canWrite: true }));
            f.componentRef.setInput('path', '/media/other');
            f.detectChanges();
            meta.next({ title: 'New', description: '', canWrite: true });
            expect(f.componentInstance.titleControl.value).toBe('Other');
        });
    });
});
