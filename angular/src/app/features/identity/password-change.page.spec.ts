import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { Store } from '@ngxs/store';
import { of } from 'rxjs';
import { type FormRenderDefinition, PasswordChangeGate } from '@coolms/core-angular';
import { FormRenderService } from '@coolms/ui-angular';

import { SignOutService } from '../../shell/sign-out.service';
import { PasswordChangePage } from './password-change.page';

/** The declared form as the server renders it: the current password, the new one with its policy hint. */
const FORM: FormRenderDefinition = {
    id: 'identity.password_change',
    context: 'create',
    layout: [{ type: 'currentPassword' }, { type: 'newPassword' }],
    items: [
        { alias: 'currentPassword', type: 'password', label: 'Current password', autocomplete: 'current-password',
          required: true, readonly: false, locked: false, private: false, validators: [] },
        { alias: 'newPassword', type: 'password', label: 'New password', hint: 'The policy sentence as served.',
          required: true, readonly: false, locked: false, private: false, validators: [] },
    ],
    actions: [{ type: 'submit', name: '_submit', label: 'Declared submit label', variant: 'primary' }],
} as unknown as FormRenderDefinition;

describe('PasswordChangePage', () => {
    let fixture: ComponentFixture<PasswordChangePage>;
    let http: HttpTestingController;
    let went: string[];
    let signedOut: number;

    function render(next: string | null, required = true): HTMLElement {
        went = [];
        signedOut = 0;
        TestBed.configureTestingModule({
            imports: [PasswordChangePage],
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                { provide: FormRenderService, useValue: { fetch: () => of(FORM) } },
                { provide: Store, useValue: { selectSnapshot: () => ({ apiBase: '/api/v1' }) } },
                { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(next === null ? {} : { next }) } } },
                { provide: Router, useValue: { navigateByUrl: (u: string) => { went.push(u); return Promise.resolve(true); } } },
                { provide: SignOutService, useValue: { signOut: () => { signedOut++; return of(undefined); } } },
            ],
        });
        if (required) {
            TestBed.inject(PasswordChangeGate).mark();
        }
        http = TestBed.inject(HttpTestingController);
        fixture = TestBed.createComponent(PasswordChangePage);
        fixture.detectChanges();
        fixture.detectChanges();

        return fixture.nativeElement as HTMLElement;
    }

    const fill = (el: HTMLElement, current: string, next: string): void => {
        for (const [id, value] of [['currentPassword', current], ['newPassword', next]] as const) {
            const input = el.querySelector<HTMLInputElement>(`#${id}`)!;
            input.value = value;
            input.dispatchEvent(new Event('input'));
        }
        fixture.detectChanges();
    };
    const press = (el: HTMLElement): void => {
        el.querySelector<HTMLButtonElement>('button[name="_submit"]')!.click();
        fixture.detectChanges();
    };

    afterEach(() => http.verify());

    it('draws the declared form: both passwords, the served policy hint, the current one filled as the current password', () => {
        const el = render('/users');

        expect(el.querySelector<HTMLInputElement>('#currentPassword')?.type).toBe('password');
        expect(el.querySelector<HTMLInputElement>('#newPassword')?.type).toBe('password');
        expect(el.textContent).toContain('The policy sentence as served.');
        expect(el.querySelector('button[name="_submit"]')?.textContent?.trim()).withContext('the declared submit, in its words').toBe('Declared submit label');
        expect(el.querySelector('#currentPassword')?.getAttribute('autocomplete')).toBe('current-password');
        expect(el.querySelector('#newPassword')?.getAttribute('autocomplete')).toBe('new-password');
    });

    it('a change that succeeds clears the requirement and goes on to where the person was going', () => {
        const el = render('/users?tab=2');
        fill(el, 'old secret', 'new long secret');
        press(el);

        const req = http.expectOne('/api/v1/auth/password-change');
        expect(req.request.method).toBe('POST');
        expect(req.request.body).toEqual({ currentPassword: 'old secret', newPassword: 'new long secret' });
        req.flush({ passwordChangeRequired: false });

        expect(TestBed.inject(PasswordChangeGate).required()).toBeFalse();
        expect(went).toEqual(['/users?tab=2']);
    });

    it('never follows a next outside the admin: it goes home instead', () => {
        const el = render('https://evil.example/');
        fill(el, 'old secret', 'new long secret');
        press(el);
        http.expectOne('/api/v1/auth/password-change').flush({ passwordChangeRequired: false });

        expect(went).toEqual(['/']);
    });

    it('each violation shows on its own field in the server\'s words; nothing moves', () => {
        const el = render('/users');
        fill(el, 'wrong', 'short');
        press(el);
        http.expectOne('/api/v1/auth/password-change').flush({
            type: '/errors/validation', violations: [
                { propertyPath: 'currentPassword', message: 'Server sentence one.' },
                { propertyPath: 'newPassword', message: 'Server sentence two.' },
            ],
        }, { status: 422, statusText: 'Unprocessable Entity' });
        fixture.detectChanges();

        // Each violation reached its control, as the server worded it...
        const form = fixture.componentInstance.form!;
        expect(form.getControl('currentPassword')?.errors).toEqual({ server: 'Server sentence one.' });
        expect(form.getControl('newPassword')?.errors).toEqual({ server: 'Server sentence two.' });
        // ...and is drawn under its field.
        fixture.detectChanges();
        const said = Array.from(el.querySelectorAll('.invalid-feedback')).map(n => n.textContent?.trim());
        expect(said).toEqual(['Server sentence one.', 'Server sentence two.']);
        expect(TestBed.inject(PasswordChangeGate).required()).toBeTrue();
        expect(went).toEqual([]);
        expect(el.querySelector<HTMLButtonElement>('button[name="_submit"]')?.disabled).withContext('it may be tried again').toBeFalse();
    });

    it('too many tries is said above the form in the server\'s words', () => {
        const el = render('/users');
        fill(el, 'old secret', 'new long secret');
        press(el);
        http.expectOne('/api/v1/auth/password-change').flush(
            { type: '/errors/too-many-attempts', title: 'Too many attempts', detail: 'Server sentence three.' },
            { status: 429, statusText: 'Too Many Requests', headers: { 'Retry-After': '60' } },
        );
        fixture.detectChanges();

        expect(el.querySelector('[role="alert"]')?.textContent).toContain('Server sentence three.');
    });

    it('while the change is required the way out is signing out; otherwise Cancel goes back', () => {
        let el = render('/users');
        expect(el.querySelector('[data-test="back"]')).toBeNull();
        el.querySelector<HTMLButtonElement>('[data-test="sign-out"]')!.click();
        expect(signedOut).toBe(1);

        TestBed.resetTestingModule();
        el = render('/users', false);
        expect(el.querySelector('[data-test="sign-out"]')).toBeNull();
        el.querySelector<HTMLButtonElement>('[data-test="back"]')!.click();
        expect(went).toEqual(['/users']);
        expect(signedOut).toBe(0);
    });
});
