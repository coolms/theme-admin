import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { ToastService } from '@coolms/ui-angular';
import { CmsDocumentGenerationWizardComponent } from './cms-document-generation-wizard.component';
import { DocumentsApiService } from '../documents-api.service';
import { DocumentRecipientAccess } from '../document-recipient-access.service';
import { FilterAudienceEntity } from './filter-audience-entity';
import { WizardDraftService, type WizardDraft } from './wizard-draft.service';
import type { CreateDocumentGenerationPayload } from '../documents.types';
import type { DocumentTemplate } from '../shared/document-explorer.types';
import { Store } from '@ngxs/store';
import { AuthState } from '@coolms/core-angular';

/**
 * A generation sends only the values at a path the template's author switched on as "Filled by the caller". The
 * server refuses the whole request for any other (400), so a draft saved before the author switched a variable off
 * must not carry its value along.
 */
describe('CmsDocumentGenerationWizardComponent -- what a generation sends', () => {
    const template = {
        id: 't1',
        contextSchema: {
            variables: [
                { path: 'customer.name', filters: [], loopAlias: null, callerFillable: true },
                { path: 'customer.email', filters: [], loopAlias: null },
                { path: 'metadata.generatedAt', filters: [], loopAlias: null, callerFillable: true },
            ],
        },
    } as unknown as DocumentTemplate;

    const draft: WizardDraft = {
        version: 3,
        timestamp: Date.now(),
        templateId: 't1',
        currentStepId: 'review',
        mode: 'single',
        recipientsRql: '',
        recipientsCount: null,
        audience: {},
        plainVariables: {
            customer: { name: 'Ada', email: 'ada@example.test' },
            metadata: { generatedAt: '2001-01-01' },
        },
        outputBasePath: '/docs/',
        filenamePattern: 'letter.docx',
    };

    it('sends only the switched-on values from a restored draft, a server-filled root never', async () => {
        const sent: CreateDocumentGenerationPayload[] = [];
        TestBed.configureTestingModule({
            providers: [
                { provide: DIALOG_DATA, useValue: { template } },
                { provide: DialogRef, useValue: { close: () => undefined } },
                // This person may choose recipients: the wizard offers the filter.
                { provide: DocumentRecipientAccess, useValue: { choice: () => 'others', load: (): void => undefined } },
                {
                    provide: DocumentsApiService,
                    useValue: {
                        // The wizard asks once whether this person may choose recipients: here, yes.
                        searchDocumentRecipients: () => of([]),
                        previewFileName: () => of({ resolved: 'letter.docx' }),
                        createDocumentGeneration: (payload: CreateDocumentGenerationPayload) => {
                            sent.push(payload);
                            return of({ id: 'g1' });
                        },
                    },
                },
                { provide: ToastService, useValue: { success: () => undefined, error: () => undefined } },
                {
                    provide: WizardDraftService,
                    useValue: {
                        maybeRestore: (_id: string, apply: (d: WizardDraft) => void) => apply(draft),
                        save: () => undefined,
                        clear: () => undefined,
                    },
                },
                { provide: Store, useValue: { selectSnapshot: (sel: unknown) => (sel === AuthState.currentUser ? { id: 'u-me' } : null) } },
                { provide: FilterAudienceEntity, useValue: { matches: () => false, value: () => '' } },
            ],
        });
        const wizard = TestBed.createComponent(CmsDocumentGenerationWizardComponent).componentInstance;

        wizard.ngOnInit();
        await wizard.onSubmit();

        expect(sent.map(payload => payload.plainVariables)).toEqual([{ customer: { name: 'Ada' } }]);
    });
});

