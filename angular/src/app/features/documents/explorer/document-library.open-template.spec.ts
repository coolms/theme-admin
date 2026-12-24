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

const XLTX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.template';
const POTX = 'application/vnd.openxmlformats-officedocument.presentationml.template';

/** A template of the library opens as the same file does in the File System: in its editor, else in the viewer. */
describe('DocumentLibraryPage: a template is opened', () => {
    let edited: string[];
    let viewed: { mimeType?: string; filename?: string }[];
    let open: Subject<unknown>;

    beforeEach(() => {
        edited = [];
        viewed = [];
        open = new Subject<unknown>();
        const known: Record<string, unknown> = {
            propertiesPanelOpen: signal(false),
            selectedTemplate: signal(null),
            selectedDocument: signal(null),
            selectedId: signal(null),
            currentPath: signal('/home/u1/docs'),
            rightPanelMode: signal('properties'),
            instancesScopePath: signal(null),
            loading: signal(false),
            templates: signal([]),
            templateOpenRequested$: open,
        };
        const state = new Proxy(known, {
            get: (all, name) => (typeof name !== 'string' || name in all ? Reflect.get(all, name) : name.endsWith('$') ? NEVER : () => undefined),
        });

        TestBed.configureTestingModule({
            imports: [DocumentLibraryPage],
            providers: [
                { provide: FileEditorRegistry, useValue: { hasEditorForMime: (mime: string | null) => mime === XLTX } },
                { provide: Store, useValue: { selectSnapshot: () => ({ apiBase: '/api/v1' }) } },
                { provide: HttpClient, useValue: { get: (url: string) => of({ path: decodeURIComponent(url.split('path=')[1]) }) } },
                { provide: EditAddress, useValue: { openFromHere: (node: { path: string }) => { edited.push(node.path); return true; } } },
                { provide: Dialog, useValue: { open: (_viewer: unknown, asked: { data: { mimeType?: string } }) => { viewed.push(asked.data); return { closed: NEVER }; } } },
                { provide: DocumentInstanceService, useValue: { previewUrl: () => null, getDownloadUrl: () => '/file' } },
                { provide: FormatInfoService, useValue: { loadFormatInfo: () => of(null), extensionForMime: () => null } },
                { provide: DocumentAggregatorService, useValue: { listTemplates: () => of([]) } },
                { provide: ToastService, useValue: { success: () => undefined, error: () => undefined, info: () => undefined } },
                ...[
                    ContextMenuService, VfsDownloadService, ElevationService, NativeDialogService, VfsApiService, ConfirmDialogService,
                    DocumentSaveAsService, DocumentsUploadService, EscCoordinatorService, Router, WordTemplateService,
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
        TestBed.createComponent(DocumentLibraryPage).detectChanges();
    });

    const template = (sourceMimeType: string, path: string | null): object => ({
        id: 't1', name: 'Budget', slug: 'budget', format: 'spreadsheet', native: false, sourceMimeType, path,
    });

    it('in the editor registered for its file', () => {
        open.next(template(XLTX, '/home/u1/docs/.templates/budget.xltx'));

        expect(edited).toEqual(['/home/u1/docs/.templates/budget.xltx']);
        expect(viewed).toEqual([]);
    });

    it.each([
        ['has no editor', POTX, '/home/u1/docs/.templates/budget.potx', 'budget.potx'],
        ['has no path to open it by', XLTX, null, 'budget.xltx'],
    ])('in the viewer when it %s', (_why, mime, path, filename) => {
        open.next(template(mime, path));

        expect(edited).toEqual([]);
        expect(viewed.map(v => [v.mimeType, v.filename])).toEqual([[mime, filename]]);
    });
});
