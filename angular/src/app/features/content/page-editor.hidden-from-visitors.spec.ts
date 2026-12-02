import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { of } from 'rxjs';
import { Store } from '@ngxs/store';
import { ConfirmDialogService, FieldWidgetRegistry, ToastService } from '@coolms/ui-angular';
import { ElevationService } from '@coolms/core-angular';
import { PageEditorComponent } from './page-editor.component';
import { PageService } from './page.service';
import { MarkdownService } from './markdown.service';
import { FileHistoryService } from './file-history.service';
import { EditorPanelsService } from './editor-panels.service';
import { PageSizeService } from './page-size.service';
import { ContentFieldPanelsService } from './content-field-panels.service';
import { EditorCollabService } from './editor-collab.service';
import { DtmplContentAdapter } from './dtmpl-content-adapter';
import { PageDto, PageVariantDto } from './page.types';
import { hiddenFromVisitorsMessage } from './hidden-from-visitors';

/**
 * A page saved with files a visitor with no account may not read says so, naming them, instead of going
 * out with images its visitors silently cannot load; a save with none says "Saved" as before. The Meta
 * panel's image widget gets the variant's display URL map, so it never draws a stored private URL.
 * The template is not rendered here: what is asked is what the editor reports and passes on.
 */
describe('PageEditorComponent: files visitors will not see', () => {
    const PAGE = { id: 'p1', slug: 'about', vfsPath: '/content/default/about' } as PageDto;
    const STORED = '/api/v1/vfs/files/preview?path=%2Fmedia%2Fprivate%2Fphoto.jpg';
    const SIGNED = '/api/v1/vfs/files/signed/n-1?u=1&k=preview&e=2&s=abc';
    const VARIANT = {
        id: 'v1', pageId: 'p1', locale: 'en', status: 'draft', title: 'About',
        extras: { ogImage: STORED }, displayUrls: { [STORED]: SIGNED },
    } as PageVariantDto;

    let pages: Record<string, jasmine.Spy>;
    let toast: { error: jasmine.Spy; success: jasmine.Spy; warning: jasmine.Spy; info: jasmine.Spy };

    function anEditorWhoseSaveAnswers(answer: object, variant: PageVariantDto = VARIANT): PageEditorComponent {
        pages = {
            listPageTypes: jasmine.createSpy('listPageTypes').and.returnValue(of([])),
            listVariants: jasmine.createSpy('listVariants').and.returnValue(of([variant])),
            getContent: jasmine.createSpy('getContent').and.returnValue(of({ content: '<p>body</p>' })),
            saveContent: jasmine.createSpy('saveContent').and.returnValue(of(answer)),
            updateVariant: jasmine.createSpy('updateVariant').and.returnValue(of(variant)),
            publishVariant: jasmine.createSpy('publishVariant').and.returnValue(of({ status: 'published' })),
            submitForReview: jasmine.createSpy('submitForReview').and.returnValue(of(variant)),
        };
        toast = {
            error: jasmine.createSpy('error'), success: jasmine.createSpy('success'),
            warning: jasmine.createSpy('warning'), info: jasmine.createSpy('info'),
        };
        const collab = {
            peers: signal([]),
            peerSaved: signal(null),
            stop: () => undefined,
            watch: () => undefined,
            acknowledgeSaved: () => undefined,
        };
        const seoPanel = {
            group: 'seo', label: 'SEO',
            fields: [{ name: 'ogImage', type: 'image', label: 'Share image', locked: false, widget: { kind: 'image' } }],
        };
        TestBed.configureTestingModule({
            imports: [PageEditorComponent],
            providers: [
                { provide: DialogRef, useValue: { close: () => undefined } },
                { provide: DIALOG_DATA, useValue: { page: PAGE } },
                { provide: PageService, useValue: pages },
                { provide: ToastService, useValue: toast },
                { provide: Store, useValue: { selectSnapshot: () => null } },
                { provide: ElevationService, useValue: { elevated: () => false, offerFor: () => of(false) } },
                { provide: MarkdownService, useValue: {} },
                { provide: ConfirmDialogService, useValue: { open: () => of(true) } },
                { provide: FileHistoryService, useValue: { log: () => of({ canWrite: false, revisions: [] }) } },
                { provide: EditorPanelsService, useValue: { getPanels: () => of([]) } },
                { provide: PageSizeService, useValue: { fetch: () => of({ options: [], pageSize: '', pageWidth: null }) } },
                { provide: ContentFieldPanelsService, useValue: { fetch: () => of({ panels: [seoPanel], values: {} }) } },
                { provide: FieldWidgetRegistry, useValue: { componentFor: () => null } },
                { provide: DtmplContentAdapter, useValue: {} },
            ],
        });
        TestBed.overrideComponent(PageEditorComponent, {
            set: { template: '', imports: [], providers: [{ provide: EditorCollabService, useValue: collab }] },
        });
        const fixture = TestBed.createComponent(PageEditorComponent);
        fixture.detectChanges();

        return fixture.componentInstance;
    }

    describe('the warning text', () => {
        it('names each file once, with its count', () => {
            expect(hiddenFromVisitorsMessage([
                { reference: 'm-1', name: 'photo.jpg' },
                { reference: '/api/v1/vfs/files/preview?path=%2Fplan.png', name: 'plan.png' },
                { reference: 'm-1', name: 'photo.jpg' },
            ])).toBe("2 files on this page are private, so visitors won't see them: photo.jpg, plan.png.");
        });

        it('says "1 file" for one, and falls back to the reference for a file with no name', () => {
            expect(hiddenFromVisitorsMessage([{ reference: '/media/private/x.png', name: '' }]))
                .toBe("1 file on this page is private, so visitors won't see it: /media/private/x.png.");
        });

        it('is null when there are none, or the server sends no list', () => {
            expect(hiddenFromVisitorsMessage([])).toBeNull();
            expect(hiddenFromVisitorsMessage(undefined)).toBeNull();
        });
    });

    it('a body save whose answer names hidden files warns, naming them', () => {
        const editor = anEditorWhoseSaveAnswers({
            contentHash: 'h2',
            hiddenFromVisitors: [{ reference: 'm-1', name: 'photo.jpg' }, { reference: 'm-2', name: 'plan.png' }],
        });

        editor.onTitleChange('About us');
        editor.saveAll();

        expect(toast.warning).toHaveBeenCalledOnceWith(
            "Saved. 2 files on this page are private, so visitors won't see them: photo.jpg, plan.png.", 'EN');
        expect(toast.success).not.toHaveBeenCalled();
    });

    it('the control: a save whose answer names none says Saved, and nothing else', () => {
        const editor = anEditorWhoseSaveAnswers({ contentHash: 'h2', hiddenFromVisitors: [] });

        editor.onTitleChange('About us');
        editor.saveAll();

        expect(toast.success).toHaveBeenCalledOnceWith('Saved', 'EN');
        expect(toast.warning).not.toHaveBeenCalled();
    });

    it('a save answered by a server that sends no list says Saved, as before', () => {
        const editor = anEditorWhoseSaveAnswers({ contentHash: 'h2' });

        editor.onTitleChange('About us');
        editor.saveAll();

        expect(toast.success).toHaveBeenCalledOnceWith('Saved', 'EN');
        expect(toast.warning).not.toHaveBeenCalled();
    });

    it('Publish warns the same way', () => {
        const editor = anEditorWhoseSaveAnswers({
            contentHash: 'h2', hiddenFromVisitors: [{ reference: 'm-1', name: 'photo.jpg' }],
        });

        editor.publish();

        expect(toast.warning).toHaveBeenCalledOnceWith(
            "Published. 1 file on this page is private, so visitors won't see it: photo.jpg.", 'EN');
    });

    it('hands the Meta panel image widget the variant display URL map', () => {
        const editor = anEditorWhoseSaveAnswers({ contentHash: 'h2' });

        expect(editor.seoConfigs()['ogImage']).toEqual({ kind: 'image', displayUrls: { [STORED]: SIGNED } });
    });

    it('hands the widget its config unchanged when the server sends no map', () => {
        const editor = anEditorWhoseSaveAnswers({ contentHash: 'h2' }, { ...VARIANT, displayUrls: undefined });

        expect(editor.seoConfigs()['ogImage']).toEqual({ kind: 'image' });
    });
});
