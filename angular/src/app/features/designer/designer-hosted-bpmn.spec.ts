import { vi } from 'vitest';
import type { Mock } from 'vitest';
import { signal, type WritableSignal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { ElevationService, UserPreferencesService } from '@coolms/core-angular';
import { EDITOR_HOST, HostedSaveRefused, KeyboardScopeService, ToastService, UnsavedChangesService, type HostedEditor } from '@coolms/ui-angular';
import { bpmnLiteModelToJson, emptyBpmnLiteModel } from '@coolms/designer/bpmn-lite';
import { BpmnEditorPage } from './bpmn-editor.page';
import { DefinitionsApiService } from '../definitions/definitions-api.service';
import { DesignerService } from './designer.service';
import { DesignerI18nService } from './designer-i18n.service';

/**
 * Drawn in a host page, the workflow editor registers a save over the version the host names once its draft is
 * read, tells the host when the workflow changes, shows it as a viewer when the host's mode is reading, and says why it
 * cannot be edited when its draft could not be read.
 */
describe('the workflow editor, drawn in a host page', () => {
    let host: { readOnly: WritableSignal<boolean>; changed: Mock; refused: Mock; register: Mock };
    let designer: { getWorkflowDraft: Mock; saveWorkflowDraft: Mock; [k: string]: Mock };

    beforeEach(() => {
        host = { readOnly: signal(false), changed: vi.fn(), refused: vi.fn(), register: vi.fn() };
        designer = {
            getWorkflowDraft: vi.fn(() => of({ definitionKey: 'claim', body: bpmnLiteModelToJson(emptyBpmnLiteModel('claim')), lastModifiedAt: '', contentHash: 'w1' })),
            saveWorkflowDraft: vi.fn(() => of({ definitionKey: 'claim', body: '{}', lastModifiedAt: '', contentHash: 'w2' })),
            deployWorkflow: vi.fn(() => of({ version: 2 })),
            listWorkflowHandlers: vi.fn(() => of([])),
            listForms: vi.fn(() => of([])),
            listDecisions: vi.fn(() => of([])),
        };
        TestBed.configureTestingModule({
            providers: [
                provideRouter([]),
                { provide: EDITOR_HOST, useValue: host },
                { provide: DefinitionsApiService, useValue: { catalogRow: () => of(null) } },
                { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ key: 'claim' }), queryParamMap: convertToParamMap({}) } } },
                { provide: DesignerService, useValue: designer },
                { provide: ElevationService, useValue: { refresh: () => of({ elevated: true, mayElevate: true }), offerFor: () => of(true), elevated: () => true } },
                { provide: DesignerI18nService, useValue: { ensureLoaded: () => Promise.resolve(), translate: (k: string) => k } },
                { provide: ToastService, useValue: { success: () => undefined, error: () => undefined, info: () => undefined } },
                { provide: UserPreferencesService, useValue: { getPanelState: () => null, setPanelState: () => undefined } },
                { provide: UnsavedChangesService, useValue: { watch: () => () => undefined } },
                { provide: KeyboardScopeService, useValue: { bind: () => () => undefined } },
            ],
        });
    });

    async function open(): Promise<ComponentFixture<BpmnEditorPage>> {
        const f = TestBed.createComponent(BpmnEditorPage);
        f.detectChanges();
        for (let i = 0; i < 200 && (f.componentInstance.isLoading() || host.register.mock.calls.length + host.refused.mock.calls.length === 0); i++) {
            await new Promise(r => setTimeout(r, 5));
        }
        f.detectChanges();
        return f;
    }

    const registered = (): HostedEditor => {
        expect(host.register).toHaveBeenCalledTimes(1);
        return host.register.mock.calls[0]![0] as HostedEditor;
    };

    it('registers a save once the draft is read, and saves over the version the host names', async () => {
        await open();
        // The host names the version it holds, which wins over the one the editor read.
        const answer = await registered().save('h7');
        expect(answer).toBe('w2');
        expect(designer.saveWorkflowDraft).toHaveBeenCalledWith('claim', expect.any(String), 'h7');
        expect(host.refused).not.toHaveBeenCalled();
    });

    it('a save meanwhile (412) is refused with its status and no sentence; nothing else is tried', async () => {
        designer.saveWorkflowDraft.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 412, statusText: 'Precondition Failed' })));
        await open();
        await expect(registered().save('d1')).rejects.toEqual(new HostedSaveRefused(412, null));
        expect(designer.saveWorkflowDraft).toHaveBeenCalledTimes(1);
    });

    it('reading, it is the viewer: no palette and no property panel', async () => {
        host.readOnly.set(true);
        const f = await open();
        expect((f.componentInstance as unknown as { palette: unknown }).palette).toBeUndefined();
        expect(host.register).toHaveBeenCalledTimes(1);
    });

    it('editing, it has its palette', async () => {
        const f = await open();
        expect((f.componentInstance as unknown as { palette: unknown }).palette).toBeDefined();
    });

    it('a draft it could not read is refused with its reason, never registered', async () => {
        designer.getWorkflowDraft.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 500, statusText: 'Error' })));
        await open();
        expect(host.refused).toHaveBeenCalledWith('This workflow could not be read, so it cannot be edited here.');
        expect(host.register).not.toHaveBeenCalled();
    });

    it('tells the host when the workflow moves off its saved point, and not before', async () => {
        const f = await open();
        const commands = (f.componentInstance as unknown as { shellEditor: { commands: { execute(c: { apply(): void; revert(): void }): void; atSavedPoint: boolean } } }).shellEditor.commands;
        expect(commands.atSavedPoint).toBe(true);
        expect(host.changed).not.toHaveBeenCalled();
        commands.execute({ apply: () => undefined, revert: () => undefined });
        expect(host.changed).toHaveBeenCalled();
    });

    describe('changed while the save ran', () => {
        const step = () => ({ label: 'step', apply: () => undefined, revert: () => undefined });
        const commandsOf = (f: ComponentFixture<BpmnEditorPage>) =>
            (f.componentInstance as unknown as { shellEditor: { commands: { execute(c: unknown): void; undo(): boolean; atSavedPoint: boolean } } }).shellEditor.commands;

        it('it stays unsaved and the host is told; undoing it comes back to what was saved', async () => {
            const f = await open();
            const commands = commandsOf(f);
            commands.execute(step());
            const answer = new Subject<unknown>();
            designer.saveWorkflowDraft.mockReturnValueOnce(answer);

            const save = registered().save('h7');
            commands.execute(step());
            host.changed.mockClear();
            answer.next({ definitionKey: 'claim', body: '{}', lastModifiedAt: '', contentHash: 'w2' });
            answer.complete();
            await save;

            expect(commands.atSavedPoint).toBe(false);
            expect(f.componentInstance.dirty()).toBe(true);
            expect(host.changed).toHaveBeenCalled();
            commands.undo();
            expect(f.componentInstance.dirty()).toBe(false);
        });

        it('typed in a field and not left yet: the host hears of it before the save is answered', async () => {
            const f = await open();
            const commands = commandsOf(f);
            commands.execute(step());
            // As a field of the editor does: a command on its change event, which comes when the field is left.
            const field = document.createElement('input');
            field.addEventListener('change', () => commands.execute(step()));
            (f.nativeElement as HTMLElement).append(field);
            const answer = new Subject<unknown>();
            designer.saveWorkflowDraft.mockReturnValueOnce(answer);

            const told = registered().save('h7').then(() => host.changed.mock.calls.length);
            field.focus();
            field.value = 'typed meanwhile';
            host.changed.mockClear();
            answer.next({ definitionKey: 'claim', body: '{}', lastModifiedAt: '', contentHash: 'w2' });
            answer.complete();

            expect(await told).toBeGreaterThan(0);
            expect(commands.atSavedPoint).toBe(false);
        });

        it('nothing changed meanwhile: it is saved, and the host hears of no change', async () => {
            const f = await open();
            commandsOf(f).execute(step());
            host.changed.mockClear();
            await registered().save('h7');
            expect(f.componentInstance.dirty()).toBe(false);
            expect(host.changed).not.toHaveBeenCalled();
        });

        it('the same for the editor\'s own Save', async () => {
            const f = await open();
            const commands = commandsOf(f);
            commands.execute(step());
            const answer = new Subject<unknown>();
            designer.saveWorkflowDraft.mockReturnValueOnce(answer);
            const save = (f.componentInstance as unknown as { onSave(): Promise<void> }).onSave();
            commands.execute(step());
            answer.next({ definitionKey: 'claim', body: '{}', lastModifiedAt: '', contentHash: 'w2' });
            answer.complete();
            await save;
            expect(f.componentInstance.dirty()).toBe(true);
        });
    });
});
