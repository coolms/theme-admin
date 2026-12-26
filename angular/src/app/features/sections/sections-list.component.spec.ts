import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { Dialog } from '@angular/cdk/dialog';
import { Store } from '@ngxs/store';
import { Observable, of, throwError } from 'rxjs';
import { ErrorHandlerService } from '@coolms/core-angular';
import { ConfirmDialogService, PageTitleService, ToastService } from '@coolms/ui-angular';
import { SectionsApiService } from './sections-api.service';
import { SectionsListComponent } from './sections-list.component';
import type { SiteSectionDto } from './sections.types';

/** The list of sites is loaded whole, so it applies the header's filters and order itself. Built directly, not rendered. */
describe('SectionsListComponent -- the filters and the order of the header', () => {
    const FIRST = { offset: 0, sort: null, reset: true, columnFilters: [], activeFilters: [] };
    const site = (slug: string, label: string, isActive = true): SiteSectionDto =>
        ({ '@id': `/${slug}`, id: slug, slug, label, isActive });
    const SITES = [site('shop-2', 'Garden shop'), site('default', 'Main site'), site('shop-10', 'Desk shop', false)];

    let answers: Observable<SiteSectionDto[]>[];

    function build(): SectionsListComponent {
        TestBed.configureTestingModule({
            providers: [
                { provide: SectionsApiService, useValue: { getSections: () => answers.length > 1 ? answers.shift() : answers[0] } },
                { provide: Store, useValue: { selectSnapshot: () => null } },
                { provide: Dialog, useValue: {} },
                { provide: Router, useValue: {} },
                { provide: ConfirmDialogService, useValue: {} },
                { provide: ToastService, useValue: {} },
                { provide: ErrorHandlerService, useValue: {} },
                { provide: PageTitleService, useValue: { set: () => undefined } },
            ],
        });
        return TestBed.runInInjectionContext(() => new SectionsListComponent());
    }

    const slugs = (page: SectionsListComponent) => page.gridData().items.map(row => row['slug']);

    beforeEach(() => { answers = [of(SITES)]; });

    it('shows every site, in the order of the server, when nothing is asked', () => {
        const page = build();
        page.onLoadMore(FIRST);

        expect(slugs(page)).toEqual(['shop-2', 'default', 'shop-10']);
        expect(page.footerLabel()).toBe('3 sections');
    });

    it('shows the sites whose text holds what was typed, and counts those', () => {
        const page = build();
        page.onLoadMore({ ...FIRST, activeFilters: [{ column: 'slug', op: 'cn', value: 'SHOP' }] });
        expect(slugs(page)).toEqual(['shop-2', 'shop-10']);
        expect(page.gridData().totalItems).toBe(2);
        expect(page.footerLabel()).toBe('2 sections');

        page.onLoadMore({ ...FIRST, activeFilters: [
            { column: 'slug', op: 'cn', value: 'shop' }, { column: 'label', op: 'cn', value: 'garden' },
        ] });
        expect(slugs(page)).toEqual(['shop-2']);
        expect(page.footerLabel()).toBe('1 section');
    });

    it('takes the Yes and the No of a switch as they are', () => {
        const page = build();
        page.onLoadMore({ ...FIRST, activeFilters: [{ column: 'isActive', op: 'eq', value: 'false' }] });
        expect(slugs(page)).toEqual(['shop-10']);

        page.onLoadMore({ ...FIRST, activeFilters: [{ column: 'isActive', op: 'eq', value: 'true' }] });
        expect(slugs(page)).toEqual(['shop-2', 'default']);
    });

    it('puts the sites in the order of the header, both ways, numbers as numbers', () => {
        const page = build();
        page.onLoadMore({ ...FIRST, sort: 'slug' });
        expect(slugs(page)).toEqual(['default', 'shop-2', 'shop-10']);

        page.onLoadMore({ ...FIRST, sort: '-label' });
        expect(slugs(page)).toEqual(['default', 'shop-2', 'shop-10']);

        page.onLoadMore({ ...FIRST, sort: '-slug' });
        expect(slugs(page)).toEqual(['shop-10', 'shop-2', 'default']);
    });

    it('keeps the filter when a failed list is read again', () => {
        answers = [throwError(() => new Error('no answer')), of(SITES)];
        const page = build();
        page.onLoadMore({ ...FIRST, activeFilters: [{ column: 'slug', op: 'cn', value: 'def' }] });
        expect(page.loadFailure()).not.toBeNull();

        page.retryLoad();

        expect(page.loadFailure()).toBeNull();
        expect(slugs(page)).toEqual(['default']);
    });
});
