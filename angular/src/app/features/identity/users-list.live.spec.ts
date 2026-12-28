import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Dialog } from '@angular/cdk/dialog';
import { Store } from '@ngxs/store';
import { NEVER } from 'rxjs';
import { ErrorHandlerService } from '@coolms/core-angular';
import { ConfirmDialogService, type DataGridConfig, PageTitleService, ToastService } from '@coolms/ui-angular';
import { ConsoleSettingsService } from '../settings/console-settings.service';
import { IdentityApiService } from './identity-api.service';
import { UsersListComponent } from './users-list.component';

/** The list of users listens for changes only while the server lets this session read the list. Built directly, not rendered. */
describe('UsersListComponent -- when it listens for changes', () => {
    const answered = (state: string): DataGridConfig =>
        ({ rows: { state, operation: 'GET /api/v1/auth/users', query: 'rql' } }) as unknown as DataGridConfig;

    function build(): UsersListComponent {
        TestBed.configureTestingModule({
            providers: [
                { provide: HttpClient, useValue: { get: () => NEVER } },
                { provide: Store, useValue: { selectSnapshot: () => null } },
                { provide: Dialog, useValue: {} },
                { provide: ConfirmDialogService, useValue: {} },
                { provide: ToastService, useValue: {} },
                { provide: ErrorHandlerService, useValue: { humanize: () => 'the reason' } },
                { provide: PageTitleService, useValue: { set: () => undefined } },
                { provide: ConsoleSettingsService, useValue: { pageSize: () => 50 } },
                { provide: IdentityApiService, useValue: { hasInvitations: false } },
            ],
        });
        return TestBed.runInInjectionContext(() => new UsersListComponent());
    }

    it('asks for nothing before the server has answered, nor while the session is not elevated', () => {
        const page = build();
        expect(page.liveAlias()).toBe('');
        page.rows.use(answered('elevate'));
        expect(page.liveAlias()).toBe('');
    });

    it('listens once the session may read the list', () => {
        const page = build();
        page.rows.use(answered('elevate'));
        page.rows.use(answered('allowed'));
        expect(page.liveAlias()).toBe('user');
    });
});
