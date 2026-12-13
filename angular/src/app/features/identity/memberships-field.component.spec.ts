import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { ErrorHandlerService } from '@coolms/core-angular';
import { MembershipsFieldComponent, readValue } from './memberships-field.component';
import { IdentityApiService } from './identity-api.service';
import { type GroupChoiceDto, type MembershipsValue } from './identity.types';

/**
 * The user dialog's Groups field: every group a person can be given with its description, a primary group among the
 * groups the person is in, the administrators' group apart with the server's note. It is built against invented groups.
 */
describe('MembershipsFieldComponent', () => {
    const groups: GroupChoiceDto[] = [
        { id: 'g-users', label: 'Users', name: 'users', description: 'Signs in to Workspace.', admin: false, elevation: false, note: null },
        { id: 'g-content', label: 'Content', name: 'content', description: 'Writes and publishes pages.', admin: false, elevation: false, note: null },
        { id: 'g-raw', label: null, name: 'raw_group', description: null, admin: false, elevation: false, note: null },
        { id: 'g-admin', label: 'Administrators', name: 'admin', description: 'Runs the installation.', admin: true, elevation: true,
          note: 'Allows elevation; elevating needs a second factor.' },
    ];

    let emitted: MembershipsValue[];
    let asked: number;

    function render(value: unknown, api: Partial<Record<'hasGroupChoices' | 'getGroupChoices', unknown>> = {}): ComponentFixture<MembershipsFieldComponent> {
        emitted = [];
        asked = 0;
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            imports: [MembershipsFieldComponent],
            providers: [
                { provide: ErrorHandlerService, useValue: { humanize: (): string => 'Refused.' } },
                {
                    provide: IdentityApiService,
                    useValue: {
                        hasGroupChoices: true,
                        getGroupChoices: () => { asked++; return of(groups); },
                        ...api,
                    },
                },
            ],
        });
        const fixture = TestBed.createComponent(MembershipsFieldComponent);
        fixture.componentRef.setInput('value', value);
        fixture.componentRef.setInput('valueChange', (v: unknown) => emitted.push(v as MembershipsValue));
        fixture.detectChanges();
        return fixture;
    }

    const el = (f: ComponentFixture<MembershipsFieldComponent>) => f.nativeElement as HTMLElement;
    const text = (n: Element | null) => (n?.textContent ?? '').replace(/\s+/g, ' ').trim();

    const side = (f: ComponentFixture<MembershipsFieldComponent>, which: 'available' | 'chosen'): HTMLElement =>
        el(f).querySelector(`[data-side="${which}"] [role="listbox"]`)!;
    const options = (f: ComponentFixture<MembershipsFieldComponent>, which: 'available' | 'chosen'): string[] =>
        [...side(f, which).querySelectorAll('[role="option"] .cms-dual-listbox__label')].map(n => n.textContent!.trim());
    const option = (f: ComponentFixture<MembershipsFieldComponent>, which: 'available' | 'chosen', label: string): HTMLElement =>
        [...side(f, which).querySelectorAll<HTMLElement>('[role="option"]')].find(n => n.querySelector('.cms-dual-listbox__label')!.textContent!.trim() === label)!;
    const move = (f: ComponentFixture<MembershipsFieldComponent>, which: 'add' | 'remove'): void => {
        el(f).querySelector<HTMLButtonElement>(`[data-move="${which}"]`)!.click();
        f.detectChanges();
    };
    const primarySelect = (f: ComponentFixture<MembershipsFieldComponent>): HTMLSelectElement | null =>
        el(f).querySelector('[data-test="memberships-primary"]');

    it('lists each group with its one-line description, and the administrators\' group apart with its note', () => {
        const f = render({ groupIds: [], primaryGroupId: null });

        expect(options(f, 'available')).toEqual(['Users', 'Content', 'raw_group']);
        expect(option(f, 'available', 'Content').textContent).toContain('Writes and publishes pages.');
        const admin = el(f).querySelector('[data-test="memberships-admin"]');
        expect(admin).not.toBeNull();
        expect(admin!.querySelector('[data-group="admin"] input[type="checkbox"]')).not.toBeNull();
        expect(text(admin!.querySelector('[data-test="memberships-note"]'))).toBe('Allows elevation; elevating needs a second factor.');
        expect(options(f, 'available'), 'not among the others').not.toContain('Administrators');
    });

    it('names a group with no label by its key, and never shows developer text', () => {
        const f = render({ groupIds: [], primaryGroupId: null });

        expect(options(f, 'available')).toContain('raw_group');
        expect(text(el(f))).not.toContain('not yet supported');
    });

    it('makes the first group given to a person with none their primary group', () => {
        const f = render({ groupIds: [], primaryGroupId: null });
        option(f, 'available', 'Content').click();
        f.detectChanges();
        move(f, 'add');

        expect(emitted).toEqual([{ groupIds: ['g-content'], primaryGroupId: 'g-content' }]);
    });

    it('offers the groups the person is in as the primary group, and says so when none of them is', () => {
        const f = render({ groupIds: ['g-users', 'g-content'], primaryGroupId: 'g-users' });

        expect(options(f, 'chosen')).toEqual(['Users', 'Content']);
        expect([...primarySelect(f)!.options].filter(o => !o.disabled).map(o => o.textContent!.trim())).toEqual(['Users', 'Content']);
        expect(primarySelect(f)!.value).toBe('g-users');
        expect(el(f).querySelector('[data-test="memberships-primary-missing"]')).toBeNull();

        option(f, 'chosen', 'Users').click();
        f.detectChanges();
        move(f, 'remove');
        expect(emitted).toEqual([{ groupIds: ['g-content'], primaryGroupId: null }]);

        f.componentRef.setInput('value', emitted[0]);
        f.detectChanges();
        expect(text(el(f).querySelector('[data-test="memberships-primary-missing"]')))
            .toBe('Choose which of the chosen groups is the primary one.');
    });

    it('changes the primary group to the one chosen, the administrators\' group among them when the person is in it', () => {
        const f = render({ groupIds: ['g-users', 'g-content', 'g-admin'], primaryGroupId: 'g-users' });
        expect([...primarySelect(f)!.options].map(o => o.value)).toContain('g-admin');
        primarySelect(f)!.value = 'g-content';
        primarySelect(f)!.dispatchEvent(new Event('change'));

        expect(emitted).toEqual([{ groupIds: ['g-users', 'g-content', 'g-admin'], primaryGroupId: 'g-content' }]);
    });

    it('keeps the administrators\' group when the lists move', () => {
        const f = render({ groupIds: ['g-users', 'g-admin'], primaryGroupId: 'g-admin' });
        option(f, 'available', 'Content').click();
        f.detectChanges();
        move(f, 'add');

        expect(emitted).toEqual([{ groupIds: ['g-users', 'g-content', 'g-admin'], primaryGroupId: 'g-admin' }]);
    });

    it('says the groups could not be read, with Retry, when the read fails', () => {
        const f = render({ groupIds: [], primaryGroupId: null }, { getGroupChoices: () => { asked++; return throwError(() => new Error('x')); } });

        expect(text(el(f).querySelector('[data-test="memberships-not-read"]'))).toContain('The groups could not be read. Refused.');
        expect(el(f).querySelector('[data-test="memberships-not-read"] button')).not.toBeNull();
    });

    it('asks nothing when the server sends no address for the groups', () => {
        const f = render({ groupIds: [], primaryGroupId: null }, { hasGroupChoices: false });

        expect(asked).toBe(0);
        expect(el(f).querySelector('[data-test="memberships-not-read"]')).not.toBeNull();
        expect(el(f).querySelector('[data-test="memberships-not-read"] button')).toBeNull();
    });

    it('leaves out a group that gives nothing, but keeps it for a person who has it, ticked or not', () => {
        const withInbox: GroupChoiceDto[] = [
            ...groups,
            { id: 'g-inbox', label: 'Inbox', name: 'inbox', description: null, admin: false, elevation: false, note: null, assignable: false },
        ];
        const choices = { getGroupChoices: () => of(withInbox) };

        // Offered to no one for choosing; a group the server says nothing about is offered as before.
        const newcomer = render({ groupIds: [], primaryGroupId: null }, choices);
        expect(options(newcomer, 'available')).not.toContain('Inbox');
        expect(options(newcomer, 'available')).toContain('Users');

        // A person in it sees it, and taking it away leaves it on screen, so it can be given again.
        const member = render({ groupIds: ['g-users', 'g-inbox'], primaryGroupId: 'g-users' }, choices);
        expect(options(member, 'chosen')).toContain('Inbox');
        member.componentRef.setInput('value', { groupIds: ['g-users'], primaryGroupId: 'g-users' });
        member.detectChanges();
        expect(options(member, 'available')).toContain('Inbox');
    });

    it('reads a bare list of ids as memberships with no primary chosen', () => {
        expect(readValue(['a', 'b'])).toEqual({ groupIds: ['a', 'b'], primaryGroupId: null });
        expect(readValue({ groupIds: ['a'], primaryGroupId: 'a' })).toEqual({ groupIds: ['a'], primaryGroupId: 'a' });
        expect(readValue(null)).toEqual({ groupIds: [], primaryGroupId: null });
    });
});
