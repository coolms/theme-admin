import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { HttpErrorResponse } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { ErrorHandlerService } from '@coolms/core-angular';
import { DeleteUserDialogComponent } from './delete-user-dialog.component';
import { IdentityApiService } from './identity-api.service';

/** Deleting an account asks why, sends the reason, and says a refusal under the field. */
describe('DeleteUserDialogComponent', () => {
    let fixture: ComponentFixture<DeleteUserDialogComponent>;
    let deleteUser: ReturnType<typeof vi.fn>;
    let close: ReturnType<typeof vi.fn>;

    function mount(answer: 'ok' | 'refused' = 'ok'): void {
        deleteUser = vi.fn().mockReturnValue(answer === 'ok'
            ? of(undefined)
            : throwError(() => new HttpErrorResponse({ status: 422 })));
        close = vi.fn();
        TestBed.configureTestingModule({
            providers: [
                { provide: DIALOG_DATA, useValue: { userId: 'u1', accountLabel: 'Ann Lee' } },
                { provide: DialogRef, useValue: { close } },
                { provide: IdentityApiService, useValue: { deleteUser } },
                { provide: ErrorHandlerService, useValue: { humanize: () => 'Say why the account is deleted.' } },
            ],
        });
        TestBed.overrideComponent(DeleteUserDialogComponent, { set: { imports: [], schemas: [NO_ERRORS_SCHEMA] } });
        fixture = TestBed.createComponent(DeleteUserDialogComponent);
        fixture.detectChanges();
    }

    const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
    const q = <T extends HTMLElement>(t: string): T => el().querySelector<T>(`[data-test="${t}"]`)!;
    const write = (value: string): void => {
        const area = q<HTMLTextAreaElement>('delete-user-reason');
        area.value = value;
        area.dispatchEvent(new Event('input'));
        fixture.detectChanges();
    };

    it('offers Delete only once a reason is written, and caps it at 500 characters', () => {
        mount();
        expect(q<HTMLButtonElement>('delete-user-confirm').disabled).toBe(true);
        write('   ');
        expect(q<HTMLButtonElement>('delete-user-confirm').disabled).toBe(true);
        write('Left the company; the contract ended.');
        expect(q<HTMLButtonElement>('delete-user-confirm').disabled).toBe(false);
        expect(q<HTMLTextAreaElement>('delete-user-reason').getAttribute('maxlength')).toBe('500');
        expect(el().textContent).toContain('no name, address or other personal data');
    });

    it('sends the reason, trimmed, and closes with the deletion done', () => {
        mount();
        write('  Left the company.  ');
        q<HTMLButtonElement>('delete-user-confirm').click();
        expect(deleteUser).toHaveBeenCalledWith('u1', 'Left the company.');
        expect(close).toHaveBeenCalledWith(true);
    });

    it("says the server's refusal under the field and stays open", () => {
        mount('refused');
        write('Left.');
        q<HTMLButtonElement>('delete-user-confirm').click();
        fixture.detectChanges();
        expect(q('delete-user-refusal').textContent).toContain('Say why the account is deleted.');
        expect(close).not.toHaveBeenCalled();
        expect(q<HTMLButtonElement>('delete-user-confirm').disabled).toBe(false);
    });
});
