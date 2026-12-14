import { vi } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { ElevationService, UserPreferencesService } from '@coolms/core-angular';
import { KeyboardScopeService, ToastService, UnsavedChangesService } from '@coolms/ui-angular';
import { bpmnLiteModelToJson, emptyBpmnLiteModel } from '@coolms/designer/bpmn-lite';
import { BpmnEditorPage } from './bpmn-editor.page';
import { DefinitionsApiService } from '../definitions/definitions-api.service';
import { DesignerService } from './designer.service';
import { DesignerI18nService } from './designer-i18n.service';
import { panToKeepInView } from './keep-in-view';

describe('panToKeepInView -- how far the canvas pans so a shape stays inside it', () => {
    it('moves nothing when the shape is in view', () => {
        expect(panToKeepInView(100, 200, 800)).toBe(0);
    });

    it('brings a shape past the right edge back inside, keeping the margin free', () => {
        expect(panToKeepInView(500, 600, 400)).toBe(400 - 24 - 600);
    });

    it('brings a shape past the left edge back inside', () => {
        expect(panToKeepInView(-50, 50, 800)).toBe(24 + 50);
    });

    it('lines a shape wider than the canvas up on its left edge, and moves nothing on a canvas with no width', () => {
        expect(panToKeepInView(100, 900, 400)).toBe(24 - 100);
        expect(panToKeepInView(500, 600, 0)).toBe(0);
    });
});

/** The properties panel opens on a selection and narrows the canvas; the shape selected stays in sight. */
describe('Workflow designer page -- the panel never hides the shape it describes', () => {
    beforeEach(() => {
        const model = {
            ...emptyBpmnLiteModel('claim'),
            elements: [{ id: 't', type: 'task' as const, position: { x: 0, y: 0 }, size: { width: 120, height: 80 }, label: 'Approve' }],
        };
        const designer = {
            getWorkflowDraft: vi.fn().mockReturnValue(of({
                body: bpmnLiteModelToJson(model), lastModifiedAt: null, latestVersionSource: null, moduleLock: false,
            })),
            saveWorkflowDraft: vi.fn().mockReturnValue(of({ lastModifiedAt: null })),
            deployWorkflow: vi.fn().mockReturnValue(of({ version: 2 })),
            listWorkflowHandlers: vi.fn().mockReturnValue(of({ member: [] })),
            listForms: vi.fn().mockReturnValue(of({ member: [] })),
            listDecisions: vi.fn().mockReturnValue(of({ member: [] })),
        };
        TestBed.configureTestingModule({
            providers: [
                provideRouter([]),
                { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({}), queryParamMap: convertToParamMap({}) } } },
                { provide: DesignerService, useValue: designer },
                { provide: ElevationService, useValue: { refresh: () => of({ elevated: true, mayElevate: true }), offerFor: () => of(true), elevated: () => true } },
                { provide: DefinitionsApiService, useValue: { catalogRow: () => of(null) } },
                { provide: DesignerI18nService, useValue: { ensureLoaded: () => Promise.resolve(), translate: (k: string) => k } },
                { provide: ToastService, useValue: { success: () => undefined, error: () => undefined, info: () => undefined } },
                { provide: UserPreferencesService, useValue: { getPanelState: () => null, setPanelState: () => undefined } },
                { provide: UnsavedChangesService, useValue: { watch: () => () => undefined } },
                { provide: KeyboardScopeService, useValue: { bind: () => () => undefined } },
            ],
        });
    });

    async function page(): Promise<ComponentFixture<BpmnEditorPage>> {
        const f = TestBed.createComponent(BpmnEditorPage);
        (f.nativeElement as HTMLElement).style.cssText = 'display:flex;flex-direction:column;width:800px;height:600px';
        f.componentRef.setInput('key', 'claim');
        f.detectChanges();
        for (let i = 0; i < 200 && f.componentInstance.isLoading(); i++) {
            await new Promise(r => setTimeout(r, 5));
        }
        await new Promise(r => setTimeout(r, 0));
        f.detectChanges();
        return f;
    }

    type Inside = {
        bpmnEditor: {
            selection: { select(t: { kind: 'element'; id: string }): void };
            findElement(id: string): { position: { x: number }; size: { width: number } } | null;
        };
        shellEditor: { viewport: { state: { panX: number; zoom: number }; setPan(x: number, y: number): void }; canvasGroup: SVGGElement };
    };

    it('selecting a shape at the canvas\'s right edge pans it back inside the narrowed canvas', async () => {
        const f = await page();
        const inside = f.componentInstance as unknown as Inside;
        const svg = inside.shellEditor.canvasGroup.ownerSVGElement as SVGSVGElement;
        const before = svg.getBoundingClientRect().width;
        expect(before).toBeGreaterThan(500);
        // The shape at the far right of the whole canvas, as a diagram drawn across it leaves it. Where the editor
        // placed it on loading is read, not assumed.
        const shape = inside.bpmnEditor.findElement('t')!;
        inside.shellEditor.viewport.setPan(before - 150 - shape.position.x, 40);

        inside.bpmnEditor.selection.select({ kind: 'element', id: 't' });
        // The canvas narrows as the panel opens; the page answers once the new width is laid out.
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

        const width = svg.getBoundingClientRect().width;
        expect(width).toBeLessThan(before);
        const { panX, zoom } = inside.shellEditor.viewport.state;
        const left = shape.position.x * zoom + panX;
        const right = (shape.position.x + shape.size.width) * zoom + panX;
        expect(left).toBeGreaterThanOrEqual(0);
        expect(right).toBeLessThanOrEqual(width);
    });
});
