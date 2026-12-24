import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { ErrorHandlerService } from '@coolms/core-angular';
import { ConfirmDialogService, PageTitleService, ToastService, UnsavedChangesService } from '@coolms/ui-angular';
import { TranslationDetailComponent } from './translation-detail.component';
import { TranslationsApiService } from './translations-api.service';

/** Translations typed and not saved are asked about before the page is left or read again. */
describe('TranslationDetailComponent -- typed translations are not dropped without asking', () => {
    const CATALOGUE = {
        id: 'messages.en', domain: 'messages', locale: 'en', hasOverride: false, entryCount: 1, overrideCount: 0,
        entries: [{ key: 'hello', baseline: 'Hello', override: null }],
    };
    let reads: number;

    function aPage(): TranslationDetailComponent {
        reads = 0;
        const getTranslationCatalogue = () => {
            reads++;
            return of(CATALOGUE);
        };
        TestBed.configureTestingModule({
            imports: [TranslationDetailComponent],
            providers: [
                { provide: TranslationsApiService, useValue: { getTranslationCatalogue } },
                { provide: ActivatedRoute, useValue: { snapshot: { paramMap: new Map([['id', CATALOGUE.id]]) } } },
                { provide: Router, useValue: {} },
                { provide: ErrorHandlerService, useValue: {} },
                { provide: ToastService, useValue: {} },
                { provide: ConfirmDialogService, useValue: {} },
                { provide: PageTitleService, useValue: { set: () => undefined } },
            ],
        });
        TestBed.overrideComponent(TranslationDetailComponent, { set: { imports: [], template: '' } });
        const fixture = TestBed.createComponent(TranslationDetailComponent);
        fixture.detectChanges();
        return fixture.componentInstance;
    }

    function type(page: TranslationDetailComponent, words: string): void {
        const row = page.rows()[0];
        row.override = words;
        page.onRowChange(row);
    }

    it('says it holds unsaved rows for as long as it does, and no longer once it is gone', () => {
        const page = aPage();
        const unsaved = TestBed.inject(UnsavedChangesService);
        expect(unsaved.anyDirty()).toBe(false);

        type(page, 'Hi');
        expect(unsaved.anyDirty()).toBe(true);

        TestBed.resetTestingModule();
        expect(unsaved.anyDirty()).toBe(false);
    });

    it.each([[false, 1, 'Hi'], [true, 2, '']])('Reload asks first; agreed: %s', async (agreed, times, left) => {
        const page = aPage();
        type(page, 'Hi');
        const asked = vi.spyOn(TestBed.inject(UnsavedChangesService), 'mayLeave').mockResolvedValue(agreed);

        page.onToolbarAction('reload');
        await Promise.resolve();
        await Promise.resolve();

        expect(asked).toHaveBeenCalledOnce();
        expect(reads).toBe(times);
        expect(page.rows()[0].override).toBe(left);
    });
});
