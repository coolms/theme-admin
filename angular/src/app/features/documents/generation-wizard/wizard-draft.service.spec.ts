import { vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { Store } from '@ngxs/store';
import { AuthState } from '@coolms/core-angular';

import {
    WizardDraft,
    WizardDraftInput,
    WizardDraftService,
} from './wizard-draft.service';

/**
 *-2.6a -- behaviour spec for WizardDraftService.
 *
 * Coverage:
 *   1. save() round-trips through localStorage.
 *   2. maybeRestore() invokes `apply` only after `confirmFn` true.
 *   3. maybeRestore() with declined confirm clears the draft.
 *   4. version mismatch silently discards the draft.
 *   5. TTL-exceeded draft is silently discarded.
 *   6. Corrupt JSON is silently discarded.
 *   7. clear() removes the entry.
 */

const TEMPLATE_ID = 'abc-123';
/** The draft is the signed-in person's: its key names them as well as the template. */
const KEY = `wizard-draft-u-ada-${TEMPLATE_ID}`;
const sampleInput = (): WizardDraftInput => ({
    currentStepId: 'audience',
    mode: 'filter',
    recipientsRql: 'filter=isActive eq true',
    recipientsCount: 12,
    audience: { org: 'org-uuid-1' },
    plainVariables: { topic: 'X' },
    outputBasePath: '/docs/out',
    filenamePattern: '{{name}}.docx',
});

describe('WizardDraftService', () => {
    let service: WizardDraftService;
    /** Who is signed in, as the store says. */
    let me: { id: string } | null = { id: 'u-ada' };

    beforeEach(() => {
        me = { id: 'u-ada' };
        TestBed.configureTestingModule({
            providers: [
                WizardDraftService,
                { provide: Store, useValue: { selectSnapshot: (sel: unknown) => (sel === AuthState.currentUser ? me : null) } },
            ],
        });
        service = TestBed.inject(WizardDraftService);
        localStorage.clear();
    });

    afterEach(() => localStorage.clear());

 it('round-trips a saved draft through localStorage', () => {
        service.save(TEMPLATE_ID, sampleInput());
        const raw = localStorage.getItem(KEY);
        expect(raw).not.toBeNull();
        const parsed = JSON.parse(raw!) as WizardDraft;
 // Asserted as a literal on purpose: when the draft shape changes and
 // `VERSION` is bumped, this fails and makes whoever bumped it decide
 // what happens to drafts already sitting in users' localStorage.
        expect(parsed.version).toBe(3);
        expect(parsed.templateId).toBe(TEMPLATE_ID);
        expect(parsed.mode).toBe('filter');
        expect(parsed.outputBasePath).toBe('/docs/out');
        expect(parsed.recipientsRql).toBe('filter=isActive eq true');
        expect(parsed.recipientsCount).toBe(12);
        expect(parsed.audience).toEqual({ org: 'org-uuid-1' });
    });

 it('invokes apply on restore when confirm returns true', () => {
        service.save(TEMPLATE_ID, sampleInput());
        let applied: WizardDraft | null = null;
        service.maybeRestore(TEMPLATE_ID, (d) => (applied = d), () => true);
        expect(applied).not.toBeNull();
        expect(applied!.mode).toBe('filter');
    });

 it('clears the draft and skips apply when confirm returns false', () => {
        service.save(TEMPLATE_ID, sampleInput());
        let called = false;
        service.maybeRestore(TEMPLATE_ID, () => (called = true), () => false);
        expect(called).toBe(false);
        expect(localStorage.getItem(KEY)).toBeNull();
    });

 // 2 held a folder the wizard filled in by itself, which nobody can tell from a chosen one.
 it.each([2, 99])('discards a draft of version %i', (version) => {
        localStorage.setItem(
            KEY,
            JSON.stringify({ ...sampleInput(), version, timestamp: Date.now(), templateId: TEMPLATE_ID }),
        );
        let called = false;
        service.maybeRestore(TEMPLATE_ID, () => (called = true), () => true);
        expect(called).toBe(false);
        expect(localStorage.getItem(KEY)).toBeNull();
    });

 it('discards a draft whose timestamp is older than TTL', () => {
        const ancient = Date.now() - 48 * 60 * 60 * 1000; // 48h ago
        localStorage.setItem(
            KEY,
 // `version` MUST be the current one. `maybeRestore` checks the
 // version before the timestamp, so seeding a stale version here
 // (this line said `1` until the suite was first actually run)
 // discards the draft on the version branch and never exercises
 // the TTL branch this test is named for.
            JSON.stringify({ ...sampleInput(), version: 3, timestamp: ancient, templateId: TEMPLATE_ID }),
        );
        let called = false;
        service.maybeRestore(TEMPLATE_ID, () => (called = true), () => true);
        expect(called).toBe(false);
        expect(localStorage.getItem(KEY)).toBeNull();
    });

 it('discards corrupt JSON without throwing', () => {
        localStorage.setItem(KEY, '{not json');
        let called = false;
        expect(() =>
            service.maybeRestore(TEMPLATE_ID, () => (called = true), () => true),
        ).not.toThrow();
        expect(called).toBe(false);
        expect(localStorage.getItem(KEY)).toBeNull();
    });

 it('clear() removes the entry', () => {
        service.save(TEMPLATE_ID, sampleInput());
        service.clear(TEMPLATE_ID);
        expect(localStorage.getItem(KEY)).toBeNull();
    });

    it("never offers one person's draft to another: a draft holds the names of what was chosen", () => {
        service.save(TEMPLATE_ID, { ...sampleInput(), audienceLabels: { 'org-uuid-1': 'Larkwell Meridian Ltd' } });
        me = { id: 'u-grace' };
        const apply = vi.fn();
        service.maybeRestore(TEMPLATE_ID, apply, () => true);
        expect(apply).not.toHaveBeenCalled();
        expect(localStorage.getItem(KEY), 'the first person\'s draft is still theirs').not.toBeNull();
    });

    it('removes a draft saved before drafts were kept per person, and never offers it', () => {
        localStorage.setItem(`wizard-draft-${TEMPLATE_ID}`, JSON.stringify({ version: 2, timestamp: Date.now(), templateId: TEMPLATE_ID, ...sampleInput() }));
        const apply = vi.fn();
        service.maybeRestore(TEMPLATE_ID, apply, () => true);
        expect(apply).not.toHaveBeenCalled();
        expect(localStorage.getItem(`wizard-draft-${TEMPLATE_ID}`)).toBeNull();
    });

    it('keeps no draft while no one is signed in', () => {
        me = null;
        service.save(TEMPLATE_ID, sampleInput());
        // Its own keys only: the browser the suite runs in is shared, and another spec's late write may land in between.
        const drafts = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter((k) => k?.startsWith('wizard-draft'));
        expect(drafts).toEqual([]);
    });
});