/** The wizard's subtitle names the template: its own name, or its id when it was never named. */
describe('CmsDocumentGenerationWizardComponent -- the template it names', () => {
    function subtitle(name: string, slug: string): string {
        TestBed.configureTestingModule({
            providers: [
                { provide: DIALOG_DATA, useValue: { template: { id: 't1', name, slug, contextSchema: { variables: [] } } as unknown as DocumentTemplate } },
                { provide: DialogRef, useValue: { close: () => undefined } },
                // The wizard asks once whether this person may choose recipients: here, yes.
                // This person may choose recipients: the wizard offers the filter.
                { provide: DocumentRecipientAccess, useValue: { choice: () => 'others', load: (): void => undefined } },
                { provide: DocumentsApiService, useValue: { createDocumentGeneration: () => of({ id: 'g1' }), searchDocumentRecipients: () => of([]), previewFileName: () => of({ resolved: 'a.docx' }) } },
                { provide: ToastService, useValue: { success: () => undefined, error: () => undefined } },
                { provide: WizardDraftService, useValue: { maybeRestore: () => undefined, save: () => undefined, clear: () => undefined } },
                { provide: Store, useValue: { selectSnapshot: (sel: unknown) => (sel === AuthState.currentUser ? { id: 'u-me' } : null) } },
                { provide: FilterAudienceEntity, useValue: { matches: () => false, value: () => '' } },
            ],
        });
        const fixture = TestBed.createComponent(CmsDocumentGenerationWizardComponent);
        fixture.detectChanges();
        const sub = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('[data-test="template-name"]');
        return sub ? sub.textContent!.replace(/\s+/g, ' ').trim() + (sub.querySelector('code') ? ' [code]' : '') : '';
    }

    it('shows the template\'s name, in plain text, when it has one', () => {
        expect(subtitle('Welcome letter', 'welcome-letter')).toBe('Welcome letter');
    });

    it('shows the id when the template was never named (its name is its id)', () => {
        expect(subtitle('table-verify-1800', 'table-verify-1800')).toBe('Template table-verify-1800 [code]');
    });
});

/** Only what a person can do is shown: a step with one choice, or nothing to choose, does not exist. */
describe('CmsDocumentGenerationWizardComponent -- the steps a person sees', () => {
    const PERSON = 'Acme\\Entity\\Person';
    function open(choice: 'self' | 'others' | 'unknown', variables: unknown[]) {
        TestBed.configureTestingModule({
            providers: [
                { provide: DIALOG_DATA, useValue: { template: { id: 't1', name: 'Welcome letter', slug: 'welcome-letter', contextSchema: { variables } } as unknown as DocumentTemplate } },
                { provide: DialogRef, useValue: { close: () => undefined } },
                { provide: DocumentRecipientAccess, useValue: { choice: () => choice, load: (): void => undefined } },
                { provide: DocumentsApiService, useValue: { createDocumentGeneration: () => of({ id: 'g1' }), searchDocumentRecipients: () => of([]), previewFileName: () => of({ resolved: 'a.docx' }) } },
                { provide: ToastService, useValue: { success: () => undefined, error: () => undefined } },
                { provide: WizardDraftService, useValue: { maybeRestore: () => undefined, save: () => undefined, clear: () => undefined } },
                { provide: Store, useValue: { selectSnapshot: (sel: unknown) => (sel === AuthState.currentUser ? { id: 'u-me' } : null) } },
                { provide: FilterAudienceEntity, useValue: { matches: (t: string | null | undefined) => t === PERSON, value: () => PERSON } },
            ],
        });
        const fixture = TestBed.createComponent(CmsDocumentGenerationWizardComponent);
        fixture.detectChanges();
        TestBed.tick();
        fixture.detectChanges();
        const wizard = fixture.componentInstance as unknown as {
            steps: () => readonly { id: string; hidden?: boolean }[];
            currentStepId: () => string;
            audience: () => Record<string, string>;
        };
        const shown = wizard.steps().filter((step) => !step.hidden).map((step) => step.id);
        return { fixture, wizard, shown };
    }
    const person = { path: 'recipient', filters: [], loopAlias: null, entityType: PERSON };

    it('for one who may not choose others: no Mode step, no Audience step with nothing else to choose, the document theirs', () => {
        const { wizard, shown } = open('self', [person]);
        expect(shown).toEqual(['output', 'review']);
        expect(wizard.currentStepId(), 'opens on the first step there is').toBe('output');
        expect(wizard.audience()).toEqual({ recipient: 'u-me' });
    });

    it('for one who may not choose others: the Audience step stays while something else is theirs to fill', () => {
        const { shown } = open('self', [person, { path: 'note', filters: [], loopAlias: null, callerFillable: true }]);
        expect(shown).toEqual(['audience', 'output', 'review']);
    });

    it('before the server says who may be chosen: Mode holds the first place, waiting, and no one is moved past it', () => {
        const { wizard, shown, fixture } = open('unknown', [person]);
        expect(shown[0]).toBe('mode');
        expect(wizard.currentStepId()).toBe('mode');
        expect((fixture.nativeElement as HTMLElement).querySelector('cms-loader'), 'the step says it is loading').not.toBeNull();
        const mode = wizard.steps().find((step) => step.id === 'mode') as unknown as { canProceed: () => boolean };
        expect(mode.canProceed(), 'Next waits for the answer').toBe(false);
    });

    it('for one who may choose: Mode where the template has a person, none where it has not', () => {
        expect(open('others', [person]).shown).toEqual(['mode', 'audience', 'output', 'review']);
        TestBed.resetTestingModule();
        expect(open('others', [{ path: 'order.total', filters: [], loopAlias: null }]).shown).toEqual(['output', 'review']);
    });
});

