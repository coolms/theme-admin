import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ElevatedWindows } from '@coolms/core-angular';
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
 * Save and Cancel sit in the dialog's footer, after its body, not inside the body above Deletion and Legal holds; the
 * form draws no buttons of its own. The form and the panels inside are not drawn here.
 */
describe('UserEditDialogComponent -- Save and Cancel in the footer', () => {
    const USER = {
        id: 'u1', fullName: 'Ann Lee', identifier: 'ann@example.test', firstName: 'Ann', lastName: 'Lee',
        identifiers: [], roles: [], groups: [], isActive: true,
    } as unknown as IdentityUserDto;

    let component: UserEditDialogComponent;

    function dialog(userId: string | undefined): HTMLElement {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                // An account is read in an elevated session: its Save reads Save.
                { provide: ElevatedWindows, useValue: { register: () => () => undefined, saveLabel: (label = 'Save') => label } },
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
        component = fixture.componentInstance;
        return fixture.nativeElement as HTMLElement;
    }

    const labels = (el: Element | null): string[] =>
        Array.from(el?.querySelectorAll('button') ?? []).map(b => (b.textContent ?? '').replace(/\s+/g, ' ').trim());

    it('puts Save and Cancel in the footer, after the body, and none in the body', () => {
        const host = dialog('u1');
        const body = host.querySelector('.cms-dialog-body');
        const footer = host.querySelector('[data-test="user-dialog-footer"]');

        expect(footer).not.toBeNull();
        expect(labels(footer)).toEqual(['Cancel', 'Save']);
        expect(labels(body)).not.toContain('Save');
        expect(body!.compareDocumentPosition(footer!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('gives Account status to the form as the end of the Profile tab, never under every tab', () => {
        const host = dialog('u1');
        const ends = (component as unknown as { tabEnds(): Record<string, unknown> }).tabEnds();
        expect(Object.keys(ends)).toEqual(['Profile']);
        expect(host.querySelector('.cms-dialog-body > section.ued-deletion')).toBeNull();
    });

    it('asks the form to draw no buttons of its own', () => {
        const form = dialog('u1').querySelector('app-dynamic-form');

        // The form is not drawn here: its binding lands on the element as a property, which is what it was given.
        expect((form as unknown as { showActions?: unknown } | null)?.showActions).toBe(false);
    });

    it('names the button Create when the person is new', () => {
        expect(labels(dialog(undefined).querySelector('[data-test="user-dialog-footer"]'))).toEqual(['Cancel', 'Create']);
    });
});
