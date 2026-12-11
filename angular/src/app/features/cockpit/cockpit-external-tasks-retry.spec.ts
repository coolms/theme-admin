import { vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { Store } from '@ngxs/store';
import { of } from 'rxjs';
import { ErrorHandlerService } from '@coolms/core-angular';
import { ConfirmDialogService, PageTitleService, ToastService } from '@coolms/ui-angular';
import { CockpitExternalTasksPageComponent } from './cockpit-external-tasks.page';
import { CockpitService } from './cockpit.service';

/**
 * Retry from the action bar and the row menu (decided 2026-12-04: no inline row actions): the page publishes the
 * selected row's state so the tree's Retry shows on a failed task only, and a Retry chosen there re-opens that task,
 * confirmed, as the row's own action did. The page is built directly.
 */
describe('External tasks: Retry from the action bar', () => {
    let retried: string[];

    function page(): CockpitExternalTasksPageComponent {
        retried = [];
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                { provide: CockpitService, useValue: { retryExternalTask: (id: string) => { retried.push(id); return of(undefined); }, listExternalTasks: () => of({ items: [], total: 0 }) } },
                { provide: Store, useValue: { selectSnapshot: () => null } },
                { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: new Map() }, queryParamMap: of(new Map()) } },
                { provide: ToastService, useValue: { success: (): void => {}, error: (): void => {} } },
                { provide: ErrorHandlerService, useValue: { humanize: (): string => '' } },
                { provide: PageTitleService, useValue: { set: (): void => {} } },
                { provide: ConfirmDialogService, useValue: { open: () => of(true) } },
            ],
        });
        return TestBed.runInInjectionContext(() => new CockpitExternalTasksPageComponent());
    }

    it('publishes whether a row is selected and its state, for the tree\'s showWhen', () => {
        const p = page();
        expect(p.toolbarContext()).toEqual({ _selected: false, state: null });
        p.selectedRow.set({ id: 't1', state: 'failed' });
        expect(p.toolbarContext()).toEqual({ _selected: true, state: 'failed' });
    });

    it('a Retry chosen in the bar or the row menu re-opens the selected task, confirmed', () => {
        const p = page();
        vi.spyOn(p as unknown as { load: () => void }, 'load').mockImplementation(() => undefined);
        p.selectedRow.set({ id: 't1', state: 'failed' });
        p.onToolbarAction('retry');
        expect(retried).toEqual(['t1']);
    });

    it('with no row selected, Retry does nothing', () => {
        const p = page();
        p.onToolbarAction('retry');
        expect(retried).toEqual([]);
    });
});
