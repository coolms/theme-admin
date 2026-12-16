import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Store } from '@ngxs/store';
import { of, Subject } from 'rxjs';
import { ContextMenuService, PageFooterService } from '@coolms/ui-angular';
import { AppConfigState } from '@coolms/core-angular';
import { FolderContentComponent } from './folder-content.component';
import { DocumentPageStateService } from './document-page-state.service';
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
                { provide: ContextMenuService, useValue: { openFromNodes: () => undefined } },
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
        };
    });

    const text = (f: { nativeElement: HTMLElement }) => f.nativeElement.textContent ?? '';

    it('reads the open folder alone: its documents and its templates side by side, no filter sent for All', () => {
        const f = opened();
        expect(calls).toEqual([{ path: '/docs/hr', kind: undefined }]);
        expect(text(f)).toContain('Offer.docx');
        expect(text(f)).toContain('Letter');
        expect(text(f), 'a template that lies in another folder is not here').not.toContain('Elsewhere');
    });

    it('a template says so beside its name in the catalogue\'s words; a document does not', () => {
        const f = opened();
        const badges = (f.nativeElement as HTMLElement).querySelectorAll('[data-test="template-badge"]');
        expect(badges.length).toBe(1);
        expect(badges[0].textContent).toContain('{ }');
        expect(badges[0].textContent).toContain('Template');
    });

    it('each file draws its kind's icon from the theme config's table, not the plain file', () => {
        const f = opened();
        const root = f.nativeElement as HTMLElement;
        expect(root.querySelector('i.bi-file-word'), 'the Word document').not.toBeNull();
        expect(root.querySelector('i.bi-file-template'), 'the template').not.toBeNull();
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
