import { HttpErrorResponse } from '@angular/common/http';
import { signal, type DestroyRef } from '@angular/core';
import { of, throwError } from 'rxjs';

import { DocumentFontsPageComponent } from '../documents/fonts/document-fonts.page';
import { DomainExplorerStateService } from '../schema/domain-explorer-state.service';
import { CategoriesPageComponent } from '../taxonomy/categories-page.component';
import { ContentFieldPanelsComponent } from './content-field-panels.component';
import { PageEditorComponent } from './page-editor.component';
import { PagesListComponent } from './pages-list.component';

const WHY = 'This is part of the system and cannot be changed.';

const refused = () => throwError(() => new HttpErrorResponse({
    status: 403,
    error: { type: '/errors/files/system-item', title: 'Forbidden', status: 403, detail: WHY },
}));

/** What was not done stands in the title, and the server's reason under it. */
describe('Pages, categories, fonts and fields: a refused change says why', () => {
    let said: { message: string; title?: string }[];

    /** A page without its template: its own methods over the parts they read. */
    const built = <T extends object, M>(type: { prototype: T }, fields: object): M => Object.assign(
        Object.create(type.prototype) as T,
        {
            destroyRef: { onDestroy: () => () => undefined, destroyed: false } as unknown as DestroyRef,
            toast: {
                error: (message: string, title?: string) => said.push({ message, title }),
                success: () => said.push({ message: 'done' }),
            },
        },
        fields,
    ) as unknown as M;

    beforeEach(() => { said = []; });

    it('a page that was not deleted', () => {
        const list = built<PagesListComponent, { confirmDelete(page: object): void }>(PagesListComponent, {
            guardPackageOrToast: () => true,
            confirmSvc: { confirmDelete: () => of(true), open: () => of(true) },
            pageSvc: { deletePage: refused },
        });

        list.confirmDelete({ id: 'p', slug: 'about' });

        expect(said).toEqual([{ message: WHY, title: 'The page was not deleted' }]);
    });

    it('the fields of a page', () => {
        const panel = built<ContentFieldPanelsComponent, { save(): void }>(ContentFieldPanelsComponent, { save$: refused });

        panel.save();

        expect(said).toEqual([{ message: WHY, title: 'The fields were not saved' }]);
    });

    it('a language that was not added', () => {
        const editor = built<PageEditorComponent, { confirmAddVariant(locale: string): void }>(PageEditorComponent, {
            addingVariant: signal(true),
            page: () => ({ id: 'p' }),
            pageSvc: { createVariant: refused },
        });

        editor.confirmAddVariant('de');

        expect(said).toEqual([{ message: WHY, title: 'The language was not added' }]);
    });

    it('a category', () => {
        const page = built<CategoriesPageComponent, { confirmDelete(node: object): void }>(CategoriesPageComponent, {
            confirmSvc: { open: () => of(true) },
            api: { deleteNode: refused },
        });

        page.confirmDelete({ id: 'c', label: 'News', lft: 1, rgt: 2 });

        expect(said).toEqual([{ message: WHY, title: 'The category was not deleted' }]);
    });

    it('a font', () => {
        const page = built<DocumentFontsPageComponent, { remove(family: string): void }>(DocumentFontsPageComponent, {
            api: { remove: refused },
        });

        page.remove('Some Sans');

        expect(said).toEqual([{ message: WHY, title: 'Some Sans was not removed' }]);
    });

    it('a field, by its definition', () => {
        const state = built<DomainExplorerStateService, { deleteFieldDefinition(id: string): void }>(
            DomainExplorerStateService,
            { schemaSvc: { deleteField: refused } },
        );

        state.deleteFieldDefinition('f');

        expect(said).toEqual([{ message: WHY, title: 'The field was not reset' }]);
    });
});
