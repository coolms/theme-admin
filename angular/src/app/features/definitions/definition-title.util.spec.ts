import { definitionTitle } from './definition-title.util';

/** A definition opened from the list is titled by the name a person gave it, not its key. */
describe('definitionTitle', () => {
    it('names the definition by its display name', () => {
        expect(definitionTitle('Workflow', { definitionKey: 'lead.triage', displayName: 'Lead: triage queue' }))
            .toBe('Workflow: Lead: triage queue');
    });

    it('falls back to the key when there is no name, or only spaces', () => {
        expect(definitionTitle('Decision', { definitionKey: 'demo.discount_tier' })).toBe('Decision: demo.discount_tier');
        expect(definitionTitle('Decision', { definitionKey: 'demo.discount_tier', displayName: '  ' })).toBe('Decision: demo.discount_tier');
    });
});
