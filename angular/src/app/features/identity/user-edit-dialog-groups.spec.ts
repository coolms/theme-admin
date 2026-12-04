import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Store } from '@ngxs/store';
import { of } from 'rxjs';
import { ErrorHandlerService } from '@coolms/core-angular';
import { DateTimeFormatService, ToastService, UNNAMED_GROUP } from '@coolms/ui-angular';
import { UserEditDialogComponent } from './user-edit-dialog.component';
import { IdentityApiService } from './identity-api.service';
import { type CreateUserDto, type IdentityUserDto, type UpdateUserDto } from './identity.types';

/**
 * Edit User and New User, as Dmitry needs them to add a person (2026-12-04): the groups by label (never a key or an
 * id), the primary group chosen explicitly and sent with the memberships, and the reason for deactivation sent
 * whenever the account is created or made inactive (the server requires it then). The dialog is built directly.
 */
describe('UserEditDialogComponent -- groups by label, the primary group, the reason for deactivation', () => {
    const EDITORS = 'g-editors';
    const MARKETING = 'g-marketing';
    const GONE = 'g-gone';

    let calls: { assign: unknown[][]; update: unknown[][]; create: CreateUserDto[] };

    const account = (): IdentityUserDto => ({
        id: 'u1', identifier: 'ann@example.test', firstName: 'Ann', lastName: 'Lee', fullName: 'Ann Lee',
        roles: ['ROLE_EDITORS', 'ROLE_MARKETING'], isActive: true,
        primaryGroup: { id: EDITORS, name: 'editors', label: 'Editors' },
        groups: [
            { id: EDITORS, name: 'editors', role: 'ROLE_EDITORS', label: 'Editors' },
            { id: MARKETING, name: 'marketing', role: 'ROLE_MARKETING', label: 'Marketing' },
            { id: GONE, name: 'gone-key', role: 'ROLE_GONE', label: null },
        ],
        identifiers: [], lastLoginAt: null, createdAt: '2026-12-04T00:00:00Z',
    } as unknown as IdentityUserDto);

    function build(userId: string | undefined): UserEditDialogComponent {
        calls = { assign: [], update: [], create: [] };
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                { provide: DIALOG_DATA, useValue: userId ? { userId } : {} },
                { provide: DialogRef, useValue: { close: (): void => {} } },
                { provide: Store, useValue: { selectSnapshot: () => null } },
                { provide: DateTimeFormatService, useValue: { date: () => '', dateTime: () => '' } },
                { provide: ToastService, useValue: { success: (): void => {}, error: (): void => {} } },
                { provide: ErrorHandlerService, useValue: { humanize: (): string => 'refused' } },
                {
                    provide: IdentityApiService,
                    useValue: {
                        getUser: () => of(account()),
                        assignUserGroups: (...a: unknown[]) => { calls.assign.push(a); return of(undefined); },
                        updateUser: (...a: unknown[]) => { calls.update.push(a); return of(account()); },
                        createUser: (dto: CreateUserDto) => { calls.create.push(dto); return of(account()); },
                    },
                },
            ],
        });
        const dialog = TestBed.runInInjectionContext(() => new UserEditDialogComponent());
        dialog.ngOnInit();
        return dialog;
    }

    it('the Security tab names the groups by label; one without a label is "Unnamed group", never its key', () => {
        const value = build('u1').editInitialValue() as Record<string, unknown>;
        expect(value['groupsDisplay']).toBe(`Editors, Marketing, ${UNNAMED_GROUP}`);
        expect(String(value['groupsDisplay'])).not.toContain('gone-key');
        expect(String(value['groupsDisplay'])).not.toContain('ROLE_');
    });

    it('the Groups tab starts from the memberships and the primary group', () => {
        const value = build('u1').editInitialValue() as Record<string, unknown>;
        expect(value['groups']).toEqual({ groupIds: [EDITORS, MARKETING, GONE], primaryGroupId: EDITORS });
    });

    it('sends the memberships with the primary group chosen among them', () => {
        const dialog = build('u1');
        dialog.onSubmit({ firstName: 'Ann', lastName: 'Lee', isActive: true, groups: { groupIds: [MARKETING], primaryGroupId: MARKETING } });
        expect(calls.assign).toEqual([['u1', [MARKETING], MARKETING]]);
        expect(calls.update).toEqual([]);
    });

    it('a change of the primary group alone is sent too', () => {
        const dialog = build('u1');
        dialog.onSubmit({ firstName: 'Ann', lastName: 'Lee', isActive: true, groups: { groupIds: [EDITORS, MARKETING, GONE], primaryGroupId: MARKETING } });
        expect(calls.assign).toEqual([['u1', [EDITORS, MARKETING, GONE], MARKETING]]);
    });

    it('nothing changed: nothing is sent', () => {
        const dialog = build('u1');
        dialog.onSubmit({ firstName: 'Ann', lastName: 'Lee', isActive: true, groups: { groupIds: [EDITORS, MARKETING, GONE], primaryGroupId: EDITORS } });
        expect(calls.assign).toEqual([]);
        expect(calls.update).toEqual([]);
    });

    it('made inactive: the reason is sent, trimmed', () => {
        const dialog = build('u1');
        dialog.onSubmit({ firstName: 'Ann', lastName: 'Lee', isActive: false, deactivatedReason: '  Left the company  ',
            groups: { groupIds: [EDITORS, MARKETING, GONE], primaryGroupId: EDITORS } });
        expect(calls.update.length).toBe(1);
        expect((calls.update[0][1] as UpdateUserDto).deactivatedReason).toBe('Left the company');
    });

    it('New User, created inactive: the reason is sent; created active: no reason at all', () => {
        build(undefined).onSubmit({ identifier: ' new@example.test ', password: 'pw', isActive: false, deactivatedReason: 'Starts in January' });
        expect(calls.create[0].deactivatedReason).toBe('Starts in January');
        expect(calls.create[0].identifier).toBe('new@example.test');

        build(undefined).onSubmit({ identifier: 'new@example.test', password: 'pw', isActive: true, deactivatedReason: 'stale text' });
        expect('deactivatedReason' in calls.create[0]).toBeFalse();
    });
});
