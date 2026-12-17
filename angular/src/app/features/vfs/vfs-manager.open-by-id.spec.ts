import { vi } from 'vitest';
import { ElementRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { Store } from '@ngxs/store';
import { AppConfigState, NaviGraphService, UserPreferencesService } from '@coolms/core-angular';
import { FileEditorRegistry, PageFooterService, ToastService } from '@coolms/ui-angular';
import { ConsoleSettingsService } from '../settings/console-settings.service';
import { VfsManagerComponent } from './vfs-manager.component';
import { VfsActionsService } from './vfs-actions.service';
import { VfsClipboardService } from './vfs-clipboard.service';
import { FilesAddressSync } from './files-address-sync';
import { VfsPageStateService } from './vfs-page-state.service';
import { VfsUploadService } from './vfs-upload.service';

/**
 * File System opens a file by its id (`?node=`, where a shared file link leads): the file's card, read with the
 * person's token, says where it is, and the page opens that folder with the file selected. A file that is not there,
 * and one the person may not open, get the same answer, and the page opens where it would have.
 */
describe('VfsManagerComponent -- a file opened by its id', () => {
    let host: HTMLElement;
    let state: { revealInDirectory: ReturnType<typeof vi.fn>; navigateTo: ReturnType<typeof vi.fn> };
    let toastError: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        host = document.createElement('div');
        document.body.appendChild(host);
    });
    afterEach(() => host.remove());

    function build(query: Record<string, string>): { component: VfsManagerComponent; http: HttpTestingController } {
        state = { revealInDirectory: vi.fn(), navigateTo: vi.fn() };
        toastError = vi.fn();
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                { provide: ElementRef, useValue: new ElementRef(host) },
                { provide: Store, useValue: { selectSnapshot: (sel: unknown) => (sel === AppConfigState.manifest ? { apiBase: '/api/v1' } : null) } },
                { provide: FilesAddressSync, useValue: { asked: () => null, follow: (): void => {} } },
                { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) } } },
                { provide: NaviGraphService, useValue: { loadTree: vi.fn() } },
                { provide: UserPreferencesService, useValue: { setPageState: (): void => {}, getPageState: () => ({ lastPath: '/home/u1' }) } },
                { provide: ConsoleSettingsService, useValue: { vfsView: () => null } },
                { provide: ToastService, useValue: { error: toastError } },
                { provide: VfsActionsService, useValue: { whenAllowed: vi.fn(), runEntry: () => false } },
                { provide: VfsClipboardService, useValue: { hasAny: () => false } },
                { provide: VfsUploadService, useValue: {} },
                { provide: PageFooterService, useValue: { set: (): void => {} } },
                { provide: FileEditorRegistry, useValue: { resolve: () => null } },
                {
                    provide: VfsPageStateService,
                    useValue: {
                        ...state,
                        setViewMode: vi.fn(),
                        vfsToolbarNodes: signal([]),
                        viewMode: signal('grid'), selectedNodes: signal([]), showHidden: signal(false), currentPath: signal('/'),
                        panelOpen: signal(false), activeItem: signal(null), nodes: signal([]), loading: signal(false),
                        totals: signal(null), currentFolderWritable: signal(null), currentCreatable: signal<readonly string[]>([]),
                        currentFolderNode: signal(null),
                    },
                },
            ],
        });
        const component = TestBed.runInInjectionContext(() => new VfsManagerComponent());
        return { component, http: TestBed.inject(HttpTestingController) };
    }

    it('reads the file\'s card and opens its folder with the file selected', () => {
        const { component, http } = build({ node: '0b1f3c9e-1111-4222-8333-444455556666' });
        component.ngOnInit();
        const read = http.expectOne('/api/v1/vfs/nodes/0b1f3c9e-1111-4222-8333-444455556666/card');
        expect(read.request.method).toBe('GET');
        read.flush({ id: '0b1f3c9e-1111-4222-8333-444455556666', name: 'brief.pdf', fileKind: 'pdf', mimeType: 'application/pdf',
            sizeBytes: 1000, path: '/home/u1/Docs/brief.pdf', folderPath: '/home/u1/Docs', fileLink: '/files/0b1f3c9e-1111-4222-8333-444455556666' });
        expect(state.revealInDirectory).toHaveBeenCalledWith('/home/u1/Docs', 'brief.pdf');
        expect(state.navigateTo).not.toHaveBeenCalled();
        http.verify();
    });

    it('reads the folder and the name from a card that says only the path, a file at the top in the root', () => {
        const { component, http } = build({ node: 'n1' });
        component.ngOnInit();
        http.expectOne('/api/v1/vfs/nodes/n1/card').flush({ path: '/notes.txt' });
        expect(state.revealInDirectory).toHaveBeenCalledWith('/', 'notes.txt');
    });

    it('gives one answer for a file that is not there and one the person may not open, and opens where it would have', () => {
        for (const status of [404, 403]) {
            const { component, http } = build({ node: 'n1' });
            component.ngOnInit();
            http.expectOne('/api/v1/vfs/nodes/n1/card').flush({ type: '/errors/vfs/not-found' }, { status, statusText: 'No' });
            expect(toastError, String(status)).toHaveBeenCalledWith('This file is not there, or you may not open it.');
            expect(state.navigateTo, String(status)).toHaveBeenCalledWith('/home/u1');
            expect(state.revealInDirectory).not.toHaveBeenCalled();
        }
    });

    it('opens by path as before when no id is given', () => {
        const { component, http } = build({ path: '/home/u1/Docs', select: 'brief.pdf' });
        component.ngOnInit();
        http.expectNone(() => true);
        expect(state.revealInDirectory).toHaveBeenCalledWith('/home/u1/Docs', 'brief.pdf');
    });
});
