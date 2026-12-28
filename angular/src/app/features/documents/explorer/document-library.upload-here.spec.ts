import { Dialog } from '@angular/cdk/dialog';
import { HttpClient } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ElevationService } from '@coolms/core-angular';
import { DocumentInstanceService } from '@coolms/document-angular';
import {
    ConfirmDialogService, ContextMenuService, EscCoordinatorService, FileEditorRegistry, NativeDialogService, ToastService,
} from '@coolms/ui-angular';
import { Store } from '@ngxs/store';
import { NEVER, Subject, of } from 'rxjs';
import { EditAddress } from '../../edit/edit-address';
import { FilesAddressSync } from '../../vfs/files-address-sync';
import { VfsApiService } from '../../vfs/vfs-api.service';
import { VfsDownloadService } from '../../vfs/vfs-download.service';
import { DocumentSaveAsService } from '../save-as/save-as';
import { DocumentsUploadService } from '../upload/documents-upload.service';
import { WordTemplateService } from '../word/word-template.service';
import { DocumentAggregatorService } from './document-aggregator.service';
import { DocumentLibraryPage } from './document-library.page';
import { DocumentPageStateService } from './document-page-state.service';
import { FormatInfoService } from './format-info.service';

/**
 * "Upload here" on a folder of the tree says nothing of a template, and so it makes none: files are asked for and kept
 * in that folder, as Upload documents does in the current one.
 */
describe('DocumentLibraryPage: Upload here', () => {
    const chosen = new File(['x'], 'budget.xlsx');
    let kept: unknown[][];
    let dialogs: number;
    /** Whether the person may keep the file as a template; asked, they do. */
    let mayBeTemplate: boolean;
    let said: string[];
    let here: Subject<unknown>;
    let open: ReturnType<typeof signal<string>>;
    let page: { onToolbarAction(action: string): void };

    beforeEach(() => {
        kept = [];
        dialogs = 0;
        mayBeTemplate = false;
        said = [];
        here = new Subject<unknown>();
        open = signal('/home/u1/docs/current');
        // The person chooses one file at once.
        vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement): void {
            const files = new DataTransfer();
            files.items.add(chosen);
            this.files = files.files;
            this.dispatchEvent(new Event('change'));
        });

        const known: Record<string, unknown> = {
            propertiesPanelOpen: signal(false),
            selectedTemplate: signal(null),
            selectedDocument: signal(null),
            selectedId: signal(null),
            currentPath: open,
            rightPanelMode: signal('properties'),
            instancesScopePath: signal(null),
            loading: signal(false),
            templates: signal([]),
            uploadToFolderRequested$: here,
        };
        const state = new Proxy(known, {
            get: (all, name) => (typeof name !== 'string' || name in all ? Reflect.get(all, name) : name.endsWith('$') ? NEVER : () => undefined),
        });

        TestBed.configureTestingModule({
            imports: [DocumentLibraryPage],
            providers: [
                { provide: DocumentsUploadService, useValue: {
                    inspect: () => of([{
                        name: chosen.name, kind: 'xlsx', tags: 0, suggested: 'document', errors: [], asTemplate: { allowed: mayBeTemplate },
                    }]),
                    keep: (...asked: unknown[]) => { kept.push(asked); return of({ name: chosen.name }); },
                } },
                { provide: Dialog, useValue: { open: () => { dialogs++; return { closed: of(mayBeTemplate ? 'templates' : null) }; } } },
                { provide: FormatInfoService, useValue: { loadFormatInfo: () => of(null) } },
                { provide: DocumentAggregatorService, useValue: { listTemplates: () => of([]) } },
                { provide: ToastService, useValue: { success: (words: string) => said.push(words), info: (words: string) => said.push(words), error: () => undefined } },
                ...[
                    DocumentInstanceService, ContextMenuService, VfsDownloadService, HttpClient, Store, FileEditorRegistry, EditAddress,
                    ElevationService, NativeDialogService, VfsApiService, ConfirmDialogService, DocumentSaveAsService,
                    EscCoordinatorService, Router, WordTemplateService,
                ].map(service => ({ provide: service, useValue: {} })),
            ],
        });
        TestBed.overrideComponent(DocumentLibraryPage, { set: {
            template: '',
            imports: [],
            providers: [
                { provide: DocumentPageStateService, useValue: state },
                { provide: FilesAddressSync, useValue: { asked: () => null, follow: () => undefined } },
            ],
        } });
        const f = TestBed.createComponent(DocumentLibraryPage);
        f.detectChanges();
        page = f.componentInstance as unknown as typeof page;
    });
    afterEach(() => vi.restoreAllMocks());

    it('keeps the file as it is in the folder pressed, with no template dialog', async () => {
        here.next({ path: '/home/u1/docs/plans/', name: 'plans' });
        await vi.waitFor(() => expect(kept).toHaveLength(1));

        expect(kept).toEqual([[chosen, '/home/u1/docs/plans', 'document', false]]);
        expect(dialogs).toBe(0);
    });

    it.each([
        ['a folder not on screen by its name', { path: '/home/u1/docs', name: 'My documents' }, 'Uploaded budget.xlsx to My documents.'],
        ['no folder when it is the one on screen', { path: '/home/u1/docs/current', name: 'current' }, 'Uploaded budget.xlsx.'],
    ])('says where the file went: %s', async (_what, folder, words) => {
        here.next(folder);
        await vi.waitFor(() => expect(said).toEqual([words]));
    });

    it('makes nothing while the first folder is not known, and says so; with a folder the same press makes it', async () => {
        open.set('');
        for (const action of ['upload', 'new-folder', 'new-document', 'upload-document', 'new-template']) page.onToolbarAction(action);
        expect([kept, dialogs]).toEqual([[], 0]);
        expect(said).toEqual(Array(5).fill('Your folders are still loading. Try again in a moment.'));

        open.set('/home/u1/docs/current');
        page.onToolbarAction('upload-document');
        await vi.waitFor(() => expect(kept).toEqual([[chosen, '/home/u1/docs/current', 'document', false]]));
    });

    it('says it of a file kept as a template too', async () => {
        mayBeTemplate = true;
        here.next({ path: '/home/u1/docs', name: 'My documents' });
        await vi.waitFor(() => expect(said).toEqual(['Kept budget.xlsx as a template in My documents.']));

        expect(kept).toEqual([[chosen, '/home/u1/docs', 'template', false]]);
    });
});
