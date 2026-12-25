import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { HttpErrorResponse } from '@angular/common/http';
import { Subject, of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { ErrorHandlerService } from '@coolms/core-angular';
import { ConfirmDialogService, ToastService } from '@coolms/ui-angular';
import { GroupPresetDialogComponent } from './group-preset-dialog.component';
import { IdentityApiService } from './identity-api.service';
import type { GroupPresetDto, InvitationSpaceDto } from './identity.types';

/** A preset holds a name, a line on what it is for, and only groups an invitation may give. */
describe('GroupPresetDialogComponent', () => {
    const SPACES: InvitationSpaceDto[] = [
        { key: 'shared', label: 'Shared', modules: [
            { key: 'calendar', label: 'Calendar', description: 'Can use Calendar.', groupId: 'g-cal', on: true },
            { key: 'document', label: 'Documents', description: null, groupId: 'g-doc', on: false },
        ] },
        { key: 'empty', label: 'Empty space', modules: [] },
    ];
    let fixture: ComponentFixture<GroupPresetDialogComponent>;
    let createGroupPreset: ReturnType<typeof vi.fn>;
    let updateGroupPreset: ReturnType<typeof vi.fn>;
    let close: ReturnType<typeof vi.fn>;
    let confirmDiscard: ReturnType<typeof vi.fn>;
    let keydownEvents: Subject<KeyboardEvent>;

    function mount(preset: GroupPresetDto | null): void {
        close = vi.fn();
        confirmDiscard = vi.fn().mockReturnValue(of(false));
        keydownEvents = new Subject<KeyboardEvent>();
        TestBed.configureTestingModule({
            providers: [
                { provide: DialogRef, useValue: { close, backdropClick: new Subject<MouseEvent>(), keydownEvents } },
                { provide: ConfirmDialogService, useValue: { confirmDiscard } },
                { provide: DIALOG_DATA, useValue: { preset } },
                { provide: IdentityApiService, useValue: { createGroupPreset, updateGroupPreset, getInvitationSpaces: () => of(SPACES) } },
                { provide: ErrorHandlerService, useValue: { humanize: (e: HttpErrorResponse) => `refused ${e.status}: ${String(e.error?.detail ?? '')}` } },
                { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn() } },
            ],
        });
        TestBed.overrideComponent(GroupPresetDialogComponent, { set: { imports: [], schemas: [NO_ERRORS_SCHEMA] } });
        fixture = TestBed.createComponent(GroupPresetDialogComponent);
        fixture.detectChanges();
    }

    beforeEach(() => {
        createGroupPreset = vi.fn().mockImplementation((input: { name: string }) => of({ id: 'p1', ...input }));
        updateGroupPreset = vi.fn().mockImplementation((id: string, input: { name: string }) => of({ id, ...input }));
    });

    const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
    const q = <T extends HTMLElement>(s: string): T => el().querySelector<T>(s)!;
    const type = (test: string, value: string): void => {
        const field = q<HTMLInputElement>(`[data-test="${test}"]`);
        field.value = value;
        field.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
    };
    const tick = (groupId: string): void => {
        const box = q<HTMLInputElement>(`[data-group="${groupId}"]`);
        box.checked = !box.checked;
        box.dispatchEvent(new Event('change', { bubbles: true }));
        fixture.detectChanges();
    };
    const save = (): HTMLButtonElement => q<HTMLButtonElement>('[data-test="group-preset-save"]');

    it('writes the name of a space no larger than the groups in it', () => {
        mount(null);
        const size = (selector: string): number => parseFloat(getComputedStyle(q(selector)).fontSize);

        expect(size('.gpd__space legend')).toBeLessThanOrEqual(size('.gpd__module'));
    });

    it('offers the groups an invitation offers, by space, and creates a preset with its name, line and groups', () => {
        mount(null);
        expect([...el().querySelectorAll('[data-space]')].map(s => s.getAttribute('data-space')), 'a space with no module is not offered').toEqual(['shared']);
        expect(save().disabled, 'no name, no group: nothing to save').toBe(true);

        type('group-preset-name', '  Office staff ');
        expect(save().disabled, 'a name but no group').toBe(true);
        tick('g-cal');
        type('group-preset-description', '');
        expect(save().disabled).toBe(false);
        save().click();

        expect(createGroupPreset).toHaveBeenCalledWith({ name: 'Office staff', description: null, groupIds: ['g-cal'] });
        expect(close).toHaveBeenCalledWith(expect.objectContaining({ id: 'p1', name: 'Office staff' }));
    });

    it('edits a preset, and drops a group invitations no longer offer, saying so first', () => {
        mount({ id: 'p9', name: 'Old', description: 'For the old team', groupIds: ['g-doc', 'g-gone'] });
        expect(q('[data-test="group-preset-unknown"]').textContent, 'the gone group is named as dropped').toContain('1 group');
        save().click();

        expect(updateGroupPreset).toHaveBeenCalledWith('p9', { name: 'Old', description: 'For the old team', groupIds: ['g-doc'] });
    });

    it('asks before Escape drops what was typed, and stays when the answer is no', () => {
        mount(null);
        type('group-preset-name', 'Office staff');
        keydownEvents.next(new KeyboardEvent('keydown', { key: 'Escape' }));
        expect(confirmDiscard).toHaveBeenCalledOnce();
        expect(close).not.toHaveBeenCalled();

        confirmDiscard.mockReturnValue(of(true));
        keydownEvents.next(new KeyboardEvent('keydown', { key: 'Escape' }));
        expect(close).toHaveBeenCalledOnce();
    });

    it('stays open with the server refusal in words when a group may not be given', () => {
        createGroupPreset = vi.fn().mockReturnValue(throwError(() => new HttpErrorResponse({ status: 422, error: { detail: 'Calendar may not be given' } })));
        mount(null);
        type('group-preset-name', 'Too much');
        tick('g-cal');
        save().click();
        fixture.detectChanges();

        expect(q('[data-test="group-preset-refusal"]').textContent).toContain('Calendar may not be given');
        expect(close).not.toHaveBeenCalled();
    });
});
