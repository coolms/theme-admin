import { TestBed } from '@angular/core/testing';
import { Store } from '@ngxs/store';
import { of } from 'rxjs';
import { ConfirmDialogService, PageTitleService, ToastService } from '@coolms/ui-angular';
import { DocumentFontService } from './document-font.service';
import { DocumentFontsPageComponent } from './document-fonts.page';

/**
 * Removing an installed font family is never silent (decided 2026-12-03): the standard danger confirmation comes
 * first, from the bar's Remove and the row's alike. The page's template is stubbed (the grid wants a config endpoint
 * and a tree); what is asserted is the order: no remove request until the person confirms.
 */
describe('removing a document font family', () => {
    let answer: boolean;
    let asked: { title: string; danger?: boolean }[];
    let removed: string[];

    beforeEach(() => {
        answer = false;
        asked = [];
        removed = [];
        TestBed.configureTestingModule({
            providers: [
                { provide: DocumentFontService, useValue: { remove: (f: string) => { removed.push(f); return of({ family: f, removed: 2 }); } } },
                { provide: ConfirmDialogService, useValue: { open: (o: { title: string; danger?: boolean }) => { asked.push(o); return of(answer); } } },
                { provide: ToastService, useValue: { success: (): void => {}, error: (): void => {} } },
                { provide: PageTitleService, useValue: { set: (): void => {} } },
                { provide: Store, useValue: { selectSnapshot: () => null } },
            ],
        });
        TestBed.overrideComponent(DocumentFontsPageComponent, { set: { template: '<input #picker type="file">', imports: [] } });
    });

    function page(): DocumentFontsPageComponent {
        const component = TestBed.createComponent(DocumentFontsPageComponent).componentInstance;
        component.load = (): void => {};
        return component;
    }

    it('asks first, as a danger confirmation, and removes nothing when the person cancels', () => {
        page().onRowAction({ action: 'remove', row: { id: 'Brandish Display' } });

        expect(asked.length).toBe(1);
        expect(asked[0].title).toBe('Remove "Brandish Display"?');
        expect(asked[0].danger).toBeTrue();
        expect(removed).toEqual([]);
    });

    it('removes the family once the person confirms', () => {
        answer = true;
        page().onRowAction({ action: 'remove', row: { id: 'Brandish Display' } });

        expect(removed).toEqual(['Brandish Display']);
    });
});
