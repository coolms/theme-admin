import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Store } from '@ngxs/store';
import { of, Subject } from 'rxjs';
import { ContextMenuService, FileEditorRegistry, PageFooterService } from '@coolms/ui-angular';
import { AppConfigState } from '@coolms/core-angular';
import { FolderContentComponent } from './folder-content.component';
import { documentOf, DocumentPageStateService } from './document-page-state.service';
import { FormatInfoService } from './format-info.service';
import { VfsApiService } from '../../vfs/vfs-api.service';
import type { NodeDto } from '../../vfs/vfs.types';
import { placeOf } from '../shared/document-explorer.types';

/**
 * A folder's documents and templates in one list (a template is a kind of file, not a place). The
 * open folder is the only folder read; the server filters it by kind; a template says so beside its name in the
 * catalogue's words; the search narrows the list by name. No Templates folder is read, shown or stood in.
 */
describe('FolderContentComponent -- documents and templates in one list', () => {
    const KINDS = {
        fileKinds: {
            kinds: [
                { id: 'word', label: 'Word document', icon: 'file-word', badge: null, badgeLabel: null },
                { id: 'document-template', label: 'Document template', icon: 'file-template', badge: 'template', badgeLabel: 'Template' },
            ],
        },
    };
    const node = (id: string, path: string, fileKind: string | null, type = 'file'): NodeDto =>
        ({ id, path, name: path.split('/').pop()!, type, fileKind, extension: path.split('.').pop() ?? null } as unknown as NodeDto);

    let calls: { path: string; kind: string | undefined }[];
    let menus: Record<string, unknown>[];
    let answers: Record<string, NodeDto[]>;
    let state: {
        currentPath: ReturnType<typeof signal<string>>;
        spaceRoot: ReturnType<typeof signal<string | null>>;
        kindFilter: ReturnType<typeof signal<'all' | 'documents' | 'templates'>>;
        nameSearch: ReturnType<typeof signal<string>>;
        templates: ReturnType<typeof signal<unknown[]>>;
        fileOpenRequested$: Subject<NodeDto>;
        newDocumentRequested$: Subject<void>;
        [k: string]: unknown;
    };

    // As the server answers it: the file-kind table is a property of the theme config, beside the manifest, and the
    // manifest carries none.
    function opened(config: object = KINDS) {
        const manifest = { apiBase: '/api/v1' };
        const answer = (selector: unknown): unknown =>
            selector === AppConfigState.config ? { ...config, manifest } : selector === AppConfigState.manifest ? manifest : null;
        TestBed.configureTestingModule({
            imports: [FolderContentComponent],
            providers: [
                { provide: Store, useValue: { selectSnapshot: answer } },
                { provide: DocumentPageStateService, useValue: state },
                {
                    provide: VfsApiService,
                    useValue: {
                        listDirectory: (path: string, kind?: string) => {
                            calls.push({ path, kind });
                            return of(answers[path] ?? []);
                        },
                    },
                },
                {
                    provide: ContextMenuService,
                    useValue: { openFromNodes: (_event: MouseEvent, _nodes: unknown, context: Record<string, unknown>) => menus.push(context) },
                },
                { provide: PageFooterService, useValue: { update: () => undefined } },
            ],
        });
        const f = TestBed.createComponent(FolderContentComponent);
        f.detectChanges();
        return f;
    }

    beforeEach(() => {
        calls = [];
        answers = {
            '/docs/hr': [
                node('d1', '/docs/hr/Offer.docx', 'word'),
                node('t1', '/docs/hr/Letter.dtmpl', 'document-template'),
                node('f1', '/docs/hr/old', null, 'directory'),
            ],
        };
        state = {
            currentPath: signal('/docs/hr'),
            spaceRoot: signal<string | null>('/docs'),
            kindFilter: signal<'all' | 'documents' | 'templates'>('all'),
            nameSearch: signal(''),
            templates: signal<unknown[]>([
                { id: 't1', name: 'Letter', slug: 'letter', format: 'docx' },
                { id: 't9', name: 'Elsewhere', slug: 'elsewhere', format: 'docx' },
            ]),
            viewMode: signal('large'),
            selectedId: signal(null),
            rightPanelMode: signal('properties'),
            toolbarNodes: signal([]),
            selectTemplate: () => undefined,
            dispatchAction: () => undefined,
            fileOpenRequested$: new Subject<NodeDto>(),
            newDocumentRequested$: new Subject<void>(),
            folderVersion: signal(0),
            deletedDocuments: signal<ReadonlySet<string>>(new Set<string>()),
            selectedDocument: signal<unknown>(null),
            selectDocument: (n: NodeDto | null) => (state['selectedDocument'] as ReturnType<typeof signal<unknown>>).set(n === null ? null : documentOf(n)),
        };
        menus = [];
    });

    const text = (f: { nativeElement: HTMLElement }) => f.nativeElement.textContent ?? '';

    it('reads the open folder alone: its documents and its templates side by side, no filter sent for All', () => {
        const f = opened();
        expect(calls).toEqual([{ path: '/docs/hr', kind: undefined }]);
        expect(text(f)).toContain('Offer.docx');
        expect(text(f)).toContain('Letter');
        expect(text(f), 'a template that lies in another folder is not here').not.toContain('Elsewhere');
    });

    it('asks for nothing and says it is loading while the first folder is not known, then reads that one', () => {
        state.currentPath.set('');
        const f = opened();
        expect(calls).toEqual([]);
        expect((f.componentInstance as unknown as { loadingFolder(): boolean }).loadingFolder()).toBe(true);
        state.currentPath.set('/docs/hr');
        f.detectChanges();
        expect(calls).toEqual([{ path: '/docs/hr', kind: undefined }]);
        expect(text(f)).toContain('Offer.docx');
    });

    it('the menu of a document is told whether its kind has an editor here, and what its row answers', () => {
        FileEditorRegistry.register('application/x-test-words', { component: class {} as never });
        const f = opened();
        const list = f.componentInstance as unknown as { onDocumentContextMenu(p: { item: NodeDto; event: MouseEvent }): void };
        const row = (mimeType: string): NodeDto => ({
            ...node('d1', '/docs/hr/Offer.docx', 'word'), mimeType, capabilities: { 'vfs.node.write': 'elevate', 'document.instance.delete': 'denied' },
        }) as NodeDto;
        list.onDocumentContextMenu({ item: row('application/x-test-words'), event: new MouseEvent('contextmenu') });
        list.onDocumentContextMenu({ item: row('application/x-test-nothing'), event: new MouseEvent('contextmenu') });
        expect(menus.map(m => m['_editable'])).toEqual([true, false]);
        expect(menus[0]['_capabilities']).toEqual({ 'vfs.node.write': 'elevate', 'document.instance.delete': 'denied' });
    });

    it('a template says so beside its name in the catalogue\'s words; a document does not', () => {
        const f = opened();
        const badges = (f.nativeElement as HTMLElement).querySelectorAll('[data-test="template-badge"]');
        expect(badges.length).toBe(1);
        expect(badges[0].textContent).toContain('{ }');
        expect(badges[0].textContent).toContain('Template');
    });

    it('each file draws the icon of its kind from the table of the theme config, not the plain file', () => {
        const f = opened();
        const root = f.nativeElement as HTMLElement;
        expect(root.querySelector('i.bi-file-earmark-word'), 'the Word document').not.toBeNull();
    });

    it('a document the server has confirmed deleted leaves the list before the folder is read again', () => {
        const f = opened();
        expect(text(f)).toContain('Offer.docx');
        const reads = calls.length;
        (state['deletedDocuments'] as ReturnType<typeof signal<ReadonlySet<string>>>).set(new Set(['d1']));
        f.detectChanges();
        expect(text(f)).not.toContain('Offer.docx');
        expect(text(f), 'the others stay').toContain('Letter');
        expect(calls.length, 'nothing was read for it').toBe(reads);
    });

    it('each document is drawn in the colour of its format: Word, spreadsheet and PDF apart, a plain file muted', () => {
        answers['/docs/hr'] = [
            node('d1', '/docs/hr/Offer.docx', 'word'),
            node('d2', '/docs/hr/Budget.XLSX', 'spreadsheet'),
            node('d3', '/docs/hr/Scan.pdf', 'pdf'),
            node('d4', '/docs/hr/notes.txt', 'text'),
        ];
        // The listing names a file and its kind; it sends no extension for it.
        answers['/docs/hr'] = answers['/docs/hr'].map((n) => ({ ...n, extension: null }));
        const f = opened();
        TestBed.inject(FormatInfoService).formatInfo.set({
            formats: [
                { format: 'word', label: 'Word document', icon: 'bi-file-earmark-word', color: 'rgb(43, 87, 154)', mimeTypes: [], extensions: ['.docx'] },
                { format: 'spreadsheet', label: 'Spreadsheet', icon: 'bi-file-earmark-spreadsheet', color: 'rgb(33, 115, 70)', mimeTypes: [], extensions: ['.xlsx'] },
            ],
            acceptMimeTypes: [],
            acceptExtensions: [],
            acceptString: '',
        });
        f.detectChanges();
        const colours = [...(f.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('[data-test="document-tile"] .cms-folder-content__tile-icon')].map((e) => e.style.color);
        expect(colours).toEqual(['rgb(43, 87, 154)', 'rgb(33, 115, 70)', 'rgb(216, 59, 1)', 'var(--cms-text-muted)']);
    });

    const tile = (f: { nativeElement: HTMLElement }) => f.nativeElement.querySelector<HTMLElement>('[data-test="document-tile"]')!;
    const selected = () => (state['selectedDocument'] as ReturnType<typeof signal<{ id: string } | null>>)();

    it('a right click on a document selects it and opens the menu of a document, not of the empty space', () => {
        const f = opened();
        tile(f).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
        expect(selected()?.id).toBe('d1');
        expect(menus).toEqual([expect.objectContaining({ _kind: 'instance', _status: 'uploaded', _surface: 'context' })]);
    });

    it('a click on a document selects it, and it is drawn selected', async () => {
        const f = opened();
        tile(f).click();
        await new Promise((r) => setTimeout(r, 300));
        f.detectChanges();
        expect(selected()?.id).toBe('d1');
        expect(tile(f).classList).toContain('cms-folder-content__tile--selected');
    });

    it('a workbook dropped on the list is handed on, like any other type', () => {
        const f = opened();
        const given: string[] = [];
        f.componentInstance.filesDroppedForUpload.subscribe((files: File[]) => given.push(...files.map((x) => x.name)));
        const data = new DataTransfer();
        data.items.add(new File(['x'], 'Plan.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
        (f.nativeElement as HTMLElement).querySelector('.cms-folder-content')!
            .dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data }));
        expect(given).toEqual(['Plan.xlsx']);
    });

    it('a change announced in the folder reads the list again, and a selected file that went is no longer selected', () => {
        const f = opened();
        tile(f).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
        answers['/docs/hr'] = [node('d2', '/docs/hr/New.xlsx', null)];
        (state['folderVersion'] as ReturnType<typeof signal<number>>).set(1);
        f.detectChanges();
        expect(text(f)).toContain('New.xlsx');
        expect(text(f)).not.toContain('Offer.docx');
        expect(selected()).toBeNull();
    });

    it('no badge on a server whose catalogue has none', () => {
        const f = opened({ fileKinds: { kinds: [{ id: 'word', label: 'Word document', icon: 'file-word' }] } });
        expect((f.nativeElement as HTMLElement).querySelectorAll('[data-test="template-badge"]').length).toBe(0);
    });

    it('the kind filters the same folder on the server; it never reads another', () => {
        state.kindFilter.set('documents');
        opened();
        TestBed.resetTestingModule();
        state.kindFilter.set('templates');
        opened();
        expect(calls).toEqual([{ path: '/docs/hr', kind: 'documents' }, { path: '/docs/hr', kind: 'templates' }]);
    });

    it('the search narrows the list by name, whatever the case, and says when nothing matches', () => {
        const f = opened();
        state.nameSearch.set('OFFER');
        f.detectChanges();
        expect(text(f)).toContain('Offer.docx');
        expect(text(f)).not.toContain('Letter');
        state.nameSearch.set('nothing like it');
        f.detectChanges();
        expect(text(f)).toContain('Nothing in this folder matches the search.');
        expect(text(f), 'no invitation to create under a search').not.toContain('Create a document here');
        expect((f.nativeElement as HTMLElement).querySelector('[data-test="state-action"]'), 'no New document under a search').toBeNull();
    });

    it('an empty list says what was asked for and offers to create a document; it names no Templates folder', () => {
        state.kindFilter.set('documents');
        answers['/docs/hr'] = [];
        const asked: number[] = [];
        state.newDocumentRequested$.subscribe(() => asked.push(1));
        const f = opened();
        expect(text(f)).toContain('No documents in this folder.');
        expect(text(f)).toContain('Create a document here, or upload one.');
        expect(text(f)).not.toMatch(/open Templates|Templates folder/i);
        const action = (f.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('[data-test="state-action"]')!;
        expect(action.textContent!.trim()).toBe('New document');
        action.click();
        expect(asked).toEqual([1]);
    });

    it('a double-clicked document goes to the page to open, as the File System opens a file', () => {
        const opened$: NodeDto[] = [];
        state.fileOpenRequested$.subscribe(n => opened$.push(n));
        const f = opened();
        (f.nativeElement as HTMLElement).querySelector<HTMLElement>('[data-test="document-tile"]')!
            .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        expect(opened$.map(n => n.id)).toEqual(['d1']);
    });
});

describe('placeOf -- no one stands in the leftover templates folder', () => {
    it('cuts a path at the templates folder, and leaves any other path as it is', () => {
        expect(placeOf('/docs/.templates')).toBe('/docs');
        expect(placeOf('/docs/.templates/Letter.docx')).toBe('/docs');
        expect(placeOf('/home/anna/docs/.templates')).toBe('/home/anna/docs');
        expect(placeOf('/docs/hr')).toBe('/docs/hr');
        expect(placeOf('/docs/.templatesque'), 'only the folder itself, as a whole segment').toBe('/docs/.templatesque');
    });
});
