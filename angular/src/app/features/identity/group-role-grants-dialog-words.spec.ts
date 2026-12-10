import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { of } from 'rxjs';
import { ErrorHandlerService } from '@coolms/core-angular';
import { ToastService } from '@coolms/ui-angular';
import { GroupRoleGrantsDialogComponent } from './group-role-grants-dialog.component';
import { IdentityApiService } from './identity-api.service';
import { type IdentityGroupDto } from './identity.types';

/**
 * The role grants dialog speaks of people and groups by their labels: everyone in the group also gets what the
 * selected groups can do. A role's key (ROLE_...) is the platform's name and is never shown, nor drawn as code.
 */
describe('GroupRoleGrantsDialogComponent -- its words', () => {
    function render(data: Record<string, unknown>): HTMLElement {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            imports: [GroupRoleGrantsDialogComponent],
            providers: [
                { provide: DIALOG_DATA, useValue: data },
                { provide: DialogRef, useValue: { close: (): void => {} } },
                { provide: ToastService, useValue: { error: (): void => {}, success: (): void => {} } },
                { provide: ErrorHandlerService, useValue: { humanize: (): string => 'refused' } },
                {
                    provide: IdentityApiService,
                    useValue: { getGroup: () => of({ id: 'g1', grantsGroupIds: [] } as unknown as IdentityGroupDto) },
                },
            ],
        });
        // Its own words only: the group picker and the elevation state are drawn by their own components, left out.
        TestBed.overrideComponent(GroupRoleGrantsDialogComponent, { set: { imports: [], schemas: [NO_ERRORS_SCHEMA] } });
        const fixture = TestBed.createComponent(GroupRoleGrantsDialogComponent);
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    it('says who gets what by the group\'s label, in one sentence', () => {
        const el = render({ id: 'g1', name: 'content', label: 'Content', role: 'ROLE_CONTENT' });
        const lead = el.querySelector('[data-test="role-grants-lead"]');

        expect(lead?.textContent?.replace(/\s+/g, ' ').trim())
            .toBe('Everyone in Content also gets what the groups selected here can do.');
    });

    it('names the group by its key when it has no label', () => {
        const el = render({ id: 'g1', name: 'content', label: null, role: 'ROLE_CONTENT' });

        expect(el.querySelector('[data-test="role-grants-lead"] strong')?.textContent).toBe('content');
    });

    it('shows no role key and no code anywhere', () => {
        const el = render({ id: 'g1', name: 'content', label: 'Content', role: 'ROLE_CONTENT' });

        expect(el.textContent).not.toContain('ROLE_');
        expect(el.querySelector('code')).toBeNull();
    });
});
