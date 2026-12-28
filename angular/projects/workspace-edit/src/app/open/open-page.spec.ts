import { NO_EDITOR, NO_FILE, READ_ONLY } from '@coolms/ui-client';
import { pageSession, type FetchLike } from '../session/page-api';
import { NO_PAGE_EDITORS, type PageEditors } from './file-facts';
import { SHARED_FILE_NAME, sharedAddress } from './shared-file';
import { openPage, SIGNED_OUT } from './open-page';

const ORIGIN = 'https://example.test';
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const WITH_DOCUMENT: PageEditors = { editorFor: (m) => (m === DOCX ? 'document' : null), viewerFor: () => null };

/**
 * The editors page opens: a bad address says so; without Workspace's sign-in it says the person is signed out; a read
 * the server refuses opens the shell refused with the server's sentence; otherwise the shell opens on the file's facts.
 */
describe('the editors page opens a file', () => {
    let items: Map<string, string>;

    beforeEach(() => {
        items = new Map();
        Object.defineProperty(window, 'localStorage', {
            configurable: true,
            value: {
                getItem: (k: string) => items.get(k) ?? null,
                setItem: (k: string, v: string) => void items.set(k, String(v)),
                removeItem: (k: string) => void items.delete(k),
                clear: () => items.clear(),
            },
        });
    });

    function signedIn(): void {
        items.set('coolms-workspace.token-pair', JSON.stringify({ refreshToken: 'r1', accessToken: 'a1', validUntil: Date.now() + 3_600_000 }));
        items.set('coolms-workspace.refresh-token', 'r1');
    }

    function fetchAnswering(status: number, body: unknown): FetchLike {
        return async () => ({ status, headers: { get: () => null }, text: async () => (body === null ? '' : JSON.stringify(body)) });
    }

    function open(href: string, fetchFn: FetchLike, editors = WITH_DOCUMENT) {
        return openPage({
            href, origin: ORIGIN, base: '/workspace/', editorPath: '/workspace/edit/', fetch: fetchFn,
            session: pageSession(fetchFn, ORIGIN), editors,
        });
    }

    it('an address that names no file says so', async () => {
        expect(await open(`${ORIGIN}/workspace/edit/`, fetchAnswering(200, {}))).toEqual({ kind: 'refused-address', sentence: NO_FILE });
    });

    it('without Workspace\'s sign-in, the person is told they are signed out', async () => {
        expect(await open(`${ORIGIN}/workspace/edit/?path=/a.docx`, fetchAnswering(200, {}))).toEqual({ kind: 'signed-out', sentence: SIGNED_OUT });
    });

    it('opens in the mode the address names; none edits as far as the rights go, and edit without the right is reading', async () => {
        const file = (write: boolean) => fetchAnswering(200, {
            name: 'Offer.docx', path: '/home/u/Offer.docx', mimeType: DOCX, contentHash: 'h1', permissions: { read: true, write },
        });
        const modeOf = async (hash: string, write: boolean) => {
            signedIn();
            const opening = await open(`${ORIGIN}/workspace/edit/?path=/home/u/Offer.docx${hash}`, file(write));
            return opening.kind === 'opened' ? [opening.state.mode, opening.state.canEdit] : opening.kind;
        };
        expect(await modeOf('#view', true)).toEqual(['view', true]);
        expect(await modeOf('#edit', true)).toEqual(['edit', true]);
        expect(await modeOf('', true)).toEqual(['edit', true]);
        expect(await modeOf('#edit', false)).toEqual(['view', false]);
    });

    it('signed in: the shell opens on the file\'s facts, with a safe return kept', async () => {
        signedIn();
        const opening = await open(`${ORIGIN}/workspace/edit/?path=/home/u/Offer.docx&return=/workspace/drive/`, fetchAnswering(200, {
            name: 'Offer.docx', path: '/home/u/Offer.docx', mimeType: DOCX, contentHash: 'h1', permissions: { read: true, write: false },
        }));
        expect(opening).toMatchObject({
            kind: 'opened', mimeType: DOCX,
            address: { path: '/home/u/Offer.docx', returnTo: '/workspace/drive/', dialog: false },
            state: { mode: 'view', reason: READ_ONLY, version: 'h1', editor: 'document' },
        });
    });

    it('a read the server refuses opens the shell refused with the server\'s sentence; a kind with no editor says so', async () => {
        signedIn();
        expect(await open(`${ORIGIN}/workspace/edit/?path=/x.docx`, fetchAnswering(403, { detail: 'You cannot read this file.' })))
            .toMatchObject({ kind: 'opened', state: { mode: 'refused', reason: 'You cannot read this file.' } });
        expect(await open(`${ORIGIN}/workspace/edit/?path=/a.bin`, fetchAnswering(200, {
            name: 'a.bin', mimeType: 'application/octet-stream', permissions: { read: true, write: true },
        }), NO_PAGE_EDITORS)).toMatchObject({ kind: 'opened', state: { mode: 'refused', reason: NO_EDITOR } });
    });

    it('the account no longer allowed in, on the read: signed out', async () => {
        signedIn();
        expect(await open(`${ORIGIN}/workspace/edit/?path=/a.docx`, fetchAnswering(403, { type: '/errors/identity/audience-not-granted' })))
            .toEqual({ kind: 'signed-out', sentence: SIGNED_OUT });
    });
});

