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

    it('takes nothing from a manifest without the part, or with an address that is not this origin\'s path', () => {
        expect(editorsPartOf({ version: '1', endpoints: {} })).toBeNull();
        expect(editorsPartOf(null)).toBeNull();
        expect(editorsPartOf({ editors: { apiBase: '/api/v1', vfs: { fileContentUrl: '/c?path={path}' } } })).toBeNull();
        expect(editorsPartOf({ editors: { apiBase: 'https://elsewhere.test/api', vfs: manifest.editors.vfs } })).toBeNull();
    });

    it('builds the store\'s config from the part alone', () => {
        const config = kitConfigOf(manifest.editors);
        expect(config.manifest.apiBase).toBe('/api/v1');
        expect(config.manifest.vfs).toEqual(manifest.editors.vfs);
        expect(Object.keys(config.manifest).sort()).toEqual(['apiBase', 'vfs']);
    });
});
