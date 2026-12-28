import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Store } from '@ngxs/store';
import { of } from 'rxjs';
import { PageService } from '../content/page.service';
import { SectionsApiService } from '../sections/sections-api.service';
import { LinkPickerHostComponent } from './link-picker-host.component';
import { LinkPickerRecentService } from './services/link-picker-recent.service';
import type { LinkPickerHostData, LinkPickerHostResult, RecentLink } from './types/link-picker.types';

describe('the label in the link window', () => {
    const open = (data: LinkPickerHostData) => {
        const close = vi.fn<(result: LinkPickerHostResult | null) => void>();
        TestBed.configureTestingModule({
            imports: [LinkPickerHostComponent],
            providers: [
                provideHttpClient(), provideHttpClientTesting(),
                { provide: DIALOG_DATA, useValue: data },
                { provide: DialogRef, useValue: { close } },
                { provide: PageService, useValue: { listPages: () => of([]) } },
                { provide: SectionsApiService, useValue: { getSections: () => of([]) } },
                { provide: Store, useValue: { selectSnapshot: () => null, selectSignal: () => () => null, select: () => of(null) } },
                { provide: LinkPickerRecentService, useValue: { list: () => [], record: vi.fn() } },
            ],
        });
        const fixture = TestBed.createComponent(LinkPickerHostComponent);
        fixture.detectChanges();
        const choose = (defaultLabel: string): void => {
            fixture.componentInstance.currentSelection.set({ type: 'page', identifier: '01959e1a-fb20-7000-8000-00000000000a', defaultLabel });
            fixture.detectChanges();
        };
        return { window: fixture.componentInstance, choose, close };
    };

    it('stays the words selected in the text, whatever page is chosen', () => {
        const { window, choose, close } = open({ initialTab: 'internal', initialConfig: { label: 'prices' } });
        expect(window.configLabel()).toBe('prices');
        choose('price-list');
        expect(window.configLabel()).toBe('prices');
        window.confirm();
        expect(close.mock.calls[0]?.[0]?.label).toBe('prices');
    });

    it('stays the words selected in the text when a link used before is chosen, and is the label of that link without them', () => {
        const used: RecentLink = { type: 'url', identifier: 'https://example.test/old', label: 'Old offer', lastUsedAt: '2026-12-01T10:00:00Z' };
        const withWords = open({ initialTab: 'recent', initialConfig: { label: 'prices' } });
        withWords.window.selectRecent(used);
        TestBed.tick();
        expect(withWords.window.configLabel()).toBe('prices');

        TestBed.resetTestingModule();
        const without = open({ initialTab: 'recent' });
        without.window.selectRecent(used);
        TestBed.tick();
        expect(without.window.configLabel()).toBe('Old offer');
    });

    it('is the name of the page chosen when no words were selected', () => {
        const { window, choose } = open({ initialTab: 'internal' });
        choose('price-list');
        expect(window.configLabel()).toBe('price-list');
        choose('delivery');
        expect(window.configLabel()).toBe('delivery');
    });
});
