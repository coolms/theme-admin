import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { Dialog } from '@angular/cdk/dialog';
import { Store } from '@ngxs/store';
import { of } from 'rxjs';
import { AuthState, ErrorHandlerService } from '@coolms/core-angular';
import { ConfirmDialogService, PageTitleService, ToastService } from '@coolms/ui-angular';
import { InboxListComponent } from './inbox-list.page';
import { InboxLiveEventsService } from './inbox-live-events.service';
import { InboxService } from './inbox.service';
import { type InboxTab, type InboxTaskDto } from './inbox.types';

const ME = '01a0ce7f-3068-7556-a2f2-d0237d777f3c';
const EDITORS = '01a0ce9f-a2b4-7896-8378-90083aa95507';

function task(fields: Partial<InboxTaskDto>): InboxTaskDto {
    return {
        id: 'task-1', state: 'pending', assigneeId: null, candidateUserIds: [], candidateGroupIds: [], ...fields,
    } as InboxTaskDto;
}

/**
 * Who sees Claim: the Claimable tab holds the tasks the server lets the person claim, by their own name or through a
 * group they are in, and the page cannot tell the second from a group id alone.
 */
describe('InboxListComponent -- Claim', () => {
    function build(tab: InboxTab, listed: InboxTaskDto): InboxListComponent {
        TestBed.configureTestingModule({
            providers: [
                { provide: InboxService, useValue: { listTasks: () => of({ items: [listed], totalItems: 1 }) } },
                { provide: InboxLiveEventsService, useValue: {} },
                {
                    provide: Store,
                    useValue: { selectSnapshot: (asked: unknown) => asked === AuthState.currentUser ? { id: ME } : null },
                },
                { provide: Router, useValue: {} },
                { provide: ActivatedRoute, useValue: {} },
                { provide: Dialog, useValue: {} },
                { provide: ConfirmDialogService, useValue: {} },
                { provide: ToastService, useValue: {} },
                { provide: ErrorHandlerService, useValue: {} },
                { provide: PageTitleService, useValue: {} },
            ],
        });
        const page = TestBed.runInInjectionContext(() => new InboxListComponent());
        page.tab.set(tab);
        page.onLoadMore({ offset: 0, sort: null, reset: true, columnFilters: [] });
        page.onRowSelected(listed as unknown as Record<string, unknown>);

        return page;
    }

    function claimOffered(page: InboxListComponent): { toolbar: unknown; row: unknown } {
        return { toolbar: page.toolbarContext()['_canClaim'], row: page.gridData().items[0]['_canClaim'] };
    }

    it('is offered for a task given to a group the person is in', () => {
        const page = build('claimable', task({ candidateGroupIds: [EDITORS] }));

        expect(claimOffered(page)).toEqual({ toolbar: true, row: true });
    });

    it('is offered for a task given to the person by name', () => {
        const page = build('claimable', task({ candidateUserIds: [ME] }));

        expect(claimOffered(page)).toEqual({ toolbar: true, row: true });
    });

    it('is not offered for a task somebody has, nor on a tab of the person\'s own tasks', () => {
        const taken = task({ state: 'assigned', assigneeId: ME, candidateGroupIds: [EDITORS] });

        expect(claimOffered(build('claimable', taken))).toEqual({ toolbar: false, row: false });
        TestBed.resetTestingModule();
        expect(claimOffered(build('assigned', taken))).toEqual({ toolbar: false, row: false });
        TestBed.resetTestingModule();
        expect(claimOffered(build('recent', task({ state: 'completed' })))).toEqual({ toolbar: false, row: false });
    });
});
