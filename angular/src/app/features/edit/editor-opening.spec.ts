import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Store } from '@ngxs/store';
import { EditorOpenings, openingOf } from './editor-opening';

describe('where an editor opens', () => {
    const DOCUMENT = { kind: 'document', opening: 'content' } as const;

    it("is the person's choice for its kind, else the kind's own default; a value that is no opening is not a choice", () => {
        expect(openingOf(DOCUMENT, {})).toBe('content');
        expect(openingOf(DOCUMENT, { document: 'window' })).toBe('window');
        expect(openingOf(DOCUMENT, { sheet: 'window' })).toBe('content');
        expect(openingOf(DOCUMENT, { document: 'fullscreen' })).toBe('content');
    });

    describe("the person's settings", () => {
        let openings: EditorOpenings;
        let http: HttpTestingController;

        beforeEach(() => {
            TestBed.configureTestingModule({
                providers: [
                    provideHttpClient(), provideHttpClientTesting(),
                    { provide: Store, useValue: { selectSnapshot: () => ({ apiBase: '/api/v1' }) } },
                ],
            });
            openings = TestBed.inject(EditorOpenings);
            http = TestBed.inject(HttpTestingController);
        });
        afterEach(() => http.verify());

        it('are read once, and a choice is saved over the version read, merged with the other kinds', async () => {
            const read = openings.read();
            const asked = http.expectOne('/api/v1/auth/me/settings/editors');
            expect(asked.request.headers.get('Accept'), 'another form loses the keys').toBe('application/json');
            asked.flush({ opening: { sheet: 'window' } }, { headers: { ETag: '"v1"' } });
            expect(await read).toEqual({ sheet: 'window' });
            expect(await openings.read()).toEqual({ sheet: 'window' });

            const chosen = openings.choose('document', 'window');
            await Promise.resolve();
            const patch = http.expectOne(r => r.method === 'PATCH');
            expect(patch.request.body).toEqual({ opening: { sheet: 'window', document: 'window' } });
            expect(patch.request.headers.get('If-Match')).toBe('"v1"');
            expect(patch.request.headers.get('Content-Type')).toBe('application/merge-patch+json');
            patch.flush({}, { headers: { ETag: '"v2"' } });
            await chosen;
        });

        it('that cannot be read leave every kind at its default, and a choice still holds for this visit', async () => {
            const read = openings.read();
            http.expectOne('/api/v1/auth/me/settings/editors').flush({}, { status: 404, statusText: 'Not Found' });
            expect(await read).toEqual({});
            const chosen = openings.choose('image', 'content');
            await Promise.resolve();
            http.expectOne(r => r.method === 'PATCH').flush({}, { status: 404, statusText: 'Not Found' });
            await chosen;
            expect(openingOf({ kind: 'image', opening: 'window' }, await openings.read())).toBe('content');
        });
    });
});
