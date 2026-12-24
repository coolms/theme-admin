import { Dialog } from '@angular/cdk/dialog';
import type { Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Store } from '@ngxs/store';
import { Subject, of, throwError } from 'rxjs';
import { UserPreferencesService } from '@coolms/core-angular';
import { KeyboardScopeService, ToastService, UnsavedChangesService } from '@coolms/ui-angular';
import { ConsoleSettingsService } from '../settings/console-settings.service';
import { CollectionDetailComponent } from './collection-detail.component';
import { MediaDetailSlotComponent } from './media-detail-slot.component';
import { MediaDetailComponent } from './media-detail.component';
import { MediaLibraryPage } from './media-library.page';
import { MediaPageStateService } from './media-page-state.service';
import { MediaService } from './media.service';
import type { MediaAssetDto, NodeMetaDto } from './media.types';

/**
 * The words typed in the media library's right panel are never dropped without a question: not when another file is
 * selected or the panel is closed, and not when the list is read again, which a file added by anybody brings about.
 */
describe('media: the right panel and its unsaved words', () => {
    const asset = (id: string, title = id): MediaAssetDto =>
        ({ id, title, description: '', tags: [], mimeType: 'image/png', status: 'ready', focalPoint: [0.5, 0.5] }) as unknown as MediaAssetDto;
    /** What the person answers, and what each question was about. */
    let answer: 'save' | 'discard' | 'cancel';
    let asked: unknown[];
    let media: { [k: string]: ReturnType<typeof vi.fn> };
    let state: MediaPageStateService;

    /** Lets the effects run, and what waits for an answer. */
    const settle = async (): Promise<void> => {
        for (let i = 0; i < 5; i++) {
            TestBed.tick();
            await Promise.resolve();
            await new Promise(done => setTimeout(done));
        }
    };

    beforeEach(() => setUp([
        { provide: Dialog, useValue: { open: (_: unknown, o: { data: { what?: string } }) => { asked.push(o.data.what); return { closed: of(answer) }; } } },
    ]));

    function setUp(dialog: Provider[]): void {
        answer = 'cancel';
        asked = [];
        media = {
            update: vi.fn((id: string, words: { title: string }) => of(asset(id, words.title))),
            get: vi.fn((id: string) => of(asset(id, 'Bild'))),
            getNodeMeta: vi.fn(() => of({ title: 'Shared', description: '', canWrite: true })),
            updateNodeMeta: vi.fn(() => of({ title: 'Kept', description: '', canWrite: true })),
        };
        TestBed.configureTestingModule({
            providers: [
                MediaPageStateService,
                { provide: MediaService, useValue: media },
                { provide: Store, useValue: { selectSnapshot: () => ({ platformDefaults: { locale: 'en' } }) } },
                ...dialog,
                { provide: ToastService, useValue: { success: () => undefined, error: () => undefined } },
                { provide: UserPreferencesService, useValue: { getPageState: () => null, setPageState: () => undefined } },
                { provide: ConsoleSettingsService, useValue: { explorerView: () => null } },
            ],
        });
        for (const c of [MediaDetailComponent, CollectionDetailComponent]) {
            TestBed.overrideComponent(c, { set: { template: '', imports: [] } });
        }
        state = TestBed.inject(MediaPageStateService);
        state.assets.set([asset('a1', 'First'), asset('a2', 'Second'), asset('a3', 'Third')]);
    }

    /** The first file open in its panel, with a title typed and not saved. */
    async function typedIn(): Promise<MediaDetailComponent> {
        state.selectedIds.set(['a1']);
        await state.showPanel({ asset: state.assets()[0] });
        const f = TestBed.createComponent(MediaDetailComponent);
        f.componentRef.setInput('asset', state.activeAsset());
        f.componentInstance.saved.subscribe(saved => state.activeAsset.set(saved));
        f.detectChanges();
        f.componentInstance.titleControl.setValue('Typed');
        await settle();
        return f.componentInstance;
    }

    it('follows the selection without a question when nothing is unsaved', async () => {
        state.selectedIds.set(['a1']);
        await state.showPanel({ asset: state.assets()[0] });
        state.selectedIds.set(['a2']);
        await settle();
        expect(state.activeAsset()?.id).toBe('a2');
        state.selectedIds.set(['a2', 'a3']);
        await settle();
        expect(state.activeAsset()?.id, 'still one of those selected').toBe('a2');
        state.selectedIds.set([]);
        await settle();
        expect(state.activeAsset()).toBeNull();
        expect(asked).toEqual([]);
    });

    it('another file selected asks once, by the name of the file; Cancel keeps the words and selects their file again', async () => {
        const c = await typedIn();
        state.selectedIds.set(['a2']);
        await settle();
        expect(asked).toEqual(['First']);
        expect(state.activeAsset()?.id).toBe('a1');
        expect(state.selectedIds()).toEqual(['a1']);
        expect(c.titleControl.value).toBe('Typed');
        expect(c.dirty()).toBe(true);
    });

    it('Save saves the words to their own file, then shows the other one', async () => {
        await typedIn();
        answer = 'save';
        state.selectedIds.set(['a2']);
        await settle();
        expect(media['update']).toHaveBeenCalledExactlyOnceWith('a1', expect.objectContaining({ title: 'Typed' }), 'en');
        expect(asked).toHaveLength(1);
        expect(state.activeAsset()?.id).toBe('a2');
        expect(state.selectedIds()).toEqual(['a2']);
    });

    it('a refused save keeps the panel and the words', async () => {
        const c = await typedIn();
        answer = 'save';
        media['update']!.mockReturnValue(throwError(() => new Error('refused')));
        state.selectedIds.set(['a2']);
        await settle();
        expect(state.activeAsset()?.id).toBe('a1');
        expect(c.titleControl.value).toBe('Typed');
        expect(c.saving()).toBe(false);
    });

    it('Don\'t save shows the other file', async () => {
        await typedIn();
        answer = 'discard';
        state.selectedIds.set(['a2']);
        await settle();
        expect(media['update']).not.toHaveBeenCalled();
        expect(state.activeAsset()?.id).toBe('a2');
    });

    it('the list read again keeps the panel open, and asks nothing', async () => {
        const c = await typedIn();
        const read = state.assets();
        state.assets.set([]);
        await settle();
        expect(state.activeAsset()?.id, 'while it is read').toBe('a1');
        state.assets.set([asset('new'), ...read]);
        await settle();
        expect(state.activeAsset()?.id).toBe('a1');
        expect(c.titleControl.value).toBe('Typed');
        expect(asked).toEqual([]);
    });

    it('another folder clears the selection, so the panel closes, or asks for its words', async () => {
        await typedIn();
        state.currentDir.set('/media/other');
        state.assets.set([]);
        await settle();
        expect(asked).toEqual(['First']);
        expect(state.activeAsset()?.id).toBe('a1');
        expect(state.selectedIds(), 'a file of another folder is not selected').toEqual([]);

        answer = 'discard';
        state.selectedIds.set([]);
        await settle();
        expect(state.activeAsset()).toBeNull();
    });

    it('closing the panel, Properties and a collection\'s properties ask as well', async () => {
        const page = Object.assign(Object.create(MediaLibraryPage.prototype) as object, { state }) as unknown as {
            togglePropertiesPanel(a: MediaAssetDto): void;
            toggleCollectionProperties(path: string, name: string): void;
            onKeydown(e: KeyboardEvent): boolean;
        };
        const slot = TestBed.runInInjectionContext(() => new MediaDetailSlotComponent());
        await typedIn();
        const ways: [string, () => unknown][] = [
            ['the cross', () => slot.state.showPanel(null)],
            ['Properties', () => page.togglePropertiesPanel(state.assets()[0])],
            ['a collection', () => page.toggleCollectionProperties('/media/shared', 'shared')],
            ['Escape', () => page.onKeydown(new KeyboardEvent('keydown', { key: 'Escape' }))],
        ];
        for (const [name, go] of ways) {
            asked = [];
            go();
            await settle();
            expect(asked, name).toEqual(['First']);
            expect(state.activeAsset()?.id, name).toBe('a1');
            expect(state.activeCollection(), name).toBeNull();
        }
        answer = 'discard';
        page.toggleCollectionProperties('/media/shared', 'shared');
        await settle();
        expect(state.activeAsset()).toBeNull();
        expect(state.activeCollection()).toEqual({ path: '/media/shared', name: 'shared' });
    });

    it('Escape on the question itself closes it and asks no more: the key that closed it goes no further', async () => {
        TestBed.resetTestingModule();
        setUp([]); // the real dialog, and a real key
        const page = Object.assign(Object.create(MediaLibraryPage.prototype) as object, { state }) as unknown as {
            onKeydown(e: KeyboardEvent): boolean;
        };
        TestBed.inject(KeyboardScopeService).bind(document.createElement('div'), event => page.onKeydown(event));
        const questions = () => document.querySelectorAll('.cdk-dialog-container').length;
        const c = await typedIn();
        state.selectedIds.set(['a2']);
        await settle();
        expect(questions()).toBe(1);

        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true, cancelable: true }));
        await settle();

        expect(questions()).toBe(0);
        expect(state.selectedIds()).toEqual(['a1']);
        expect(c.titleControl.value).toBe('Typed');
        expect(c.dirty()).toBe(true);
    });

    it('a selection that changes while the question is open asks no second one', async () => {
        const closed = new Subject<string>();
        TestBed.resetTestingModule();
        setUp([{ provide: Dialog, useValue: { open: (_: unknown, o: { data: { what?: string } }) => { asked.push(o.data.what); return { closed }; } } }]);
        await typedIn();
        state.selectedIds.set(['a2']);
        await settle();
        state.selectedIds.set(['a3']);
        await settle();
        expect(asked).toEqual(['First']);

        closed.next('cancel');
        closed.complete();
        await settle();
        expect(asked).toEqual(['First']);
        expect(state.selectedIds()).toEqual(['a1']);
    });

    it('a key that something else has taken already does nothing on the page', () => {
        const page = Object.assign(Object.create(MediaLibraryPage.prototype) as object, { state }) as unknown as {
            onKeydown(e: KeyboardEvent): boolean;
        };
        state.selectedIds.set(['a1']);
        const taken = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
        taken.preventDefault();
        expect(page.onKeydown(taken)).toBe(false);
        expect(state.selectedIds()).toEqual(['a1']);

        expect(page.onKeydown(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }))).toBe(false);
        expect(state.selectedIds()).toEqual([]);
    });

    it('a picture saved under a new name does not take the place of the file open', async () => {
        const slot = TestBed.runInInjectionContext(() => new MediaDetailSlotComponent());
        await typedIn();
        slot.onSaved(asset('copy'));
        await settle();
        expect(state.activeAsset()?.id).toBe('a1');
        slot.onSaved(asset('a1', 'Saved'));
        expect(state.activeAsset()?.title).toBe('Saved');
    });

    it('a closed panel is asked about no more', async () => {
        const f = TestBed.createComponent(MediaDetailComponent);
        f.componentRef.setInput('asset', asset('a1'));
        f.detectChanges();
        f.componentInstance.titleControl.setValue('Typed');
        const unsaved = TestBed.inject(UnsavedChangesService);
        expect(unsaved.anyDirty()).toBe(true);
        f.destroy();
        expect(unsaved.size).toBe(0);
    });

    it('a language that could not be read leaves the one before, so its words are not saved as the other\'s', () => {
        const f = TestBed.createComponent(MediaDetailComponent);
        f.componentRef.setInput('asset', asset('a1', 'Picture'));
        f.detectChanges();
        media['get']!.mockReturnValue(throwError(() => new Error('down')));
        f.componentInstance.switchLocale('de');
        expect(f.componentInstance.activeLocale()).toBe('en');
        expect(f.componentInstance.localeLoading()).toBe(false);
        expect(f.componentInstance.titleControl.value).toBe('Picture');
    });

    it('a language answered after another file was opened is not shown over it', () => {
        const late = new Subject<MediaAssetDto>();
        media['get']!.mockReturnValue(late);
        const f = TestBed.createComponent(MediaDetailComponent);
        f.componentRef.setInput('asset', asset('a1', 'Picture'));
        f.detectChanges();
        f.componentInstance.switchLocale('de');
        f.componentRef.setInput('asset', asset('a2', 'Second'));
        f.detectChanges();
        expect(f.componentInstance.localeLoading()).toBe(false);
        late.next(asset('a1', 'Bild'));
        expect(f.componentInstance.titleControl.value).toBe('Second');
    });

    describe('a collection', () => {
        function opened() {
            const f = TestBed.createComponent(CollectionDetailComponent);
            f.componentRef.setInput('path', '/media/shared');
            f.componentRef.setInput('name', 'shared');
            f.detectChanges();
            return f;
        }

        it('asks by its name, and saves its words', async () => {
            await state.showPanel({ collection: { path: '/media/shared', name: 'shared' } });
            const f = opened();
            f.componentInstance.titleControl.setValue('Kept');
            answer = 'save';
            expect(await state.showPanel(null)).toBe(true);
            expect(asked).toEqual(['shared']);
            expect(media['updateNodeMeta']).toHaveBeenCalledExactlyOnceWith('/media/shared', expect.objectContaining({ title: 'Kept' }), 'en');
            expect(state.activeCollection()).toBeNull();
        });

        it('a refused save of it keeps the panel and the words', async () => {
            await state.showPanel({ collection: { path: '/media/shared', name: 'shared' } });
            const f = opened();
            f.componentInstance.titleControl.setValue('Kept');
            answer = 'save';
            media['updateNodeMeta']!.mockReturnValue(throwError(() => new Error('refused')));
            expect(await state.showPanel(null)).toBe(false);
            expect(state.activeCollection()?.path).toBe('/media/shared');
            expect(f.componentInstance.titleControl.value).toBe('Kept');
            expect(f.componentInstance.saving()).toBe(false);
        });

        it('one whose words could not be read shows none and takes none, never those of the one before', () => {
            const f = opened();
            expect(f.componentInstance.titleControl.value).toBe('Shared');
            expect(f.componentInstance.known()).toBe(true);
            media['getNodeMeta']!.mockReturnValue(throwError(() => new Error('down')));
            f.componentRef.setInput('path', '/media/other');
            f.detectChanges();
            expect(f.componentInstance.titleControl.value).toBe('');
            expect(f.componentInstance.canWrite(), 'Save is off').toBe(false);
            expect(f.componentInstance.known(), 'and nobody is told they have no right').toBe(false);
        });

        it('a language that could not be read leaves the one before; an answer that comes late is not shown', () => {
            const f = opened();
            media['getNodeMeta']!.mockReturnValue(throwError(() => new Error('down')));
            f.componentInstance.switchLocale('de');
            expect(f.componentInstance.activeLocale()).toBe('en');
            expect(f.componentInstance.titleControl.value).toBe('Shared');

            const late = new Subject<NodeMetaDto>();
            media['getNodeMeta']!.mockReturnValueOnce(late).mockReturnValue(of({ title: 'Other', description: '', canWrite: true }));
            f.componentInstance.switchLocale('de');
            f.componentRef.setInput('path', '/media/other');
            f.detectChanges();
            late.next({ title: 'Geteilt', description: '', canWrite: true });
            expect(f.componentInstance.titleControl.value).toBe('Other');
        });
    });
});
