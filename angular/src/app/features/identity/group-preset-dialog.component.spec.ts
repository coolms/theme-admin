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
import { AppsAndSpacesComponent } from './apps-and-spaces.component';
import type { GroupPresetDto, SectionOfferDto } from './identity.types';

/** A preset holds a name, a line on what it is for, and only groups an invitation may give. */
describe('GroupPresetDialogComponent', () => {
    const OFFER: SectionOfferDto = {
        key: 'workspace', label: 'Workspace',
        apps: [
            { key: 'calendar', label: 'Calendar', description: 'Can use Calendar.', groupId: 'g-cal', on: true },
            { key: 'document', label: 'Documents', description: null, groupId: 'g-doc', on: false },
        ],
        spaces: [{ key: 'shared', label: 'Shared', on: true, apps: [{ key: 'document', label: 'Documents', levels: [
            { key: 'none', label: 'None', groupId: null, on: false },
            { key: 'edit', label: 'Can edit', groupId: 'g-shared', on: true },
        ] }] }],
    };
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
                { provide: IdentityApiService, useValue: { createGroupPreset, updateGroupPreset, getFirstSectionOffer: () => of(OFFER) } },
                { provide: ErrorHandlerService, useValue: { humanize: (e: HttpErrorResponse) => `refused ${e.status}: ${String(e.error?.detail ?? '')}` } },
                { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn() } },
            ],
        });
        TestBed.overrideComponent(GroupPresetDialogComponent, { set: { imports: [AppsAndSpacesComponent], schemas: [NO_ERRORS_SCHEMA] } });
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
    const tick = (app: string): void => {
        q<HTMLButtonElement>(`[data-app="${app}"]`).click();
        fixture.detectChanges();
    };
    const save = (): HTMLButtonElement => q<HTMLButtonElement>('[data-test="group-preset-save"]');

    it('offers what an invitation offers, begins empty, and creates a preset with its name, line and groups', () => {
        mount(null);
        expect([...el().querySelectorAll('[data-app]')].map(a => a.getAttribute('aria-pressed'))).toEqual(['false', 'false']);
        expect(save().disabled, 'no name, no group: nothing to save').toBe(true);

        type('group-preset-name', '  Office staff ');
        expect(save().disabled, 'a name but no group').toBe(true);
        tick('calendar');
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

    it('an older preset that names a level alone is saved with the app it needs', () => {
        mount({ id: 'p9', name: 'Old', description: null, groupIds: ['g-shared'] });
        save().click();

        expect(updateGroupPreset).toHaveBeenCalledWith('p9', { name: 'Old', description: null, groupIds: ['g-shared', 'g-doc'] });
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
        tick('calendar');
        save().click();
        fixture.detectChanges();

        expect(q('[data-test="group-preset-refusal"]').textContent).toContain('Calendar may not be given');
        expect(close).not.toHaveBeenCalled();
    });
});
