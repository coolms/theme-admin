import { NO_ERRORS_SCHEMA, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { of, throwError } from 'rxjs';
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

/**
 * A page that could not be read is said to be so, never shown as a page with no variants: a refusal for want of an
 * elevated session is the failure state (whose Elevate it carries), with Retry reading the page again.
 */
describe('PageEditorComponent -- a page that could not be read', () => {
    const PATH = '/content/default/multilingual.html';
    const PAGE = { id: 'p1', slug: 'multilingual', vfsPath: PATH } as PageDto;
    const VARIANT = { id: 'v1', pageId: 'p1', locale: 'en', status: 'draft', title: 'Home', extras: {} } as unknown as PageVariantDto;
    const REFUSED = new HttpErrorResponse({ status: 403, statusText: 'Forbidden', error: { detail: 'This needs an elevated session.' } });

    let pages: { [k: string]: jasmine.Spy };

    function anEditor(): ComponentFixture<PageEditorComponent> {
        pages = {
            getPageByVfsPath: jasmine.createSpy('getPageByVfsPath').and.returnValues(throwError(() => REFUSED), of(PAGE)),
            listPageTypes: jasmine.createSpy('listPageTypes').and.returnValue(of([])),
            listVariants: jasmine.createSpy('listVariants').and.returnValue(of([VARIANT])),
            getContent: jasmine.createSpy('getContent').and.returnValue(of({ content: '' })),
        };
        const collab = { peers: signal([]), peerSaved: signal(null), stop: () => undefined, watch: () => undefined, acknowledgeSaved: () => undefined };
        TestBed.configureTestingModule({
            imports: [PageEditorComponent],
            providers: [
                { provide: DialogRef, useValue: { close: () => undefined } },
                { provide: DIALOG_DATA, useValue: { node: { path: PATH } } },
                { provide: PageService, useValue: pages },
                { provide: ToastService, useValue: { error: () => undefined, success: () => undefined } },
                { provide: Store, useValue: { selectSnapshot: () => null } },
                { provide: ElevationService, useValue: { elevated: () => false, offerFor: () => of(false) } },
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
            set: { imports: [], schemas: [NO_ERRORS_SCHEMA], providers: [{ provide: EditorCollabService, useValue: collab }] },
        });
        const fixture = TestBed.createComponent(PageEditorComponent);
        fixture.detectChanges();

        return fixture;
    }

    it('a refused read is the failure state with the refusal, not "No variants yet"', () => {
        const f = anEditor();
        f.detectChanges();
        const root: HTMLElement = f.nativeElement;

        expect(root.querySelector('cms-state')).withContext('the failure state').not.toBeNull();
        expect(root.textContent).not.toContain('No variants yet');
        expect(f.componentInstance.loadFailure()).toBe(REFUSED);
        expect(pages['listVariants']).not.toHaveBeenCalled();
    });

    it('Retry reads the page again and, read, shows its variants', () => {
        const f = anEditor();
        f.componentInstance.retryLoad();
        f.detectChanges();

        expect(pages['getPageByVfsPath']).toHaveBeenCalledTimes(2);
        expect(f.componentInstance.loadFailure()).toBeNull();
        expect(f.componentInstance.variants().map(v => v.locale)).toEqual(['en']);
        expect(f.nativeElement.querySelector('cms-state')).toBeNull();
    });
});
