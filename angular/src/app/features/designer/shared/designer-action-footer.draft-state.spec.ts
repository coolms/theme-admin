import { TestBed } from '@angular/core/testing';
import { DateTimeFormatService } from '@coolms/ui-angular';
import { DesignerActionFooterComponent } from './designer-action-footer.component';
import type { DefinitionCatalogDto } from '../../definitions/definitions.types';

/**
 * The footer says where the draft stands as the catalog serves it (the product owner, 2026-12-01): from the version
 * the draft was based on, never from dates, with the deployed version and its date.
 */
describe('DesignerActionFooterComponent -- the draft state line', () => {
    // The deploy date as the person's own format would write it: stood in, as the format is not what is asked here.
    const at = (iso: string | null | undefined): string => (iso ? `at ${iso.slice(0, 10)}` : '');
    beforeEach(() => TestBed.configureTestingModule({
        providers: [{ provide: DateTimeFormatService, useValue: { auto: at, time: at, date: at, datetime: at, row: at } }],
    }));

    function footerFor(row: DefinitionCatalogDto | null, deployedVersion: number | null = null): HTMLElement {
        const fixture = TestBed.createComponent(DesignerActionFooterComponent);
        fixture.componentRef.setInput('catalogRow', row);
        fixture.componentRef.setInput('deployedVersion', deployedVersion);
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }
    const line = (el: HTMLElement): string | null =>
        el.querySelector('[data-part="draft-state"]')?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
    const AT = '2026-11-30T10:00:00+00:00';

    it('changes not deployed: says so, with the deployed version and its date', () => {
        const text = line(footerFor({ draftState: 'changes_not_deployed', latestVersion: 3, deployedAt: AT, draftBaseVersion: 3 }));
        expect(text).toBe('Changes not deployed, version 3 deployed at 2026-11-30');
    });

    it('an older draft: names the version it came from and the one deployed', () => {
        const text = line(footerFor({ draftState: 'older_draft', latestVersion: 3, deployedAt: AT, draftBaseVersion: 2 }));
        expect(text).toBe('Older draft (from version 2), version 3 deployed at 2026-11-30');
    });

    it('an older draft whose base is not recorded yet leaves the base out', () => {
        const text = line(footerFor({ draftState: 'older_draft', latestVersion: 3, deployedAt: AT, draftBaseVersion: null }));
        expect(text).toMatch(/^Older draft, version 3 deployed/);
    });

    it('no draft: the deployed version and its date', () => {
        expect(line(footerFor({ draftState: 'none', latestVersion: 4, deployedAt: AT }))).toBe('Version 4 deployed at 2026-11-30');
    });

    it('never deployed, with a draft: changes not deployed, and no version', () => {
        expect(line(footerFor({ draftState: 'changes_not_deployed', latestVersion: null, deployedAt: null }))).toBe('Changes not deployed');
    });

    it('no catalog row: the plain deployed badge, as before', () => {
        const el = footerFor(null, 2);
        expect(line(el)).toBeNull();
        expect(el.textContent).toContain('Deployed v2');
    });

    it('a deployed version shown read only says Deployed and its date, and closes with Close', () => {
        const fixture = TestBed.createComponent(DesignerActionFooterComponent);
        fixture.componentRef.setInput('savedAt', AT);
        fixture.componentRef.setInput('savedLabel', 'Deployed');
        fixture.componentRef.setInput('cancelLabel', 'Close');
        fixture.componentRef.setInput('showCancel', true);
        fixture.componentRef.setInput('showSave', false);
        fixture.componentRef.setInput('showDeploy', false);
        fixture.detectChanges();
        const el = fixture.nativeElement as HTMLElement;
        expect(el.querySelector('.designer-action-footer__saved')?.textContent?.trim()).toBe('Deployed at 2026-11-30');
        expect([...el.querySelectorAll('button')].map((b) => (b.textContent ?? '').trim())).toEqual(['Close']);
    });

    it('the control: a draft still says Saved, and Cancel', () => {
        const fixture = TestBed.createComponent(DesignerActionFooterComponent);
        fixture.componentRef.setInput('savedAt', AT);
        fixture.componentRef.setInput('showCancel', true);
        fixture.detectChanges();
        const el = fixture.nativeElement as HTMLElement;
        expect(el.querySelector('.designer-action-footer__saved')?.textContent?.trim()).toBe('Saved at 2026-11-30');
        expect([...el.querySelectorAll('button')].map((b) => (b.textContent ?? '').trim())).toContain('Cancel');
    });
});
