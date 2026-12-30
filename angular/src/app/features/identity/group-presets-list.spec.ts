import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { Dialog } from '@angular/cdk/dialog';
import { Store } from '@ngxs/store';
import { Observable, Subject, of, throwError } from 'rxjs';
import { ELEVATION_REQUIRED_PROBLEM_TYPE, ErrorHandlerService } from '@coolms/core-angular';
import { ConfirmDialogService, PageTitleService, RELOAD_PAGE, ToastService } from '@coolms/ui-angular';
import { GroupPresetsListComponent } from './group-presets-list.component';
import { deleteForGoodQuestion } from '../../shared/delete-question';
import { IdentityApiService } from './identity-api.service';
import type { GroupPresetDto } from './identity.types';

/**
 * The presets page asks the server for what the header of its list says, and puts the Elevate state in place of the
 * list when the session is not elevated. Built directly, not rendered.
 */
describe('GroupPresetsListComponent -- what it reads', () => {
    const FIRST = { offset: 0, sort: null, reset: true, columnFilters: [] as string[] };
    const stamped = () => new HttpErrorResponse({ status: 403, error: { type: ELEVATION_REQUIRED_PROBLEM_TYPE } });
    const preset = (id: string): GroupPresetDto => ({ id, name: id, description: null, groupIds: ['g-cal', 'g-gone'] });

    let answers: Observable<GroupPresetDto[]>[];
    let asked: unknown[];
    let toasts: string[];
    let reloaded: number;
    let questions: unknown[];

    function build(withShell = false): GroupPresetsListComponent {
        asked = [];
        toasts = [];
        reloaded = 0;
        questions = [];
        const getGroupPresets = (params: unknown) => answers[Math.min(asked.push(params), answers.length) - 1];
        const getFirstSectionOffer = () => of({ key: 'w', label: 'Workspace', spaces: [], apps: [{ key: 'calendar', groupId: 'g-cal', label: 'Calendar' }] });
        TestBed.configureTestingModule({
            providers: [
                { provide: Store, useValue: { selectSnapshot: () => null } },
                { provide: Dialog, useValue: {} },
                { provide: ConfirmDialogService, useValue: { open: (q: unknown) => { questions.push(q); return of(false); } } },
                { provide: ToastService, useValue: { error: (m: string) => toasts.push(m) } },
                { provide: ErrorHandlerService, useValue: { humanize: () => 'the reason' } },
                { provide: PageTitleService, useValue: { set: () => undefined } },
                { provide: IdentityApiService, useValue: { getGroupPresets, getFirstSectionOffer } },
                ...(withShell ? [{ provide: RELOAD_PAGE, useValue: () => { reloaded++; } }] : []),
            ],
        });
        return TestBed.runInInjectionContext(() => new GroupPresetsListComponent());
    }

    it('asks for the order and the filters of the header, and names the groups as an invitation does', () => {
        answers = [of([preset('a')])];
        const page = build();

        page.onLoadMore({ ...FIRST, sort: '-name', columnFilters: ['like(name,a)'] });

        expect(asked).toEqual([{ sort: '-name', filters: ['like(name,a)'] }]);
        expect(page.gridData().items.map(row => row['groups'])).toEqual(['Calendar, g-gone']);
    });

    it('keeps the answer to the last question when an earlier one comes later', () => {
        const [slow, quick] = [new Subject<GroupPresetDto[]>(), new Subject<GroupPresetDto[]>()];
        answers = [slow, quick];
        const page = build();
        page.onLoadMore(FIRST);
        page.onLoadMore({ ...FIRST, sort: 'name' });

        quick.next([preset('last')]);
        quick.complete();
        slow.next([preset('earlier')]);
        slow.complete();

        expect(page.presets().map(p => p.id)).toEqual(['last']);
    });

    it('shows the Elevate state in place of the list, and reads it again as it was asked after Elevate', () => {
        answers = [throwError(stamped), of([preset('a')])];
        const page = build();
        page.onLoadMore({ ...FIRST, sort: 'name' });
        expect(page.elevationRequired()).toBe(true);
        expect(toasts).toEqual([]);

        page.loadAgain();

        expect(asked).toEqual([{ sort: 'name', filters: [] }, { sort: 'name', filters: [] }]);
        expect(page.elevationRequired()).toBe(false);
        expect(page.presets()).toHaveLength(1);
    });

    it('makes the page anew after Elevate where the shell provides that', () => {
        answers = [throwError(stamped)];
        const page = build(true);
        page.onLoadMore(FIRST);

        page.loadAgain();

        expect(reloaded).toBe(1);
        expect(asked).toHaveLength(1);
    });

    it('asks the one question before a preset is deleted', () => {
        answers = [of([preset('a')])];
        const page = build();
        page.onLoadMore(FIRST);

        page.onRowAction({ action: 'delete', row: { id: 'a' } });

        expect(questions).toEqual([deleteForGoodQuestion(page.presets()[0].name)]);
    });

    it('says why for any other failure', () => {
        answers = [throwError(() => new HttpErrorResponse({ status: 500 }))];
        const page = build();

        page.onLoadMore(FIRST);

        expect(page.elevationRequired()).toBe(false);
        expect(toasts).toEqual(['the reason']);
    });
});
