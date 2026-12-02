import { type WritableSignal, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { of, throwError } from 'rxjs';
import { Store } from '@ngxs/store';
import { ElevationService } from '@coolms/core-angular';
import { ConfirmDialogService, FieldWidgetRegistry, ToastService } from '@coolms/ui-angular';
import { PageEditorComponent } from './page-editor.component';
import { PageService } from './page.service';
import { MarkdownService } from './markdown.service';
import { FileHistoryService } from './file-history.service';
import { EditorPanelsService } from './editor-panels.service';
import { PageSizeService } from './page-size.service';
import { ContentFieldPanelsService } from './content-field-panels.service';
import { EditorCollabService } from './editor-collab.service';
import { DtmplContentAdapter } from './dtmpl-content-adapter';
import { PageDto, PagePermissionsDto, PageVariantDto } from './page.types';

/**
 * Reading goes by permissions; elevation is only for the changes a person's own rights don't cover (the product owner,
 * 2026-12-02). The page lookup says what the person may do: change the page now, change it once elevated, or only read
 * it. The template is not rendered here: what is asked is what the editor allows and what it sends.
 */
describe('PageEditorComponent -- what the person may do with the page', () => {
    const VARIANT = { id: 'v1', pageId: 'p1', locale: 'en', status: 'draft', title: 'About', extras: {} } as PageVariantDto;

    let pages: { listPageTypes: jasmine.Spy; listVariants: jasmine.Spy; getContent: jasmine.Spy; saveContent: jasmine.Spy;
        updateVariant: jasmine.Spy; publishVariant: jasmine.Spy; getPageByVfsPath: jasmine.Spy };
    let elevated: WritableSignal<boolean>;
    let offerFor: jasmine.Spy;

    function anEditor(permissions: PagePermissionsDto | undefined, opts: { grant?: boolean; vfsPath?: string; lookup?: unknown } = {}): PageEditorComponent {
        const page = { id: 'p1', slug: 'about', vfsPath: opts.vfsPath ?? '/content/default/about', permissions } as PageDto;
        pages = {
            listPageTypes: jasmine.createSpy('listPageTypes').and.returnValue(of([])),
            listVariants: jasmine.createSpy('listVariants').and.returnValue(of([VARIANT])),
            getContent: jasmine.createSpy('getContent').and.returnValue(of({ content: '<p>the stored body</p>' })),
            saveContent: jasmine.createSpy('saveContent').and.returnValue(of({ contentHash: 'h2' })),
            updateVariant: jasmine.createSpy('updateVariant').and.returnValue(of(VARIANT)),
            publishVariant: jasmine.createSpy('publishVariant').and.returnValue(of({ status: 'published' })),
            getPageByVfsPath: jasmine.createSpy('getPageByVfsPath').and.returnValue(opts.lookup ?? of(page)),
        };
        elevated = signal(false);
        offerFor = jasmine.createSpy('offerFor').and.callFake(() => {
            if (opts.grant) elevated.set(true);
            return of(!!opts.grant);
        });
        const collab = { peers: signal([]), peerSaved: signal(null), stop: () => undefined, watch: () => undefined, acknowledgeSaved: () => undefined };
        TestBed.configureTestingModule({
            imports: [PageEditorComponent],
            providers: [
                { provide: DialogRef, useValue: { close: () => undefined } },
                { provide: DIALOG_DATA, useValue: opts.lookup ? { node: { path: page.vfsPath } } : { page } },
                { provide: PageService, useValue: pages },
                { provide: ToastService, useValue: { error: jasmine.createSpy('error'), success: jasmine.createSpy('success') } },
                { provide: Store, useValue: { selectSnapshot: () => null } },
                { provide: ElevationService, useValue: { elevated: () => elevated(), offerFor } },
                { provide: MarkdownService, useValue: {} },
                { provide: ConfirmDialogService, useValue: { open: () => of(true) } },
                { provide: FileHistoryService, useValue: { log: () => of({ canWrite: false, revisions: [] }) } },
                { provide: EditorPanelsService, useValue: { getPanels: () => of([]) } },
                { provide: PageSizeService, useValue: { fetch: () => of({ options: [], pageSize: '', pageWidth: null }) } },
                { provide: ContentFieldPanelsService, useValue: { fetch: () => of({ panels: [] }) } },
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

    it('may write: editable, and Publish publishes without asking', () => {
        const editor = anEditor({ read: true, write: true, writeNeedsElevation: false });

        expect(editor.readOnly()).toBeFalse();
        expect(editor.writeOffReason()).toBeNull();
        editor.publish();

        expect(offerFor).not.toHaveBeenCalled();
        expect(pages.publishVariant).toHaveBeenCalled();
    });

    it('may write once elevated: the body is read without elevation and shown read only; Publish asks first', () => {
        const editor = anEditor({ read: true, write: false, writeNeedsElevation: true });

        expect(pages.getContent).withContext('the body is read, no elevation asked for').toHaveBeenCalled();
        expect(offerFor).not.toHaveBeenCalled();
        expect(editor.activeBodyUnreadable()).toBeFalse();
        expect(editor.readOnly()).toBeTrue();
        expect(editor.writeOffReason()).withContext('Publish is on: pressed, it asks').toBeNull();

        editor.publish();

        expect(offerFor).toHaveBeenCalledTimes(1);
        expect(pages.publishVariant).withContext('refused: nothing is published').not.toHaveBeenCalled();
    });

    it('may write once elevated, and elevates: Publish runs after the question, and the editor turns editable', () => {
        const editor = anEditor({ read: true, write: false, writeNeedsElevation: true }, { grant: true });

        editor.publish();

        expect(offerFor).toHaveBeenCalledTimes(1);
        expect(pages.publishVariant).toHaveBeenCalled();
        expect(editor.readOnly()).toBeFalse();
    });

    it('may only read: read only, Publish, Rename and Save off with the reason, and no elevation offered', () => {
        const editor = anEditor({ read: true, write: false, writeNeedsElevation: false });

        expect(editor.readOnly()).toBeTrue();
        expect(editor.writeOffReason()).toBe('You can read this page but not change it.');
        expect(editor.changeReason()).toBe('You can read this page but not change it.');
        editor.askToChange();
        expect(offerFor).not.toHaveBeenCalled();
    });

    it('a lookup without permissions leaves it to the server: editable, nothing asked', () => {
        const editor = anEditor(undefined);

        expect(editor.readOnly()).toBeFalse();
        editor.publish();
        expect(offerFor).not.toHaveBeenCalled();
        expect(pages.publishVariant).toHaveBeenCalled();
    });

    it('a page the person cannot read: our access wording, not an elevation wall', () => {
        const refusal = new HttpErrorResponse({ status: 403, error: { type: '/errors/files/permission-denied' } });
        const editor = anEditor(undefined, { lookup: throwError(() => refusal) });

        expect(editor.loadFailure()).toBe(refusal);
        expect(editor.loadFailureTitle()).toBe("You don't have access to this page");
    });

    it('an index page is named with its folder; any other page by its own name', () => {
        expect(anEditor(undefined, { vfsPath: '/content/coolms-docs/index' }).headerName()).toBe('coolms-docs / index');
        TestBed.resetTestingModule();
        expect(anEditor(undefined, { vfsPath: '/content/coolms-docs/getting-started' }).headerName()).toBe('getting-started');
    });
});