/**
 * The name a generated document gets is the server's rule (the template name, the recipient's for a filtered audience,
 * the date) unless the person typed one: the wizard shows the name the server resolves, goes on with no name typed,
 * and sends a pattern only when one was typed.
 */
describe('CmsDocumentGenerationWizardComponent -- the name a document gets', () => {
    const template = { id: 't1', name: 'Welcome letter', contextSchema: { variables: [] } } as unknown as DocumentTemplate;

    function build(typed: string): { wizard: CmsDocumentGenerationWizardComponent; previews: string[]; sent: CreateDocumentGenerationPayload[] } {
        const previews: string[] = [];
        const sent: CreateDocumentGenerationPayload[] = [];
        const draft: WizardDraft = {
            version: 3, timestamp: Date.now(), templateId: 't1', currentStepId: 'review', mode: 'single', recipientsRql: '',
            recipientsCount: null, audience: {}, plainVariables: {}, outputBasePath: '/docs/', filenamePattern: typed,
        };
        TestBed.configureTestingModule({
            providers: [
                { provide: DIALOG_DATA, useValue: { template } },
                { provide: DialogRef, useValue: { close: () => undefined } },
                { provide: DocumentRecipientAccess, useValue: { choice: () => 'others', load: (): void => undefined } },
                {
                    provide: DocumentsApiService,
                    useValue: {
                        searchDocumentRecipients: () => of([]),
                        previewFileName: (_id: string, pattern: string) => {
                            previews.push(pattern);
                            return of({ resolved: pattern === '' ? 'welcome-letter-2026-12-14.docx' : 'typed-2026-12-14.docx' });
                        },
                        createDocumentGeneration: (payload: CreateDocumentGenerationPayload) => { sent.push(payload); return of({ id: 'g1' }); },
                    },
                },
                { provide: ToastService, useValue: { success: () => undefined, error: () => undefined } },
                {
                    provide: WizardDraftService,
                    useValue: { maybeRestore: (_id: string, apply: (d: WizardDraft) => void) => apply(draft), save: () => undefined, clear: () => undefined },
                },
                { provide: Store, useValue: { selectSnapshot: (sel: unknown) => (sel === AuthState.currentUser ? { id: 'u-me' } : null) } },
                { provide: FilterAudienceEntity, useValue: { matches: () => false, value: () => '' } },
            ],
        });
        const fixture = TestBed.createComponent(CmsDocumentGenerationWizardComponent);
        fixture.componentInstance.ngOnInit();
        fixture.detectChanges();
        return { wizard: fixture.componentInstance, previews, sent };
    }
    const shown = (wizard: CmsDocumentGenerationWizardComponent): string | null =>
        (wizard as unknown as { fileName: () => string | null }).fileName();

    it('asks the server for its rule\'s name, goes on with no name typed, and sends none', async () => {
        const { wizard, previews, sent } = build('');
        await vi.waitFor(() => expect(previews).toEqual(['']));
        expect(shown(wizard)).toBe('welcome-letter-2026-12-14.docx');
        await wizard.onSubmit();
        expect(sent.length).toBe(1);
        expect(sent[0]).not.toHaveProperty('filenamePattern');
    });

    it('sends a typed name, and shows how the server resolves it', async () => {
        const { wizard, previews, sent } = build('typed-{var:date}.docx');
        await vi.waitFor(() => expect(previews).toEqual(['typed-{var:date}.docx']));
        expect(shown(wizard)).toBe('typed-2026-12-14.docx');
        await wizard.onSubmit();
        expect(sent[0].filenamePattern).toBe('typed-{var:date}.docx');
    });
});

