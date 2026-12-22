import { accessInWords } from './mcp-access';

/** The tools page is read to see which tools are open: one that asks for more must never read as open to anyone. */
describe('accessInWords', () => {
    it('says when being signed in is enough', () => {
        expect(accessInWords('authenticated')).toBe('Any signed-in account');
    });

    it('names the API call whose rule the tool follows', () => {
        expect(accessInWords('route:GET /api/v1/contacts')).toBe('Who may call GET /api/v1/contacts');
    });

    it('names the permission a tool asks for', () => {
        expect(accessInWords('permission:coolms.workflow.draft.view')).toBe('Permission coolms.workflow.draft.view');
    });

    it('shows an answer it does not know as the server gives it', () => {
        expect(accessInWords('role:ROLE_ADMIN')).toBe('role:ROLE_ADMIN');
    });
});
