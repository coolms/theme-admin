import { ElementRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Store } from '@ngxs/store';
import { of } from 'rxjs';
import { ErrorHandlerService } from '@coolms/core-angular';
import { DateTimeFormatService, ToastService } from '@coolms/ui-angular';
import { UserEditDialogComponent } from './user-edit-dialog.component';
import { IdentityApiService } from './identity-api.service';
import { type IdentityUserDto } from './identity.types';

/**
 * Where the focus goes when the dialog opens (decided 2026-12-04): New User's first field, Edit User's first tab, never
 * the close button. The form is drawn after the dialog opens (its definition is read), so the dialog moves the focus
 * when that place appears. Built directly, on a host element the test fills as the form would.
 */
describe('UserEditDialogComponent: the first focus', () => {
    function open(userId: string | undefined): { host: HTMLElement; dialog: UserEditDialogComponent } {
        const host = document.createElement('div');
        host.innerHTML = '<div class="cms-dialog-header"><button class="cms-dialog-close" type="button">x</button></div><app-dynamic-form></app-dynamic-form>';
        document.body.appendChild(host);
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                { provide: ElementRef, useValue: new ElementRef(host) },
                { provide: DIALOG_DATA, useValue: userId ? { userId } : {} },
                { provide: DialogRef, useValue: { close: (): void => {} } },
                { provide: Store, useValue: { selectSnapshot: () => null } },
                { provide: DateTimeFormatService, useValue: { date: () => '', dateTime: () => '' } },
                { provide: ToastService, useValue: {} },
                { provide: ErrorHandlerService, useValue: { humanize: (): string => '' } },
                { provide: IdentityApiService, useValue: { getUser: () => of({ id: 'u1', groups: [] } as unknown as IdentityUserDto) } },
            ],
        });
        const dialog = TestBed.runInInjectionContext(() => new UserEditDialogComponent());
        dialog.ngOnInit();
        dialog.ngAfterViewInit();
        return { host, dialog };
    }
    const settle = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));

    it('New User: the first field, once the form draws it; never the close button', async () => {
        const { host } = open(undefined);
        (host.querySelector('.cms-dialog-close') as HTMLElement).focus();
        host.querySelector('app-dynamic-form')!.innerHTML = '<input type="hidden" name="t"><label for="identifier">Email / Username</label><input id="identifier"><input id="password">';
        await settle();
        expect(document.activeElement?.id).toBe('identifier');
        host.remove();
    });

    it('Edit User: the first tab', async () => {
        const { host } = open('u1');
        host.querySelector('app-dynamic-form')!.innerHTML = '<div class="form-tabs__nav"><button class="form-tabs__btn" id="t-profile">Profile</button><button class="form-tabs__btn">Groups</button></div><input id="firstName">';
        await settle();
        expect(document.activeElement?.id).toBe('t-profile');
        host.remove();
    });

    it('stops watching once it has focused: a later field does not take the focus away', async () => {
        const { host } = open(undefined);
        const form = host.querySelector('app-dynamic-form')!;
        form.innerHTML = '<input id="identifier">';
        await settle();
        const later = document.createElement('input');
        later.id = 'later';
        form.prepend(later);
        await settle();
        expect(document.activeElement?.id).toBe('identifier');
        host.remove();
    });
});
