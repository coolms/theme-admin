import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Store } from '@ngxs/store';
import { NEVER, of } from 'rxjs';
import { ErrorHandlerService } from '@coolms/core-angular';
import { DateTimeFormatService, ToastService } from '@coolms/ui-angular';
import { UserEditDialogComponent } from './user-edit-dialog.component';
import { IdentityApiService } from './identity-api.service';
import { type IdentityUserDto } from './identity.types';

/**
 * The user dialog's title: the label, a colon straight after it, then the person ("Edit User: Calendar"), never a
 * space before the colon. Only the header is checked; the form and the panels inside are not drawn.
 */
describe('UserEditDialogComponent -- the title', () => {
    const USER = {
        id: 'u1', fullName: 'Calendar', identifier: 'calendar@example.test', firstName: null, lastName: null,
        identifiers: [], roles: [], groups: [], isActive: true,
    } as unknown as IdentityUserDto;

    function header(userId: string | undefined): string {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                { provide: DIALOG_DATA, useValue: userId === undefined ? {} : { userId } },
                { provide: DialogRef, useValue: { close: (): void => {}, backdropClick: NEVER, keydownEvents: NEVER } },
                { provide: Store, useValue: { selectSnapshot: () => null } },
                { provide: DateTimeFormatService, useValue: { date: () => '', dateTime: () => '' } },
                { provide: ToastService, useValue: { error: (): void => {}, success: (): void => {} } },
                { provide: ErrorHandlerService, useValue: { humanize: (): string => 'refused' } },
                { provide: IdentityApiService, useValue: { getUser: () => of(USER) } },
            ],
        });
        TestBed.overrideComponent(UserEditDialogComponent, { set: { imports: [], schemas: [NO_ERRORS_SCHEMA] } });
        const fixture = TestBed.createComponent(UserEditDialogComponent);
        fixture.detectChanges();
        const title = (fixture.nativeElement as HTMLElement).querySelector('.cms-dialog-header > span');
        return (title?.textContent ?? '').replace(/\s+/g, ' ').trim();
    }

    // Passes on the code before the fix too: the dialog draws, so the case below fails only on the colon.
    it('names the person after the label', () => {
        expect(header('u1')).toContain('Calendar');
    });

    it('puts the colon straight after the label', () => {
        expect(header('u1')).toBe('Edit user: Calendar');
    });

    it('has no colon while there is no person (Add User)', () => {
        expect(header(undefined)).toBe('New user');
    });
});
