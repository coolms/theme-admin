import { vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { WidgetPickerDialogComponent, type PickableWidget } from './widget-picker.dialog';

/** The widget picker over eight widgets: its list in a box of its own with a search; a group with no match goes. */
describe('WidgetPickerDialogComponent -- a long list', () => {
    function open(widgets: PickableWidget[]) {
        TestBed.configureTestingModule({
            imports: [WidgetPickerDialogComponent],
            providers: [
                { provide: DIALOG_DATA, useValue: { widgets } },
                { provide: DialogRef, useValue: { close: vi.fn() } },
            ],
        });
        const fixture = TestBed.createComponent(WidgetPickerDialogComponent);
        fixture.detectChanges();

        return fixture;
    }

    const widget = (id: string, label: string, group: string): PickableWidget => ({ id, label, icon: 'bi-square', group });

    it('up to eight widgets, no search', () => {
        const fixture = open([widget('a.one', 'Visits', 'Analytics'), widget('m.two', 'Inbox', 'Mail')]);
        expect((fixture.nativeElement as HTMLElement).querySelector('[data-part="list-search"]')).toBeNull();
    });

    it('over eight, a search that keeps the matching widgets and the groups that still have one', () => {
        const widgets = [
            ...Array.from({ length: 6 }, (_, i) => widget(`analytics.w${i}`, `Visits ${i}`, 'Analytics')),
            ...Array.from({ length: 5 }, (_, i) => widget(`mail.w${i}`, `Inbox ${i}`, 'Mail')),
        ];
        const fixture = open(widgets);
        const root = fixture.nativeElement as HTMLElement;
        const search = root.querySelector('[data-part="list-search"]') as HTMLInputElement;
        expect(search.getAttribute('aria-label')).toBe('Find a widget');

        search.value = 'inbox';
        search.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect(Array.from(root.querySelectorAll('.picker__group')).map(g => g.textContent!.trim())).toEqual(['Mail']);
        expect(root.querySelectorAll('.picker__item').length).toBe(5);

        search.value = 'nothing like it';
        search.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect(root.textContent).toContain('No widget matches.');
    });
});
