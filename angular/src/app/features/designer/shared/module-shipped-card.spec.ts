import { TestBed } from '@angular/core/testing';
import { ModuleShippedCardComponent } from './module-shipped-card.component';

/** The one card a workflow shipped by a module opens on (Dmitry, 2026-12-11): no internal words, the neutral tag. */
describe('ModuleShippedCardComponent', () => {
    function card(inputs: { version?: number | null; hasDraft?: boolean; draftBase?: number | null }) {
        const f = TestBed.createComponent(ModuleShippedCardComponent);
        f.componentRef.setInput('name', 'Content: editorial review & approval');
        for (const [k, v] of Object.entries(inputs)) f.componentRef.setInput(k, v);
        f.detectChanges();
        const el = f.nativeElement as HTMLElement;
        return { f, el, text: (el.textContent ?? '').replace(/\s+/g, ' ').trim() };
    }

    it('with no draft: view the deployed version, or make an editable copy; no internal words', () => {
        const { f, el, text } = card({ version: 4 });
        expect(text).toContain('You can view the deployed version read-only, or make an editable copy to change it.');
        expect(text).toContain('View version 4 (read-only)');
        expect(text).toContain('Make an editable copy');
        for (const word of ['VFS', 'Fork', 'body', 'contributor', 'v4']) expect(text).withContext(word).not.toContain(word);
        expect(el.querySelector('.cms-badge.cms-badge--muted')?.textContent?.trim()).toBe('Shipped by module');
        expect(el.querySelector('.bg-info, .badge')).withContext('no blue badge').toBeNull();

        const copy = jasmine.createSpy('copy');
        const view = jasmine.createSpy('view');
        f.componentInstance.copy.subscribe(copy);
        f.componentInstance.view.subscribe(view);
        el.querySelector<HTMLButtonElement>('[data-choice="copy"]')!.click();
        el.querySelector<HTMLButtonElement>('[data-choice="view"]')!.click();
        expect(copy).toHaveBeenCalledTimes(1);
        expect(view).toHaveBeenCalledOnceWith(4);
    });

    it('with a draft made before: Open draft in place of a second copy', () => {
        const { el, text } = card({ version: 3, hasDraft: true, draftBase: 1 });
        expect(text).toContain('Your editable copy is kept as a draft, made from version 1.');
        expect(el.querySelector('[data-choice="open-draft"]')).not.toBeNull();
        expect(el.querySelector('[data-choice="copy"]')).toBeNull();
    });

    it('with nothing deployed: no View, only the copy', () => {
        const { el, text } = card({ version: null });
        expect(el.querySelector('[data-choice="view"]')).toBeNull();
        expect(text).toContain('Make an editable copy to change it.');
    });
});
