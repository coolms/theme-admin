import { NO_ERRORS_SCHEMA, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Subject, of } from 'rxjs';
import { ConfirmDialogService, EDITOR_HOST, EditorDialogSize, ToastService, UnsavedChangesService } from '@coolms/ui-angular';
import { DefinitionsApiService } from '../definitions/definitions-api.service';
import { DesignerEditorDialogComponent } from './designer-editor-dialog.component';
import { DesignerService } from './designer.service';

/**
 * Drawn in a host page, the designer needs no dialog around it and draws no close or full screen of its own: the
 * host's bar closes it. As its own dialog it keeps both.
 */
describe('the designer, drawn in a host page', () => {
    function configure(hosted: boolean): void {
        TestBed.configureTestingModule({
            imports: [DesignerEditorDialogComponent],
            providers: [
                { provide: DIALOG_DATA, useValue: { surface: 'dmn-table', key: 'demo.discount_tier' } },
                ...(hosted
                    ? [{ provide: EDITOR_HOST, useValue: { readOnly: signal(false), changed: () => undefined, refused: () => undefined, register: () => undefined } }]
                    : [{ provide: DialogRef, useValue: { close: () => undefined, backdropClick: new Subject(), keydownEvents: new Subject(), disableClose: false } }]),
                { provide: UnsavedChangesService, useValue: { ask: () => Promise.resolve('cancel') } },
                { provide: EditorDialogSize, useValue: { maximized: () => false, set: () => undefined } },
                { provide: DefinitionsApiService, useValue: { catalogRow: () => of(null) } },
                { provide: DesignerService, useValue: {} },
                { provide: ConfirmDialogService, useValue: { confirm: () => of(false) } },
                { provide: ToastService, useValue: { success: () => undefined, error: () => undefined } },
            ],
        });
        // The editor pages inside are not under test here; the dialog's own chrome is.
        TestBed.overrideComponent(DesignerEditorDialogComponent, { set: { imports: [], schemas: [NO_ERRORS_SCHEMA] } });
    }

    function open(): ComponentFixture<DesignerEditorDialogComponent> {
        const f = TestBed.createComponent(DesignerEditorDialogComponent);
        f.detectChanges();
        return f;
    }

    const titles = (f: ComponentFixture<DesignerEditorDialogComponent>): string[] =>
        Array.from((f.nativeElement as HTMLElement).querySelectorAll('button')).map(b => b.getAttribute('title') ?? '');

    it('hosted, it opens with no dialog around it and draws no close or full screen', () => {
        configure(true);
        const f = open();
        expect(titles(f)).not.toContain('Close');
        expect(titles(f)).not.toContain('Toggle fullscreen');
        expect((f.nativeElement as HTMLElement).querySelector('.designer-editor-dialog--hosted')).not.toBeNull();
    });

    it('as its own dialog, it keeps its close and full screen', () => {
        configure(false);
        const f = open();
        expect(titles(f)).toContain('Close');
        expect(titles(f)).toContain('Toggle fullscreen');
    });
});
