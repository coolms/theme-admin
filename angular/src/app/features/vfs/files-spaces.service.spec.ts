import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Store } from '@ngxs/store';
import type { FilesSpace } from './files-address';
import { FilesSpaces } from './files-spaces.service';

const MAY = '/api/v1/capabilities?actions=vfs.drive.use';
const SPACES = '/api/v1/vfs/spaces';

describe('FilesSpaces', () => {
    let http: HttpTestingController;
    let service: FilesSpaces;
    let said: (readonly FilesSpace[])[];

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(), provideHttpClientTesting(),
                { provide: Store, useValue: { selectSnapshot: () => ({ apiBase: '/api/v1' }) } },
            ],
        });
        http = TestBed.inject(HttpTestingController);
        service = TestBed.inject(FilesSpaces);
        said = [];
    });

    afterEach(() => http.verify());

    const ask = (): unknown => service.all().subscribe(spaces => said.push(spaces));
    const may = (state: string): void => http.expectOne(MAY).flush({ results: [{ action: 'vfs.drive.use', state }] });

    it('whoever has Drive gets their spaces, asked once', () => {
        ask();
        may('allowed');
        http.expectOne(SPACES).flush({ spaces: [{ key: 'personal', root: '/home/u1' }] });
        ask();
        expect(said).toEqual([[{ key: 'personal', rootPath: '/home/u1' }], [{ key: 'personal', rootPath: '/home/u1' }]]);
    });

    it.each(['denied', 'elevate'])('whoever has none (%s) is not asked for them, and the addresses go from the root', state => {
        ask();
        may(state);
        http.expectNone(SPACES);
        ask();
        expect(said).toEqual([[], []]);
    });

    it('an answer that did not come is none, and is asked for anew', () => {
        ask();
        http.expectOne(MAY).flush(null, { status: 503, statusText: 'Service Unavailable' });
        expect(said).toEqual([[]]);
        ask();
        may('allowed');
        http.expectOne(SPACES).flush({ spaces: [{ key: 'shared', root: '/docs' }] });
        expect(said.at(-1)).toEqual([{ key: 'shared', rootPath: '/docs' }]);
    });
});
