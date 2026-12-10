import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Store } from '@ngxs/store';
import { of, Subject } from 'rxjs';
import { ContextMenuService, PageFooterService } from '@coolms/ui-angular';
import { FolderContentComponent } from './folder-content.component';
import { DocumentPageStateService } from './document-page-state.service';
import { VfsApiService } from '../../vfs/vfs-api.service';
import type { NodeDto } from '../../vfs/vfs.types';

/**
 * A space's documents and templates in one list (2026-12-03): the server filters it (the listing's `kind`), a template
 * says so beside its name in the catalogue's words, and the templates still stored under `.templates/` are read
 * through the templates service until they are moved.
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
        templates: ReturnType<typeof signal<unknown[]>>;
        fileOpenRequested$: Subject<NodeDto>;
        [k: string]: unknown;
    };

    function opened(manifest: unknown = KINDS) {
        TestBed.configureTestingModule({
            imports: [FolderContentComponent],
            providers: [
                { provide: Store, useValue: { selectSnapshot: () => manifest } },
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
            '/docs/hr': [node('d1', '/docs/hr/Offer.docx', 'word'), node('f1', '/docs/hr/old', null, 'directory')],
            '/docs/.templates': [node('t1', '/docs/.templates/Letter.docx', 'word')],
        };
        state = {
            currentPath: signal('/docs/hr'),
            spaceRoot: signal<string | null>('/docs'),
            kindFilter: signal<'all' | 'documents' | 'templates'>('all'),
            templates: signal<unknown[]>([{ id: 't1', name: 'Letter', slug: 'letter', format: 'docx' }]),
            viewMode: signal('large'),
            selectedId: signal(null),
            rightPanelMode: signal('properties'),
            toolbarNodes: signal([]),
            selectTemplate: () => undefined,
            dispatchAction: () => undefined,
            fileOpenRequested$: new Subject<NodeDto>(),
        };
    });

    const text = (f: { nativeElement: HTMLElement }) => f.nativeElement.textContent ?? '';

    it('lists the open folder\'s documents beside the space\'s templates, with no filter sent for All', () => {
        const f = opened();
        expect(calls).toEqual([{ path: '/docs/hr', kind: undefined }, { path: '/docs/.templates', kind: undefined }]);
        const el = f.nativeElement as HTMLElement;
        expect(el.querySelectorAll('[data-test="document-tile"]').length).withContext('the file, not the folder').toBe(1);
        expect(text(f)).toContain('Offer.docx');
        expect(text(f)).toContain('Letter');
    });

    it('a template says so beside its name in the catalogue\'s words; a document does not', () => {
        const f = opened();
        const badges = (f.nativeElement as HTMLElement).querySelectorAll('[data-test="template-badge"]');
        expect(badges.length).toBe(1);
        expect(badges[0].textContent).toContain('{ }');
        expect(badges[0].textContent).toContain('Template');
    });

    it('no badge on a server whose catalogue has none', () => {
        const f = opened({ fileKinds: { kinds: [{ id: 'word', label: 'Word document', icon: 'file-word' }] } });
        expect((f.nativeElement as HTMLElement).querySelectorAll('[data-test="template-badge"]').length).toBe(0);
    });

    it('Documents asks the server for the documents, and reads no templates', () => {
        state.kindFilter.set('documents');
        opened();
        expect(calls).toEqual([{ path: '/docs/hr', kind: 'documents' }]);
    });

    it('Templates asks the server for the templates, and reads the space\'s templates too', () => {
        state.kindFilter.set('templates');
        answers['/docs/hr'] = [node('x1', '/docs/hr/Invoice.ddoc', 'document-template')];
        const f = opened();
        expect(calls).toEqual([{ path: '/docs/hr', kind: 'templates' }, { path: '/docs/.templates', kind: undefined }]);
        expect((f.nativeElement as HTMLElement).querySelectorAll('[data-test="template-badge"]').length)
            .withContext('a file of a template kind and a template from the templates service').toBe(2);
    });

    it('an empty list says what was asked for', () => {
        state.kindFilter.set('documents');
        answers['/docs/hr'] = [];
        const f = opened();
        expect(text(f)).toContain('No documents in this folder.');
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
