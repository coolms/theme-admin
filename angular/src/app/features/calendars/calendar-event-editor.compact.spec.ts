import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { FormsModule } from '@angular/forms';
import { of } from 'rxjs';
import { ErrorHandlerService } from '@coolms/core-angular';
import { CmsAutoGrowDirective, ConfirmDialogService, ToastService } from '@coolms/ui-angular';
import { CalendarEventEditorComponent } from './calendar-event-editor.component';
import { CalendarsApiService } from './calendars-api.service';
import { IdentityApiService } from '../identity/identity-api.service';

/**
 * The event editor stays short: the description starts as one line and grows with its text, and Delete is a text
 * button on the left, away from Save (the one primary action), asking to confirm before anything is deleted.
 */
describe('the event editor, compact', () => {
    let fixture: ComponentFixture<CalendarEventEditorComponent>;
    let confirm: { open: ReturnType<typeof vi.fn> };
    let deleteItem: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        confirm = { open: vi.fn(() => of(false)) };
        deleteItem = vi.fn(() => of(null));
        TestBed.configureTestingModule({
            imports: [CalendarEventEditorComponent],
            providers: [
                { provide: DIALOG_DATA, useValue: {
                    mode: 'edit', calendarId: 'c1', calendarTz: 'Europe/Berlin', canEdit: true,
                    item: { id: 'i1', version: 3, title: 'Review', start: '2026-11-09T10:00:00', end: '2026-11-09T11:00:00', allDay: false, status: 'confirmed' },
                } },
                { provide: DialogRef, useValue: { close: vi.fn() } },
                { provide: Dialog, useValue: { open: vi.fn() } },
                { provide: CalendarsApiService, useValue: { deleteCalendarItem: deleteItem } },
                { provide: IdentityApiService, useValue: { getMe: () => of({}) } },
                { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn() } },
                { provide: ErrorHandlerService, useValue: { humanize: () => 'refused' } },
                { provide: ConfirmDialogService, useValue: confirm },
            ],
        });
        // The range picker and the modal frame are not under test here; the auto-grow directive is.
        TestBed.overrideComponent(CalendarEventEditorComponent, {
            set: { imports: [CmsAutoGrowDirective, FormsModule], schemas: [NO_ERRORS_SCHEMA] },
        });
        fixture = TestBed.createComponent(CalendarEventEditorComponent);
        fixture.detectChanges();
    });

    const q = (t: string): HTMLElement | null => (fixture.nativeElement as HTMLElement).querySelector(`[data-test="${t}"]`);

    it('the description starts as one line and grows with its text', () => {
        const area = q('event-description') as HTMLTextAreaElement;
        expect(area.hasAttribute('cmsautogrow')).toBe(true);
        expect(area.getAttribute('rows')).toBe('1');
    });

    it('Delete is a text button, not a filled one, and never the primary action', () => {
        const del = q('event-delete') as HTMLButtonElement;
        expect(del.classList.contains('cms-btn-link')).toBe(true);
        expect(del.classList.contains('cms-btn-danger')).toBe(false);
        expect(del.classList.contains('cms-btn-primary')).toBe(false);
    });

    it('Delete asks to confirm first, and declined, nothing is deleted', () => {
        (q('event-delete') as HTMLButtonElement).click();
        expect(confirm.open).toHaveBeenCalled();
        expect(deleteItem).not.toHaveBeenCalled();
    });
});
