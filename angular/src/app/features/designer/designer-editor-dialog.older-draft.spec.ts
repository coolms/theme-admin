import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Subject, of, throwError } from 'rxjs';
import { ConfirmDialogService, EditorDialogSize, ToastService, UnsavedChangesService } from '@coolms/ui-angular';
import { DefinitionsApiService } from '../definitions/definitions-api.service';
import type { DefinitionCatalogDto } from '../definitions/definitions.types';
import { DesignerEditorDialogComponent, type DesignerEditorDialogData } from './designer-editor-dialog.component';
import { DesignerService } from './designer.service';

/**
 * A definition whose draft is older than its deployed version opens on the deployed version, read only, and offers
 * the draft: Open draft, or a new draft from the deployed version, replacing the older one, asked first (2026-12-02, 2026-12-11). The template is not rendered:
 * what is asked is which version the dialog opens and what it sends.
 */
describe('DesignerEditorDialogComponent -- an older draft opens on the deployed version', () => {
    let designer: { discardDraft: jasmine.Spy; forkWorkflowToVfs: jasmine.Spy };
    let confirm: { open: jasmine.Spy };
    let toast: { error: jasmine.Spy; success: jasmine.Spy };

    async function dialog(row: DefinitionCatalogDto | null | Error, data: DesignerEditorDialogData = { surface: 'dmn-table', key: 'demo.discount_tier' }, yes = true):
        Promise<DesignerEditorDialogComponent> {
        designer = { discardDraft: jasmine.createSpy('discardDraft').and.returnValue(of(undefined)), forkWorkflowToVfs: jasmine.createSpy('forkWorkflowToVfs').and.returnValue(of({})) };
        confirm = { open: jasmine.createSpy('open').and.returnValue(of(yes)) };
        toast = { error: jasmine.createSpy('error'), success: jasmine.createSpy('success') };
        const catalogRow = jasmine.createSpy('catalogRow').and.returnValue(row instanceof Error ? throwError(() => row) : of(row));
        TestBed.configureTestingModule({
            providers: [
                { provide: DIALOG_DATA, useValue: data },
                { provide: DialogRef, useValue: { close: () => undefined, backdropClick: new Subject(), keydownEvents: new Subject(), disableClose: false } },
                { provide: UnsavedChangesService, useValue: { ask: () => Promise.resolve('cancel') } },
                { provide: EditorDialogSize, useValue: { maximized: () => false, set: () => undefined } },
                { provide: DefinitionsApiService, useValue: { catalogRow } },
                { provide: DesignerService, useValue: designer },
                { provide: ConfirmDialogService, useValue: confirm },
                { provide: ToastService, useValue: toast },
            ],
        });
        TestBed.overrideComponent(DesignerEditorDialogComponent, { set: { template: '', imports: [] } });
        const fixture = TestBed.createComponent(DesignerEditorDialogComponent);
        for (let i = 0; i < 20 && fixture.componentInstance.checking(); i++) await Promise.resolve();
        return fixture.componentInstance;
    }

    const older: DefinitionCatalogDto = { definitionKey: 'demo.discount_tier', draftState: 'older_draft', draftBaseVersion: 2, latestVersion: 3 };

    it('an older draft: opens version 3 as deployed, naming the version the draft came from', async () => {
        const d = await dialog(older);
        expect(d.checking()).toBeFalse();
        expect(d.deployed()).toEqual({ version: 3, base: 2 });
    });

    it('the control: changes not deployed open the draft', async () => {
        const d = await dialog({ ...older, draftState: 'changes_not_deployed', draftBaseVersion: 3 });
        expect(d.deployed()).toBeNull();
    });

    it('Open draft: the draft opens in place of the deployed version, nothing sent', async () => {
        const d = await dialog(older);
        d.openDraft();
        expect(d.deployed()).toBeNull();
        expect(designer.discardDraft).not.toHaveBeenCalled();
    });

    it('New draft from version 3: asked once as a danger action naming the draft it replaces, then the draft opens as version 3', async () => {
        const d = await dialog(older);
        await d.discardDraft();
        expect(confirm.open).toHaveBeenCalledWith(jasmine.objectContaining({ danger: true, confirmLabel: 'Replace draft', title: 'Start a new draft from version 3?', message: 'This replaces your older draft, made from version 2, and its changes are lost.' }));
        expect(designer.discardDraft).toHaveBeenCalledWith('decisions', 'demo.discount_tier');
        expect(d.deployed()).toBeNull();
    });

    it('New draft answered No: nothing is sent and the deployed version stays', async () => {
        const d = await dialog(older, undefined, false);
        await d.discardDraft();
        expect(designer.discardDraft).not.toHaveBeenCalled();
        expect(d.deployed()).toEqual({ version: 3, base: 2 });
    });

    it('a workflow discards through the workflow route; a refused new draft says so and stays on the deployed version', async () => {
        const d = await dialog({ ...older, definitionKey: 'claim' }, { surface: 'bpmn-lite', key: 'claim' });
        designer.discardDraft.and.returnValue(throwError(() => new Error('refused')));
        await d.discardDraft();
        expect(designer.discardDraft).toHaveBeenCalledWith('workflows', 'claim');
        expect(toast.error).toHaveBeenCalledWith(jasmine.stringContaining('The new draft was not started'));
        expect(d.deployed()).not.toBeNull();
    });

    it('a pinned version, or a row that cannot be read, opens as asked', async () => {
        expect((await dialog(older, { surface: 'bpmn-lite', key: 'claim', version: 1 })).deployed()).toBeNull();
        TestBed.resetTestingModule();
        expect((await dialog(new Error('unread'))).deployed()).toBeNull();
    });

    it('Edit or a new draft from the page: the editor is made again on the editable draft, no version pinned', async () => {
        const d = await dialog(older, { surface: 'bpmn-lite', key: 'claim', version: 3 });
        expect(d.pinned()).toBe(3);
        const before = d.generation();
        d.openEditable();
        expect(d.pinned()).toBeNull();
        expect(d.viewerVersion()).toBeNull();
        expect(d.deployed()).toBeNull();
        expect(d.generation()).toBe(before + 1);
    });

    describe('a workflow shipped by a module opens on its card, however it stands', () => {
        const shipped: DefinitionCatalogDto = {
            definitionKey: 'identity.verify_new_user_spine', displayName: 'Identity: verify new user',
            latestVersion: 3, latestVersionSource: 'contributor', hasDraft: true, draftState: 'older_draft', draftBaseVersion: 1,
        };

        it('with an older draft: the card, not the deployed version with its older-draft banner', async () => {
            const d = await dialog(shipped, { surface: 'bpmn-lite', key: 'identity.verify_new_user_spine' });
            expect(d.shipped()).toEqual({ name: 'Identity: verify new user', version: 3, hasDraft: true, base: 1 });
            expect(d.deployed()).toBeNull();
        });

        it('with no draft: the card offers the copy; made, the draft opens to edit', async () => {
            const d = await dialog({ definitionKey: 'content.review', latestVersion: 4, latestVersionSource: 'contributor', hasDraft: false, draftState: 'none' },
                { surface: 'bpmn-lite', key: 'content.review' });
            expect(d.shipped()?.hasDraft).toBeFalse();
            const before = d.generation();
            await d.copyShipped();
            expect(designer.forkWorkflowToVfs).toHaveBeenCalledOnceWith('content.review');
            expect(d.shipped()).toBeNull();
            expect(d.generation()).toBe(before + 1);
        });

        it('View from the card opens the deployed version read only', async () => {
            const d = await dialog(shipped, { surface: 'bpmn-lite', key: 'identity.verify_new_user_spine' });
            d.viewShipped(3);
            expect(d.shipped()).toBeNull();
            expect(d.viewerVersion()).toBe(3);
        });

        it('a copy refused: said, and the card stays', async () => {
            const d = await dialog({ ...shipped, hasDraft: false, draftState: 'none' }, { surface: 'bpmn-lite', key: 'identity.verify_new_user_spine' });
            designer.forkWorkflowToVfs.and.returnValue(throwError(() => new Error('refused')));
            await d.copyShipped();
            expect(toast.error).toHaveBeenCalledWith(jasmine.stringContaining('The editable copy was not made'));
            expect(d.shipped()).not.toBeNull();
        });

        it('the control: a local workflow (vfs) with an older draft keeps the older-draft view', async () => {
            const d = await dialog({ ...shipped, latestVersionSource: 'vfs' }, { surface: 'bpmn-lite', key: 'identity.verify_new_user_spine' });
            expect(d.shipped()).toBeNull();
            expect(d.deployed()).toEqual({ version: 3, base: 1 });
        });
    });
});
