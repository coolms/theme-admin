import { NO_EDITOR, NO_FILE, READ_ONLY } from '@coolms/ui-client';
import { pageSession, type FetchLike } from '../session/page-api';
import { NO_PAGE_EDITORS, type PageEditors } from './file-facts';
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
