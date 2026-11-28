import { TestBed } from '@angular/core/testing';

import { CmsWizardReviewStepComponent } from './review-step.component';

/** Review says who a document is for in plain words: for oneself alone, "For: You" and nothing said twice. */
describe('CmsWizardReviewStepComponent: who it is for', () => {
    function render(audience: Record<string, string>, selfPaths: string[]): string {
        const fixture = TestBed.createComponent(CmsWizardReviewStepComponent);
        fixture.componentRef.setInput('audience', audience);
        fixture.componentRef.setInput('selfPaths', selfPaths);
        fixture.detectChanges();

        // Each term and its value, as a reader takes them in turn.
        return Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('dt, dd')).map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim()).join(' ');
    }

    it('for oneself alone: "For: You", and the person is not listed again', () => {
        const text = render({ recipient: 'u-me' }, ['recipient']);
        expect(text).toContain('For You');
        expect(text).not.toContain('Who and what it is about');
        expect(text).not.toContain('u-me');
    });

    it('with someone or something chosen: the mode, and what was chosen under a plain label', () => {
        const text = render({ '@invoice': 'inv-7' }, []);
        expect(text).not.toContain('For You');
        expect(text).toContain('Who and what it is about');
        expect(text).toContain('Invoice: inv-7');
    });
});
