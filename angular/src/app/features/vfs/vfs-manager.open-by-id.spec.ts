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
import { EditAddress } from '../edit/edit-address';
import { FilesAddressSync } from './files-address-sync';
import { VfsPageStateService } from './vfs-page-state.service';
import { VfsUploadService } from './vfs-upload.service';

/**
 * File System opens a file by its id (`?file=`, as Copy link writes it; `?node=` before): asked where it is now, with the
 * person's token, the page opens that folder with the file selected, or the file where the link says how. A file that is not there,
 * and one the person may not open, get the same answer, and the page opens where it would have.
 */
describe('VfsManagerComponent -- a file opened by its id', () => {
    let host: HTMLElement;
    let state: { revealInDirectory: ReturnType<typeof vi.fn>; navigateTo: ReturnType<typeof vi.fn> };
    let toastError: ReturnType<typeof vi.fn>;
    let go: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        host = document.createElement('div');
        document.body.appendChild(host);
    });
    afterEach(() => host.remove());

    function build(query: Record<string, string>, fragment: string | null = null): { component: VfsManagerComponent; http: HttpTestingController } {
        state = { revealInDirectory: vi.fn(), navigateTo: vi.fn() };
        toastError = vi.fn();
        go = vi.fn();
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                { provide: ElementRef, useValue: new ElementRef(host) },
                { provide: Store, useValue: { selectSnapshot: (sel: unknown) => (sel === AppConfigState.manifest ? { apiBase: '/api/v1' } : null) } },
                { provide: EditAddress, useValue: { go } },
                { provide: FilesAddressSync, useValue: { asked: () => null, follow: (): void => {} } },
                { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query), fragment } } },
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

    const ID = '0b1f3c9e-1111-4222-8333-444455556666';
    const FILE = { space: 'personal', pathInSpace: 'Docs/brief.pdf', folder: '/home/u1/Docs', entry: { name: 'brief.pdf', path: '/home/u1/Docs/brief.pdf', type: 'file' } };

    it('opens the folder the file is in now, with the file selected; the link before does the same', () => {
        for (const name of ['file', 'node']) {
            const { component, http } = build({ [name]: ID });
            component.ngOnInit();
            const read = http.expectOne(`/api/v1/vfs/files/${ID}/place`);
            expect(read.request.method).toBe('GET');
            read.flush(FILE);
            expect(state.revealInDirectory, name).toHaveBeenCalledWith('/home/u1/Docs', 'brief.pdf');
            expect(state.navigateTo).not.toHaveBeenCalled();
            expect(go).not.toHaveBeenCalled();
            http.verify();
        }
    });

    it('opens the file itself where the link says how, in place of the link in the history', () => {
        const { component, http } = build({ file: ID }, 'view');
        component.ngOnInit();
        http.expectOne(`/api/v1/vfs/files/${ID}/place`).flush(FILE);
        expect(go).toHaveBeenCalledWith('/home/u1/Docs/brief.pdf', '/files', 'view', {}, true);
        expect(state.revealInDirectory).not.toHaveBeenCalled();
    });

    it('opens a folder, also one whose own folder the person may not list', () => {
        const { component, http } = build({ file: ID }, 'view');
        component.ngOnInit();
        http.expectOne(`/api/v1/vfs/files/${ID}/place`).flush({ space: 'shared', pathInSpace: '', folder: null, entry: { name: 'shared', path: '/srv/shared', type: 'directory' } });
        expect(state.navigateTo).toHaveBeenCalledWith('/srv/shared');
        expect(go).not.toHaveBeenCalled();
    });

    it('gives one answer for a file that is not there and one the person may not open, and opens where it would have', () => {
        for (const status of [404, 403]) {
            const { component, http } = build({ file: 'n1' });
            component.ngOnInit();
            http.expectOne('/api/v1/vfs/files/n1/place').flush({ type: '/errors/files/not-here' }, { status, statusText: 'No' });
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
