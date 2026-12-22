import { NO_ERRORS_SCHEMA, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { ErrorHandlerService } from '@coolms/core-angular';
import { ConfirmDialogService, DateTimeFormatService, PageTitleService, ToastService } from '@coolms/ui-angular';
import { of } from 'rxjs';
import { REFUSED_ADDRESSES } from '../../../testing/refused-addresses';
import { LeadDetailComponent } from './lead-detail.page';
import { type LeadDto, LeadsService } from './leads.service';

/** A lead's source is the address of the page its form was sent from, as whoever sent it says. */
describe('LeadDetailComponent -- the source', () => {
    async function render(source: string | null): Promise<HTMLElement> {
        const lead = {
            id: 'l-1', formId: 'contact', channel: 'web_form', name: 'S. Taylor', email: 's.taylor@example.test', message: 'Hello',
            source, status: 'new', createdAt: '2026-12-22T10:00:00+00:00', handledAt: null,
        } as unknown as LeadDto;
        TestBed.configureTestingModule({
            imports: [LeadDetailComponent],
            providers: [
                { provide: LeadsService, useValue: { get: () => of(lead) } },
                { provide: Router, useValue: { navigate: () => Promise.resolve(true) } },
                { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: 'l-1' })) } },
                { provide: ErrorHandlerService, useValue: { humanize: () => 'failed' } },
                { provide: PageTitleService, useValue: { set: () => undefined, title: signal('') } },
                { provide: ToastService, useValue: {} },
                { provide: ConfirmDialogService, useValue: {} },
                { provide: DateTimeFormatService, useValue: { dateTime: () => 'WHEN' } },
            ],
        });
        TestBed.overrideComponent(LeadDetailComponent, { set: { imports: [], schemas: [NO_ERRORS_SCHEMA] } });
        const fixture: ComponentFixture<LeadDetailComponent> = TestBed.createComponent(LeadDetailComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        const label = [...(fixture.nativeElement as HTMLElement).querySelectorAll('dt')].find(dt => dt.textContent === 'Source');

        return label?.nextElementSibling as HTMLElement;
    }

    it('is a link to a web page', async () => {
        const shown = await render('https://example.test/contact');
        expect(shown.querySelector('a')?.getAttribute('href')).toBe('https://example.test/contact');
        expect(shown.textContent).toBe('https://example.test/contact');
    });

    it.each([...REFUSED_ADDRESSES, ['a path', '/contact'], ['words', 'the leaflet']] as [string, string][])('reads as text: %s', async (_name, address) => {
        const shown = await render(address);
        expect(shown.querySelector('a')).toBeNull();
        expect(shown.textContent).toBe(address);
    });
});
