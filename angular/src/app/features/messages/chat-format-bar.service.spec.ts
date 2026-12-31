import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Store } from '@ngxs/store';

import { ChatFormatBar } from './chat-format-bar.service';

/**
 * The choice is saved under the section's version. The section keeps the conversation opened last too, so its version may
 * be gone by: then it is read again and the save tried once more, with what the bar is by then.
 */
describe('ChatFormatBar -- the choice is kept', () => {
    const URL = '/api/v1/auth/me/settings/chat';
    let bar: ChatFormatBar;
    let http: HttpTestingController;

    let reading: Promise<boolean>;

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [provideHttpClient(), provideHttpClientTesting(), { provide: Store, useValue: { selectSnapshot: () => null } }],
        });
        bar = TestBed.inject(ChatFormatBar);
        http = TestBed.inject(HttpTestingController);
        reading = bar.read();
    });
    const answerTheRead = async (section: object = {}): Promise<void> => {
        const first = ask('GET');
        expect(first.request.headers.get('Accept'), 'another form loses the keys').toBe('application/json');
        first.flush(section, { headers: { ETag: '"one"' } });
        await reading;
    };
    afterEach(() => http.verify());

    const ask = (method: string): TestRequest => http.expectOne(r => r.method === method && r.url === URL);
    const refuse = (request: TestRequest, status: number): void => request.flush({}, { status, statusText: 'refused' });
    const later = (): Promise<void> => new Promise(resolve => setTimeout(resolve));

    it('pressed before the setting is read, the bar stays as pressed, and the save names the version of that read', async () => {
        const done = bar.toggle();
        await later();
        http.expectNone(r => r.method === 'PATCH');
        await answerTheRead({ formatBar: false });
        await later();
        expect(bar.open(), 'the read does not take the press back').toBe(true);
        const saved = ask('PATCH');
        expect(saved.request.body).toEqual({ formatBar: true });
        expect(saved.request.headers.get('If-Match')).toBe('"one"');
        saved.flush({});
        await done;
    });

    it('a bar nobody pressed is as the person left it', async () => {
        await answerTheRead({ formatBar: true });
        expect(bar.open()).toBe(true);
    });

    it('names the version it read, and the next save the one it was answered', async () => {
        await answerTheRead();
        const first = bar.toggle();
        await later();
        const saved = ask('PATCH');
        expect(saved.request.body).toEqual({ formatBar: true });
        expect(saved.request.headers.get('If-Match')).toBe('"one"');
        saved.flush({}, { headers: { ETag: '"two"' } });
        await first;

        const second = bar.toggle();
        await later();
        const again = ask('PATCH');
        expect(again.request.body).toEqual({ formatBar: false });
        expect(again.request.headers.get('If-Match')).toBe('"two"');
        again.flush({});
        await second;
    });

    it('a section saved since (412) is read again, and the choice saved with the new version', async () => {
        await answerTheRead();
        const done = bar.toggle();
        await later();
        refuse(ask('PATCH'), 412);
        await later();
        ask('GET').flush({ lastConversationId: 'd1', formatBar: false }, { headers: { ETag: '"later"' } });
        await later();
        expect(bar.open(), 'the read does not take the choice back').toBe(true);
        const again = ask('PATCH');
        expect(again.request.body).toEqual({ formatBar: true });
        expect(again.request.headers.get('If-Match')).toBe('"later"');
        again.flush({});
        await done;
    });

    it('the second try saves what the bar is by then', async () => {
        await answerTheRead();
        const first = bar.toggle();
        await later();
        const one = ask('PATCH');
        const second = bar.toggle();
        await later();
        const two = ask('PATCH');
        two.flush({}, { headers: { ETag: '"two"' } });
        await second;
        refuse(one, 412);
        await later();
        ask('GET').flush({}, { headers: { ETag: '"two"' } });
        await later();
        const again = ask('PATCH');
        expect(again.request.body).toEqual({ formatBar: false });
        again.flush({});
        await first;
    });

    it.each([[412, 'a second refusal'], [404, 'a section not served'], [500, 'a failure']])('answered %i (%s), it stays as chosen for this visit and asks no more', async status => {
        await answerTheRead();
        const done = bar.toggle();
        await later();
        refuse(ask('PATCH'), status);
        await later();
        if (status === 412) {
            ask('GET').flush({}, { headers: { ETag: '"later"' } });
            await later();
            refuse(ask('PATCH'), 412);
        }
        await done;
        expect(bar.open()).toBe(true);
    });
});
