import { NO_ERRORS_SCHEMA, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Store } from '@ngxs/store';
import { of, Subject } from 'rxjs';
import { ConfirmDialogService, FieldWidgetRegistry, ToastService, UnsavedChangesService } from '@coolms/ui-angular';
import { ContentFieldPanelsService } from './content-field-panels.service';
import { DtmplContentAdapter } from './dtmpl-content-adapter';
import { EditorCollabService } from './editor-collab.service';
import { EditorPanelsService } from './editor-panels.service';
import { FileHistoryService } from './file-history.service';
import { MarkdownService } from './markdown.service';
import { PageEditorComponent } from './page-editor.component';
import { PageMetadataDialogComponent } from './page-metadata-dialog.component';
import { PageSizeService } from './page-size.service';
import { PageService } from './page.service';
import { PageDto } from './page.types';

/** The page editor and the page metadata window never drop what was typed without asking, however they are left. */
describe('The windows of a page ask before dropping what was typed', () => {
    let closed: unknown[];
    let questions: number;
    let agrees: boolean;
    let keys: Subject<KeyboardEvent>;
    let beside: Subject<MouseEvent>;

    const shared = (data: unknown): unknown[] => {
        closed = [];
        questions = 0;
        agrees = false;
        keys = new Subject();
        beside = new Subject();
        const ask = () => {
            questions++;
            return of(agrees);
        };
        return [
            { provide: DialogRef, useValue: { close: (v: unknown) => closed.push(v), backdropClick: beside, keydownEvents: keys } },
            { provide: DIALOG_DATA, useValue: data },
            { provide: ConfirmDialogService, useValue: { open: ask, confirmDiscard: ask } },
        ];
    };
    const escape = (): void => keys.next(new KeyboardEvent('keydown', { key: 'Escape' }));

    describe('the page editor', () => {
        /** The panels a page may hold, each saying whether it has something unsaved. */
        const panel = { blockEditor: signal(false), fieldsPanel: signal(false), pagePropertiesPanel: signal(false) };

        function anEditor(): PageEditorComponent {
            const path = '/content/default/multilingual.html';
            Object.values(panel).forEach(one => one.set(false));
            TestBed.configureTestingModule({
                imports: [PageEditorComponent],
                providers: [
                    ...shared({ node: { path } }) as never[],
                    {
                        provide: PageService,
                        useValue: {
                            getPageByVfsPath: () => of({ id: 'p1', slug: 'multilingual', vfsPath: path }),
                            listPageTypes: () => of([]), listVariants: () => of([]), getContent: () => of({ content: '' }),
                        },
                    },
                    { provide: ToastService, useValue: {} },
                    { provide: Store, useValue: { selectSnapshot: () => null } },
                    { provide: MarkdownService, useValue: {} },
                    { provide: FileHistoryService, useValue: { log: () => of({ canWrite: false, revisions: [] }) } },
                    { provide: EditorPanelsService, useValue: { getPanels: () => of([]) } },
                    { provide: PageSizeService, useValue: { fetch: () => of({ options: [], pageSize: '', pageWidth: null }) } },
                    { provide: ContentFieldPanelsService, useValue: { fetch: () => of({ panels: [] }) } },
                    { provide: FieldWidgetRegistry, useValue: { componentFor: () => null } },
                    { provide: DtmplContentAdapter, useValue: {} },
                ],
            });
            const collab = { peers: signal([]), peerSaved: signal(null), stop: () => undefined, watch: () => undefined };
            TestBed.overrideComponent(PageEditorComponent, {
                set: { imports: [], schemas: [NO_ERRORS_SCHEMA], providers: [{ provide: EditorCollabService, useValue: collab }] },
            });
            const fixture = TestBed.createComponent(PageEditorComponent);
            // The panels are not drawn here: each is stood in for before anything asks for it.
            for (const [name, dirty] of Object.entries(panel)) {
                Object.defineProperty(fixture.componentInstance, name, { value: () => ({ dirty }) });
            }
            fixture.detectChanges();
            return fixture.componentInstance;
        }

        it.each<[string, (editor: PageEditorComponent) => void]>([
            ['the sections of a landing page', () => panel.blockEditor.set(true)],
            ['a field of the post', () => panel.fieldsPanel.set(true)],
            ['the page properties', () => panel.pagePropertiesPanel.set(true)],
            ['the page size', editor => editor.pageSizeDirty.set(true)],
            ['the schedule', editor => editor.scheduleDirty.set(true)],
        ])('asks when %s changed: on Close, on Escape and beside it', (_what, change) => {
            const editor = anEditor();
            change(editor);
            expect(TestBed.inject(UnsavedChangesService).anyDirty()).toBe(true);

            editor.tryClose();
            escape();
            beside.next(new MouseEvent('click'));

            expect(questions).toBe(3);
            expect(closed).toEqual([]);

            agrees = true;
            escape();
            expect(closed).toEqual([true]);
        });

        it('closes at once with nothing changed', () => {
            anEditor();
            expect(TestBed.inject(UnsavedChangesService).anyDirty()).toBe(false);

            escape();

            expect(questions).toBe(0);
            expect(closed).toEqual([true]);
        });
    });

    describe('the page metadata window', () => {
        const dirty = signal(false);
        const page = {
            title: 'Home', vfsPath: '/content/default/home.html',
            variants: [{ locale: 'en', status: 'published' }, { locale: 'de', status: 'draft' }],
        } as unknown as PageDto;
        /** What the test reaches of the window. */
        type Reached = { selectLocale(locale: string): void; activeLocale(): string; close(): void };

        function aWindow(): Reached {
            dirty.set(false);
            TestBed.configureTestingModule({ imports: [PageMetadataDialogComponent], providers: shared({ page }) as never[] });
            TestBed.overrideComponent(PageMetadataDialogComponent, { set: { imports: [], template: '' } });
            const made = TestBed.createComponent(PageMetadataDialogComponent).componentInstance;
            Object.defineProperty(made, 'panels', { value: () => ({ dirty }) });
            return made as unknown as Reached;
        }

        it('asks on Close, on Escape and before another language takes the fields away', () => {
            const window = aWindow();
            dirty.set(true);

            window.close();
            escape();
            window.selectLocale('de');

            expect(questions).toBe(3);
            expect(closed).toEqual([]);
            expect(window.activeLocale()).toBe('en');

            agrees = true;
            window.selectLocale('de');
            expect(window.activeLocale()).toBe('de');
        });

        it('asks nothing with nothing changed, nor for the language already shown', () => {
            const window = aWindow();
            window.selectLocale('de');
            expect(window.activeLocale()).toBe('de');

            dirty.set(true);
            window.selectLocale('de');
            dirty.set(false);
            escape();

            expect(questions).toBe(0);
            expect(closed).toEqual([false]);
        });
    });
});
