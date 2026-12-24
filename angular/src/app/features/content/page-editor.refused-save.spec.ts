import { vi } from 'vitest';
import type { Mock } from 'vitest';
import { NO_ERRORS_SCHEMA, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { NEVER, of, throwError } from 'rxjs';
import { Store } from '@ngxs/store';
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
import { PageDto, PageVariantDto } from './page.types';

/** A save the server refuses is said with its reason: the person can only put right what they are told. */
describe('PageEditorComponent -- a refused save', () => {
    const PATH = '/content/default/multilingual.html';
    const PAGE = { id: 'p1', slug: 'multilingual', vfsPath: PATH } as PageDto;
    const VARIANT = { id: 'v1', pageId: 'p1', locale: 'en', status: 'draft', title: 'Home', extras: {} } as unknown as PageVariantDto;
    const WHY = 'The page cannot hold a javascript: link in {widget:link}.';

    let pages: { [k: string]: Mock };
    let said: Mock;

    function anEditor(failure: unknown): ComponentFixture<PageEditorComponent> {
        said = vi.fn();
        pages = {
            getPageByVfsPath: vi.fn().mockReturnValue(of(PAGE)),
            listPageTypes: vi.fn().mockReturnValue(of([])),
            listVariants: vi.fn().mockReturnValue(of([VARIANT])),
            getContent: vi.fn().mockReturnValue(of({ content: '' })),
            saveContent: vi.fn().mockReturnValue(throwError(() => failure)),
        };
        const collab = { peers: signal([]), peerSaved: signal(null), stop: () => undefined, watch: () => undefined, acknowledgeSaved: () => undefined };
        TestBed.configureTestingModule({
            imports: [PageEditorComponent],
            providers: [
                { provide: DialogRef, useValue: { close: () => undefined, backdropClick: NEVER, keydownEvents: NEVER } },
                { provide: DIALOG_DATA, useValue: { node: { path: PATH } } },
                { provide: PageService, useValue: pages },
                { provide: ToastService, useValue: { error: said, success: () => undefined } },
                { provide: Store, useValue: { selectSnapshot: () => null } },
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

    const refusal = (body: unknown): HttpErrorResponse => new HttpErrorResponse({ status: 422, error: body });

    it.each([
        ['a field of the body', refusal({ violations: [{ propertyPath: 'content', message: WHY }] })],
        ['a declared problem', refusal({ type: '/errors/content/refused', title: 'Refused', detail: WHY })],
    ])('names the reason of %s, on Publish and on Submit for review', (_what, failure) => {
        const editor = anEditor(failure).componentInstance;
        editor.publish();
        expect(said.mock.calls).toEqual([['Save failed', WHY]]);
        expect(editor.saving()).toBe(false);

        editor.submitForReview();
        expect(said.mock.calls).toEqual([['Save failed', WHY], ['Save failed', WHY]]);
        expect(editor.saving()).toBe(false);
    });

    it('says only that it failed when there is no reason to name', () => {
        anEditor(new HttpErrorResponse({ status: 500, error: '<html>trace</html>' })).componentInstance.publish();

        expect(said.mock.calls).toEqual([['Save failed', undefined]]);
    });
});
