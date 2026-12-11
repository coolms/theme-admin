import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Store } from '@ngxs/store';
import { of } from 'rxjs';
import { ErrorHandlerService } from '@coolms/core-angular';
import { DateTimeFormatService, ToastService } from '@coolms/ui-angular';
import { UserEditDialogComponent } from './user-edit-dialog.component';
import { IdentityApiService } from './identity-api.service';
import { type CreateUserDto, type IdentityUserDto, type UpdateUserDto } from './identity.types';

/**
 * What the user dialog sends: the groups as every membership with the primary group among them, a change of primary
 * group saved too, and the reason for deactivation whenever an account is created inactive or made inactive (the
 * server requires it then). The dialog is built directly, not rendered.
 */
describe('UserEditDialogComponent -- what a save sends', () => {
    const USER = {
        id: 'u1', firstName: 'Ann', lastName: 'Lee', isActive: true,
        primaryGroup: { id: 'g-users', name: 'users', label: 'Users' },
        groups: [{ id: 'g-users', name: 'users', role: 'ROLE_USERS' }, { id: 'g-content', name: 'content', role: 'ROLE_CONTENT' }],
    } as unknown as IdentityUserDto;

    let calls: { assign: unknown[][]; update: unknown[][]; create: CreateUserDto[] };

    function build(userId: string | undefined): UserEditDialogComponent {
        calls = { assign: [], update: [], create: [] };
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                { provide: DIALOG_DATA, useValue: userId === undefined ? {} : { userId } },
                { provide: DialogRef, useValue: { close: (): void => {} } },
                { provide: Store, useValue: { selectSnapshot: () => null } },
                { provide: DateTimeFormatService, useValue: { date: () => '', dateTime: () => '' } },
                { provide: ToastService, useValue: { error: (): void => {}, success: (): void => {} } },
                { provide: ErrorHandlerService, useValue: { humanize: (): string => 'refused' } },
                {
                    provide: IdentityApiService,
                    useValue: {
                        getUser: () => of(USER),
                        updateUser: (...a: unknown[]) => { calls.update.push(a); return of(USER); },
                        assignUserGroups: (...a: unknown[]) => { calls.assign.push(a); return of(undefined); },
                        createUser: (dto: CreateUserDto) => { calls.create.push(dto); return of({ ...USER, identifier: dto.identifier }); },
                    },
                },
            ],
        });
        const dialog = TestBed.runInInjectionContext(() => new UserEditDialogComponent());
        dialog.ngOnInit();
        return dialog;
    }

    it('saves a change of primary group alone, with every membership', () => {
        build('u1').onSubmit({ firstName: 'Ann', lastName: 'Lee', isActive: true,
            groups: { groupIds: ['g-users', 'g-content'], primaryGroupId: 'g-content' } });

        expect(calls.assign).toEqual([['u1', ['g-users', 'g-content'], 'g-content']]);
        expect(calls.update).toEqual([]);
    });

    it('sends nothing when nothing changed', () => {
        build('u1').onSubmit({ firstName: 'Ann', lastName: 'Lee', isActive: true,
            groups: { groupIds: ['g-users', 'g-content'], primaryGroupId: 'g-users' } });

        expect(calls.assign).toEqual([]);
        expect(calls.update).toEqual([]);
    });

    it('made inactive: the reason is sent, trimmed', () => {
        build('u1').onSubmit({ firstName: 'Ann', lastName: 'Lee', isActive: false, deactivatedReason: '  Left the company  ',
            groups: { groupIds: ['g-users', 'g-content'], primaryGroupId: 'g-users' } });

        expect(calls.update.length).toBe(1);
        expect((calls.update[0][1] as UpdateUserDto).deactivatedReason).toBe('Left the company');
    });

    it('Add User, created inactive: the reason is sent; created active: no reason at all', () => {
        build(undefined).onSubmit({ identifier: ' new@example.test ', password: 'pw', isActive: false, deactivatedReason: 'Starts in January' });
        expect(calls.create[0].deactivatedReason).toBe('Starts in January');
        expect(calls.create[0].identifier).toBe('new@example.test');

        build(undefined).onSubmit({ identifier: 'new@example.test', password: 'pw', isActive: true, deactivatedReason: 'stale text' });
        expect('deactivatedReason' in calls.create[0]).toBe(false);
    });

    it('Add User with the Groups field sends the memberships and the primary group', () => {
        build(undefined).onSubmit({ identifier: 'new@example.test', password: 'pw', isActive: true,
            groups: { groupIds: ['g-users'], primaryGroupId: 'g-users' } });

        expect(calls.create[0].groupIds).toEqual(['g-users']);
        expect(calls.create[0].primaryGroupId).toBe('g-users');
    });
});
