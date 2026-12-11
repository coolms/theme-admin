import { vi } from 'vitest';
import type { Mock } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Store } from '@ngxs/store';
import { ErrorHandlerService } from '@coolms/core-angular';
import { ToastService } from '@coolms/ui-angular';
import { GroupMembersDialogComponent } from './group-members-dialog.component';

/**
 * Who belongs to a group: read by name from the server, each marked when the group is their primary one or when they
 * are deactivated; Remove and Add change it, each needing an elevated session; every refusal is the server's sentence.
 */
describe('GroupMembersDialogComponent -- who belongs to a group', () => {
    const MEMBERS = '/api/v1/auth/groups/g1/members';
    let http: HttpTestingController;
    let toastError: Mock;
    let closedWith: unknown;

    function opened() {
        toastError = vi.fn();
        TestBed.configureTestingModule({
            imports: [GroupMembersDialogComponent],
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                { provide: DIALOG_DATA, useValue: { id: 'g1', name: 'editors', label: 'Editors', role: 'ROLE_EDITORS' } },
                { provide: DialogRef, useValue: { close: (v: unknown) => (closedWith = v) } },
                { provide: Store, useValue: { selectSnapshot: () => ({ apiBase: '/api/v1', identity: { groupsUrl: '/api/v1/auth/groups' } }) } },
                { provide: ToastService, useValue: { error: toastError, success: () => undefined } },
                {
                    provide: ErrorHandlerService,
                    useValue: { humanize: (e: { error?: { detail?: string } }) => e?.error?.detail ?? 'failed' },
                },
            ],
        });
        http = TestBed.inject(HttpTestingController);
        const f = TestBed.createComponent(GroupMembersDialogComponent);
        f.detectChanges();
        return f;
    }

    afterEach(() => http.verify());

    const el = (f: { nativeElement: HTMLElement }) => f.nativeElement as HTMLElement;

    it('lists the members as the server orders them, with "No name", the primary group and the deactivated marked', () => {
        const f = opened();
        http.expectOne(MEMBERS).flush([
            { id: 'u1', name: 'Ann', primary: true, state: 'active' },
            { id: 'u2', primary: false, state: 'deactivated' },
        ]);
        f.detectChanges();
        const rows = el(f).querySelectorAll('[data-member]');
        expect([...rows].map(r => r.getAttribute('data-member'))).toEqual(['u1', 'u2']);
        expect(rows[0].querySelector('[data-test="member-primary"]')).not.toBeNull();
        expect(rows[1].textContent).toContain('No name');
        expect(rows[1].querySelector('[data-test="member-deactivated"]')).not.toBeNull();
    });

    it('Remove takes a member out, and the grid is told something changed', () => {
        const f = opened();
        http.expectOne(MEMBERS).flush([{ id: 'u1', name: 'Ann', primary: false, state: 'active' }]);
        f.detectChanges();
        el(f).querySelector<HTMLButtonElement>('[data-member="u1"] button')!.click();
        const del = http.expectOne(`${MEMBERS}/u1`);
        expect(del.request.method).toBe('DELETE');
        del.flush(null, { status: 204, statusText: 'No Content' });
        f.detectChanges();
        expect(el(f).querySelector('[data-member]')).toBeNull();
        f.componentInstance.close();
        expect(closedWith).toBe(true);
    });

    it('a refusal is the server\'s sentence, and the member stays', () => {
        const f = opened();
        http.expectOne(MEMBERS).flush([{ id: 'u1', name: 'Ann', primary: false, state: 'active' }]);
        f.detectChanges();
        el(f).querySelector<HTMLButtonElement>('[data-member="u1"] button')!.click();
        http.expectOne(`${MEMBERS}/u1`).flush(
            { detail: 'This is the last administrator. Add another administrator first.' },
            { status: 422, statusText: 'Unprocessable Entity' },
        );
        f.detectChanges();
        expect(toastError).toHaveBeenCalledWith('This is the last administrator. Add another administrator first.');
        expect(el(f).querySelector('[data-member="u1"]')).not.toBeNull();
    });

    it('Add searches the people the caller may add, adds the one picked, and reads the list again', async () => {
        vi.useFakeTimers();
        const f = opened();
        http.expectOne(MEMBERS).flush([{ id: 'u1', name: 'Ann', primary: false, state: 'active' }]);
        f.detectChanges();
        f.componentInstance.search('bo');
        await vi.advanceTimersByTimeAsync(300);
        const found = http.expectOne(r => r.url === `${MEMBERS}/candidates`);
        expect(found.request.params.get('q')).toBe('bo');
        found.flush([{ userId: 'u3', name: 'Bob', identifier: 'bob@example.com' }]);
        f.detectChanges();
        el(f).querySelector<HTMLButtonElement>('.gm__found button')!.click();
        const post = http.expectOne(r => r.method === 'POST' && r.url === MEMBERS);
        expect(post.request.body).toEqual({ userId: 'u3' });
        post.flush({ id: 'u3', name: 'Bob', primary: false, state: 'active' }, { status: 201, statusText: 'Created' });
        http.expectOne(MEMBERS).flush([
            { id: 'u1', name: 'Ann', primary: false, state: 'active' },
            { id: 'u3', name: 'Bob', primary: false, state: 'active' },
        ]);
        f.detectChanges();
        expect(el(f).querySelectorAll('[data-member]').length).toBe(2);
    });
});
