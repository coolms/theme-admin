import { editorsPartOf, kitConfigOf } from './editors-config';

/**
 * The hosted editors reach files by the addresses the Workspace manifest's `editors` part gives; the page makes up none,
 * and builds from them only what the editors read from the store.
 */
describe('the editors page takes the editors\' addresses from the Workspace manifest', () => {
    const manifest = {
        version: '1',
        endpoints: {},
        editors: { apiBase: '/api/v1', vfs: { fileContentUrl: '/api/v1/vfs/files/content?path={path}', binaryWriteUrl: '/api/v1/vfs/files/binary' } },
    };

    it('reads the part when it is whole', () => {
        expect(editorsPartOf(manifest)).toEqual(manifest.editors);
    });

    it('takes the document editor\'s profiles from the manifest\'s editor, and keeps them for the store', () => {
        const profiles = { 'document-builder': { contributors: [], allowedWidgets: ['*'] } };
        const part = editorsPartOf({ ...manifest, editor: { schemaVersion: 2, profiles: { ...profiles, broken: null } } });
        expect(part?.profiles).toEqual(profiles);
        expect(kitConfigOf(part!).manifest.editor?.profiles).toEqual(profiles);
    });

    it('takes the address of the person\'s settings when it is given as a path, and does without it', () => {
        const identity = { settingsUrl: '/api/v1/auth/me/settings' };
        const part = editorsPartOf({ ...manifest, editors: { ...manifest.editors, identity: { ...identity, rolesUrl: '/api/v1/identity/roles' } } });
        expect(part?.identity).toEqual(identity);
        expect(kitConfigOf(part!).manifest.identity).toEqual(identity);
        for (const other of [undefined, null, {}, ...['https://elsewhere.test/settings', '//elsewhere.test/settings', '/\\elsewhere.test/settings', '/\t/elsewhere.test/settings', 'settings', ''].map((settingsUrl) => ({ settingsUrl }))]) {
            expect(editorsPartOf({ ...manifest, editors: { ...manifest.editors, identity: other } })).toEqual(manifest.editors);
        }
    });

    it('takes nothing from a manifest without the part, or with an address that is not this origin\'s path', () => {
        expect(editorsPartOf({ version: '1', endpoints: {} })).toBeNull();
        expect(editorsPartOf(null)).toBeNull();
        expect(editorsPartOf({ editors: { apiBase: '/api/v1', vfs: { fileContentUrl: '/c?path={path}' } } })).toBeNull();
        for (const apiBase of ['https://elsewhere.test/api', '//elsewhere.test/api', '/\\elsewhere.test/api', '/\t/elsewhere.test/api', '/\n/elsewhere.test/api', '/\r/elsewhere.test/api', '/api\n', '']) {
            expect(editorsPartOf({ editors: { apiBase, vfs: manifest.editors.vfs } }), apiBase).toBeNull();
        }
    });

    it('builds the store\'s config from the part alone', () => {
        const config = kitConfigOf(manifest.editors);
        expect(config.manifest.apiBase).toBe('/api/v1');
        expect(config.manifest.vfs).toEqual(manifest.editors.vfs);
        expect(Object.keys(config.manifest).sort()).toEqual(['apiBase', 'vfs']);
    });
});
