import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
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
        version: 2,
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
                { provide: DocumentsApiService, useValue: { createDocumentGeneration: () => of({ id: 'g1' }), searchDocumentRecipients: () => of([]) } },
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
                { provide: DocumentsApiService, useValue: { createDocumentGeneration: () => of({ id: 'g1' }), searchDocumentRecipients: () => of([]) } },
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
        expect(wizard.currentStepId()).withContext('opens on the first step there is').toBe('output');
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
        expect((fixture.nativeElement as HTMLElement).querySelector('cms-loader')).withContext('the step says it is loading').not.toBeNull();
        const mode = wizard.steps().find((step) => step.id === 'mode') as unknown as { canProceed: () => boolean };
        expect(mode.canProceed()).withContext('Next waits for the answer').toBeFalse();
    });

    it('for one who may choose: Mode where the template has a person, none where it has not', () => {
        expect(open('others', [person]).shown).toEqual(['mode', 'audience', 'output', 'review']);
        TestBed.resetTestingModule();
        expect(open('others', [{ path: 'order.total', filters: [], loopAlias: null }]).shown).toEqual(['output', 'review']);
    });
});
