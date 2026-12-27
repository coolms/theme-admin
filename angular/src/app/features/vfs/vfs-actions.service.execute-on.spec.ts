import { vi } from 'vitest';
import type { Mock } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { Dialog } from '@angular/cdk/dialog';
import { Store } from '@ngxs/store';
import { of } from 'rxjs';
import { ElevationService, ErrorHandlerService, NaviGraphNode } from '@coolms/core-angular';
import type { DeleteNodeDialogData } from '@coolms/ui-angular';
import { FileEditorRegistry, NativeDialogService, VfsNodeDto } from '@coolms/ui-angular';
import { VfsActionsService } from './vfs-actions.service';
import { VfsClipboardService } from './vfs-clipboard.service';
import { VfsPageStateService } from './vfs-page-state.service';

/**
 * What the right-click menu runs on a multi-selection: Delete, Cut and Copy act on every selected node, as the
 * toolbar's do -- the menu used to act on the clicked node alone while the selection showed many.
 */
describe('VfsActionsService.executeOn', () => {
    const action = (name: string) => ({ path: '/' + name, meta: { action: name } }) as unknown as NaviGraphNode;
    const node = (path: string, isSystem = false) => ({ path, name: path.slice(1), isSystem }) as unknown as VfsNodeDto;

    function service(): { svc: VfsActionsService; cut: Mock; copy: Mock } {
        const cut = vi.fn();
        const copy = vi.fn();
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                VfsActionsService,
                { provide: HttpClient, useValue: {} },
                { provide: Store, useValue: {} },
                { provide: VfsPageStateService, useValue: {} },
                { provide: ErrorHandlerService, useValue: {} },
                { provide: NativeDialogService, useValue: {} },
                { provide: Dialog, useValue: {} },
                { provide: FileEditorRegistry, useValue: {} },
                { provide: VfsClipboardService, useValue: { cut, copy } },
                { provide: ElevationService, useValue: {} },
            ],
        });

        return { svc: TestBed.inject(VfsActionsService), cut, copy };
    }

    it('deletes every selected node but a system one, each asked for as the toolbar does', () => {
        const { svc } = service();
        const confirmDelete = vi.spyOn(svc, 'confirmDelete').mockResolvedValue(undefined);
        const [a, sys, b] = [node('/a'), node('/sys', true), node('/b')];

        svc.executeOn(action('VfsDelete'), [a, sys, b]);

        expect(confirmDelete.mock.calls).toEqual([[a], [b]]);
    });

    it('says before a file or a folder is deleted that this is final', async () => {
        const { svc } = service();
        const asked: DeleteNodeDialogData[] = [];
        const open = (_dialog: unknown, config: { data: DeleteNodeDialogData }) => {
            asked.push(config.data);
            return { closed: of(null) };
        };
        Object.assign(TestBed.inject(Dialog), { open });

        await svc.confirmDelete({ ...node('/plan.docx'), type: 'file' });
        await svc.confirmDelete({ ...node('/plans'), type: 'directory' });

        expect(asked.map(data => [data.name, data.message, data.showRecursive])).toEqual([
            ['plan.docx', "You won't be able to restore it yourself.", false],
            ['plans', "You won't be able to restore it yourself.", true],
        ]);
    });

    it('cuts and copies the whole selection', () => {
        const { svc, cut, copy } = service();
        const selection = [node('/a'), node('/b'), node('/c')];

        svc.executeOn(action('VfsCut'), selection);
        svc.executeOn(action('VfsCopy'), selection);

        expect(cut).toHaveBeenCalledExactlyOnceWith(selection);
        expect(copy).toHaveBeenCalledExactlyOnceWith(selection);
    });

    it('hands one node, or none, to execute as before', () => {
        const { svc } = service();
        const execute = vi.spyOn(svc, 'execute').mockImplementation(() => undefined);
        const a = node('/a');

        svc.executeOn(action('VfsChmod'), [a]);
        svc.executeOn(action('VfsNewFolder'), []);

        expect(execute.mock.calls).toEqual([[action('VfsChmod'), a], [action('VfsNewFolder'), null]]);
    });
});