/** A folder is sent only when a person chose one: with none the server puts the document beside its template. */
describe('CmsDocumentGenerationWizardComponent -- the folder a document goes to', () => {
    const template = { id: 't1', name: 'Welcome letter', contextSchema: { variables: [{ path: '@user', entityType: 'User' }] } } as unknown as DocumentTemplate;

    function build(folder?: string, draft?: WizardDraft): {
        el: HTMLElement;
        settle: () => void;
        send: () => Promise<CreateDocumentGenerationPayload>;
        next: () => HTMLButtonElement;
    } {
        const sent: CreateDocumentGenerationPayload[] = [];
        TestBed.configureTestingModule({
            providers: [
                { provide: DIALOG_DATA, useValue: { template, folder } },
                { provide: DialogRef, useValue: { close: () => undefined } },
                { provide: DocumentRecipientAccess, useValue: { choice: () => 'others', load: (): void => undefined } },
                {
                    provide: DocumentsApiService,
                    useValue: {
                        searchDocumentRecipients: () => of([]),
                        previewFileName: () => of({ resolved: 'letter.docx' }),
                        createDocumentGeneration: (payload: CreateDocumentGenerationPayload) => { sent.push(payload); return of({ id: 'g1' }); },
                    },
                },
                { provide: ToastService, useValue: { success: () => undefined, error: () => undefined } },
                {
                    provide: WizardDraftService,
                    useValue: {
                        maybeRestore: (_id: string, apply: (d: WizardDraft) => void) => { if (draft) apply(draft); },
                        save: () => undefined, clear: () => undefined,
                    },
                },
                { provide: Store, useValue: { selectSnapshot: (sel: unknown) => (sel === AuthState.currentUser ? { id: 'u-me' } : null) } },
                { provide: FilterAudienceEntity, useValue: { matches: (type?: string) => type === 'User', value: () => 'User' } },
            ],
        });
        const fixture = TestBed.createComponent(CmsDocumentGenerationWizardComponent);
        const wizard = fixture.componentInstance;
        const el = fixture.nativeElement as HTMLElement;
        const settle = (): void => { fixture.detectChanges(); TestBed.tick(); fixture.detectChanges(); };
        wizard.onStepChange('output');
        settle();

        return {
            el,
            settle,
            send: async () => { await wizard.onSubmit(); return sent[0]; },
            next: () => [...el.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.trim() === 'Next')!,
        };
    }
    const chosen = (el: HTMLElement): string | undefined =>
        [...el.querySelectorAll<HTMLInputElement>('input[name="cms-output-location"]')].find((radio) => radio.checked)?.value;
    const choose = (el: HTMLElement, value: string): void =>
        el.querySelector<HTMLInputElement>(`input[name="cms-output-location"][value="${value}"]`)!.click();

    it('stands on "Beside the template", lets the person go on, and sends no folder', async () => {
        const { el, next, send } = build();
        expect(chosen(el)).toBe('beside');
        expect(next().disabled).toBe(false);
        expect(await send()).not.toHaveProperty('outputBasePath');
    });

    it('says in the review where a document with no chosen folder goes', () => {
        const { el, next, settle } = build();
        next().click();
        settle();
        expect(el.querySelector('[data-test="review-folder"]')?.textContent).toContain('Beside the template');
    });

    it('sends the shared folder once it is chosen, and none again after going back', async () => {
        const { el, settle, send } = build();
        choose(el, 'shared');
        settle();
        expect(chosen(el)).toBe('shared');
        choose(el, 'beside');
        settle();
        expect(chosen(el)).toBe('beside');
        choose(el, 'shared');
        settle();
        expect((await send()).outputBasePath).toBe('/docs/');
    });

    it('waits for a custom path that is not typed yet, and stays on it', () => {
        const { el, next, settle } = build();
        choose(el, 'custom');
        settle();
        expect(chosen(el)).toBe('custom');
        expect(next().disabled).toBe(true);
    });

    it('keeps the folder it was opened in as the chosen one', async () => {
        const { el, send } = build('/docs/letters');
        expect(chosen(el)).toBe('custom');
        expect((await send()).outputBasePath).toBe('/docs/letters/');
    });

    const kept = (outputBasePath: string | null): WizardDraft => ({
        version: 3, timestamp: Date.now(), templateId: 't1', currentStepId: 'output', mode: 'single', recipientsRql: '',
        recipientsCount: null, audience: {}, plainVariables: {}, outputBasePath, filenamePattern: '',
    });

    it('a restored draft with no folder sends none', async () => {
        const { el, send } = build(undefined, kept(null));
        expect(chosen(el)).toBe('beside');
        expect(await send()).not.toHaveProperty('outputBasePath');
    });

    it('a restored draft with no folder leaves the one the wizard was opened in', async () => {
        const { el, send } = build('/docs/letters', kept(null));
        expect(chosen(el)).toBe('custom');
        expect((await send()).outputBasePath).toBe('/docs/letters/');
    });

    it('a folder chosen in a restored draft stays the chosen one', async () => {
        const { send } = build('/docs/letters', kept('/docs/'));
        expect((await send()).outputBasePath).toBe('/docs/');
    });
});
