import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Store } from '@ngxs/store';
import { EmailService } from './email.service';
import type { MailboxAccessDto } from './email.types';

/**
 * A mailbox's Access, on the server's routes: the people given access are rows of their own (/delegations), each
 * changed or removed by the row's id; the levels and their words come from the mail words (mailbox-kinds); the owner
 * has no row and is listed first from the mailbox, when the server names them; the picker finds people by name.
 */
describe('EmailService -- a mailbox\'s Access on the server\'s routes', () => {
    const MB = '/api/v1/email/mailboxes/mb-1';
    let http: HttpTestingController;
    let email: EmailService;

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                { provide: Store, useValue: { selectSnapshot: () => ({ apiBase: '/api/v1' }) } },
            ],
        });
        http = TestBed.inject(HttpTestingController);
        email = TestBed.inject(EmailService);
    });

    afterEach(() => http.verify());

    it('lists the owner first, then each row, with the levels and words the server gives', () => {
        let got: MailboxAccessDto | null = null;
        email.mailboxAccess('mb-1', { userId: 'u-own', name: 'Olga Owner' }).subscribe(a => (got = a));
        http.expectOne('/api/v1/email/mailbox-kinds').flush({
            kinds: [], accessLevels: [{ key: 'read', label: 'Read' }, { key: 'send', label: 'Read and send' }],
        });
        http.expectOne(`${MB}/delegations`).flush([
            { id: 'd-bob', mailboxId: 'mb-1', delegateUserId: 'u-bob', role: 'read_only', level: 'read', levelLabel: 'Read', name: 'Bob Reader' },
            { id: 'd-x', mailboxId: 'mb-1', delegateUserId: 'u-x', role: 'read_and_send', level: 'send', levelLabel: 'Read and send' },
        ]);
        expect(got!.levels).toEqual([{ key: 'read', label: 'Read' }, { key: 'send', label: 'Read and send' }]);
        expect(got!.people.map(p => [p.rowId, p.userId, p.person, p.levelLabel, p.owner])).toEqual([
            ['', 'u-own', 'Olga Owner', null, true],
            ['d-bob', 'u-bob', 'Bob Reader', 'Read', false],
            ['d-x', 'u-x', 'No name', 'Read and send', false],
        ]);
    });

    it('no Owner line when the server does not name the owner', () => {
        let got: MailboxAccessDto | null = null;
        email.mailboxAccess('mb-1').subscribe(a => (got = a));
        http.expectOne('/api/v1/email/mailbox-kinds').flush({ accessLevels: [] });
        http.expectOne(`${MB}/delegations`).flush([]);
        expect(got!.people).toEqual([]);
    });

    it('gives access by person, changes a level and removes by the row\'s id', () => {
        email.giveMailboxAccess('mb-1', 'u-cat', 'send').subscribe();
        const give = http.expectOne(`${MB}/delegations`);
        expect(give.request.method).toBe('POST');
        expect(give.request.body).toEqual({ delegateUserId: 'u-cat', level: 'send' });
        give.flush({});

        email.changeMailboxAccess('mb-1', 'd-bob', 'send').subscribe();
        const change = http.expectOne(`${MB}/delegations/d-bob`);
        expect(change.request.method).toBe('PATCH');
        expect(change.request.headers.get('Content-Type')).toBe('application/merge-patch+json');
        expect(change.request.body).toEqual({ level: 'send' });
        change.flush({});

        email.removeMailboxAccess('mb-1', 'd-bob').subscribe();
        const remove = http.expectOne(`${MB}/delegations/d-bob`);
        expect(remove.request.method).toBe('DELETE');
        remove.flush(null, { status: 204, statusText: 'No Content' });
    });

    it('finds people by name, "No name" for one without', () => {
        let found: unknown = null;
        email.mailboxAccessCandidates('mb-1', 'ca').subscribe(c => (found = c));
        const req = http.expectOne(r => r.url === `${MB}/access-candidates`);
        expect(req.request.params.get('q')).toBe('ca');
        req.flush([{ id: 'u-cat', name: 'Cat Sender' }, { id: 'u-y', name: null }]);
        expect(found).toEqual([
            { userId: 'u-cat', person: 'Cat Sender', identifier: '' },
            { userId: 'u-y', person: 'No name', identifier: '' },
        ]);
    });
});