/**
 * A file somebody shared, named by its id: what it is comes from the place the server answers for that id, never from a
 * path among the person's own files, and the id stays its only name here.
 */
describe('the editors page opens a file somebody shared', () => {
    const ID = '/0192f0c1-7a5e-7c3d-9b1e-3f2a4d5c6b7a';
    const EVERY: PageEditors = { editorFor: () => 'hosted', viewerFor: () => 'viewer' };
    let asked: string[];

    beforeEach(() => {
        asked = [];
        const items = new Map([
            ['coolms-workspace.token-pair', JSON.stringify({ refreshToken: 'r1', accessToken: 'a1', validUntil: Date.now() + 3_600_000 })],
            ['coolms-workspace.refresh-token', 'r1'],
        ]);
        Object.defineProperty(window, 'localStorage', {
            configurable: true,
            value: { getItem: (k: string) => items.get(k) ?? null, setItem: () => undefined, removeItem: () => undefined, clear: () => undefined },
        });
    });

    function open(status: number, body: unknown, hash = '#edit') {
        const fetchFn: FetchLike = async (url) => {
            asked.push(url);
            return { status, headers: { get: () => null }, text: async () => JSON.stringify(body) };
        };
        return openPage({
            href: `${ORIGIN}/workspace/edit/?path=${ID}&space=shared-with-me&view=dialog${hash}`, origin: ORIGIN, base: '/workspace/',
            editorPath: '/workspace/edit/', fetch: fetchFn, session: pageSession(fetchFn, ORIGIN), editors: EVERY,
        });
    }
    const entry = (write: boolean, more: object = {}) => ({
        name: 'Offer.docx', path: ID, mimeType: DOCX, contentHash: 'h1', permissions: { read: true, write }, ...more,
    });
    const place = (write: boolean, more: object = {}) => ({ space: 'shared-with-me', pathInSpace: ID, folder: null, entry: entry(write, more) });

    it('asks for the place of its id, and opens it by name and version', async () => {
        expect(await open(200, place(true))).toMatchObject({
            kind: 'opened', mimeType: DOCX, node: { path: ID, name: 'Offer.docx' },
            state: { path: ID, name: 'Offer.docx', mode: 'edit', canEdit: true, version: 'h1' },
        });
        expect(asked).toEqual([`${ORIGIN}/api/v1/vfs/files${ID}/place`]);
    });

    it('opens to edit whatever the place says of writing: the read of its content decides; asked for reading, it opens for reading', async () => {
        expect(await open(200, place(false))).toMatchObject({ state: { mode: 'edit', canEdit: true, reason: null } });
        expect(await open(200, place(false), '#view')).toMatchObject({ state: { mode: 'view', canEdit: true } });
    });

    it('whoever may list its folder is answered as the folder shows it, and its path is not kept', async () => {
        const answer = { space: 'team', pathInSpace: '/plans/Offer.docx', folder: '/teams/plans', entry: entry(false, { path: '/teams/plans/Offer.docx' }) };
        const opening = await open(200, answer);
        expect(opening).toMatchObject({ kind: 'opened', state: { path: ID, mode: 'edit', canEdit: true }, node: { path: ID } });
        expect(JSON.stringify(opening)).not.toContain('/teams/plans');
    });

    it('a kind that has no address by the id of a file opens in nothing, though the page has an editor for it', async () => {
        for (const mimeType of ['text/plain', 'image/png', 'application/x-coolms-document+json', 'constructor']) {
            expect(await open(200, place(true, { mimeType })), mimeType).toMatchObject({ state: { mode: 'refused', reason: NO_EDITOR } });
        }
    });

    it('not there for the person: the server\'s sentence, under a name that is no id', async () => {
        expect(await open(404, { detail: 'There is no such file, or you may not see it.' })).toMatchObject({
            kind: 'opened', refusedWith: 404,
            state: { mode: 'refused', name: SHARED_FILE_NAME, reason: 'There is no such file, or you may not see it.' },
        });
    });

    it('reads and saves a Word file and a workbook at their own addresses, templates with them', () => {
        const at = (format: string) => `/api/v1/document/${format}/shared${ID}`;
        const office = 'application/vnd.openxmlformats-officedocument.';
        for (const [mimeType, format] of [
            ['wordprocessingml.document', 'docx'], ['wordprocessingml.template', 'docx'], ['spreadsheetml.sheet', 'xlsx'], ['spreadsheetml.template', 'xlsx'],
        ]) {
            expect(sharedAddress(ID, office + mimeType)).toEqual({ open: at(format), save: at(format), withChanges: at(format) });
        }
        expect(sharedAddress(ID, 'image/png')).toBeNull();
    });
});
