import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Dialog } from '@angular/cdk/dialog';
import { Store } from '@ngxs/store';
import { ErrorHandlerService } from '@coolms/core-angular';
import { ConfirmDialogService, DateTimeFormatService, ToastService } from '@coolms/ui-angular';
import { IdentityApiService } from './identity-api.service';
import { UserDeletionPanelComponent } from './user-deletion-panel.component';

/**
 * The Deletion and Legal holds part of Edit User for a person with no deletion requested and no hold placed. The
 * server answers such an account with its state `none` (200), not 404: one line, "No deletion requested", and no
 * cancel action; for holds, one line and only "Place a hold". Drawn with the real service against the server's
 * answer, so the reading of `none` is what is checked.
 */
describe('UserDeletionPanelComponent -- no deletion requested', () => {
    const manifest = {
        identity: {
            deletionsUrl: '/api/v1/auth/deletions',
            footprintsUrl: '/api/v1/auth/users/{id}/footprint',
            userDeletionUrl: '/api/v1/auth/users/{id}/deletion',
            userLegalHoldsUrl: '/api/v1/auth/users/{id}/legal-holds',
        },
    };

    let http: HttpTestingController;

    function draw(deletionAnswer: unknown, status = 200): HTMLElement {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                IdentityApiService,
                { provide: Store, useValue: { selectSnapshot: () => manifest } },
                { provide: Dialog, useValue: { open: (): void => {} } },
                { provide: ConfirmDialogService, useValue: { open: (): void => {} } },
                { provide: ToastService, useValue: { error: (): void => {}, success: (): void => {} } },
                { provide: ErrorHandlerService, useValue: { humanize: (): string => 'refused' } },
                { provide: DateTimeFormatService, useValue: { date: () => '', dateTime: () => '' } },
            ],
        });
        http = TestBed.inject(HttpTestingController);
        const fixture = TestBed.createComponent(UserDeletionPanelComponent);
        fixture.componentRef.setInput('userId', 'u1');
        fixture.detectChanges();

        const deletion = http.expectOne('/api/v1/auth/users/u1/deletion');
        if (status === 200) {
            deletion.flush(deletionAnswer);
        } else {
            deletion.flush(deletionAnswer, { status, statusText: 'Not Found' });
        }
        http.expectOne('/api/v1/auth/users/u1/legal-holds').flush({ member: [] });
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    const text = (el: Element | null): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
    const buttons = (host: HTMLElement): string[] => Array.from(host.querySelectorAll('button')).map(b => text(b));

    afterEach(() => http.verify());

    it('shows one line and no cancel action when the server answers state none', () => {
        const host = draw({ userId: 'u1', accountLabel: 'Ann Lee', state: 'none' });

        expect(text(host.querySelector('[data-test="no-deletion"]'))).toBe('No deletion requested');
        expect(host.querySelector('.badge')).toBeNull();
        expect(text(host)).not.toContain('Requested by');
        expect(buttons(host)).not.toContain('Cancel the deletion');
    });

    it('reads an earlier server\'s 404 the same way', () => {
        const host = draw({ detail: 'No deletion pending.' }, 404);

        expect(text(host.querySelector('[data-test="no-deletion"]'))).toBe('No deletion requested');
        expect(buttons(host)).not.toContain('Cancel the deletion');
    });

    it('shows one line for holds, with no empty list, and offers only placing one', () => {
        const host = draw({ userId: 'u1', accountLabel: 'Ann Lee', state: 'none' });

        expect(text(host.querySelector('[data-test="no-holds"]'))).toBe('None ever placed.');
        expect(host.querySelector('.udp-holds')).toBeNull();
        expect(buttons(host)).toEqual(['Place a hold']);
    });

    it('still shows a pending deletion with its cancel action', () => {
        const host = draw({
            id: 'd1', userId: 'u1', accountLabel: 'Ann Lee', requestedByKind: 'person', requestedByLabel: 'Ann Lee',
            requestedAt: '2026-12-01T10:00:00Z', dueAt: '2026-12-31T10:00:00Z', daysLeft: 19, state: 'pending',
        });

        expect(host.querySelector('[data-test="no-deletion"]')).toBeNull();
        expect(text(host)).toContain('Requested by');
        expect(buttons(host)).toContain('Cancel the deletion');
    });
});
