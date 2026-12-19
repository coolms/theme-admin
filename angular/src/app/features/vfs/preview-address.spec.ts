import { previewAddress, withVersion } from './preview-address';

describe('a file preview address', () => {
    it('names the version it shows, so a saved file is a new address', () => {
        expect(previewAddress('/api/v1', '/docs/a b.png', 'abc123')).toBe('/api/v1/vfs/files/preview?path=%2Fdocs%2Fa%20b.png&v=abc123');
        expect(previewAddress('/api/v1', '/docs/a.png', 'def456')).not.toBe(previewAddress('/api/v1', '/docs/a.png', 'abc123'));
    });

    it('names none without a hash, and is then asked again every time', () => {
        expect(previewAddress('/api/v1', '/docs/a.png', null)).toBe('/api/v1/vfs/files/preview?path=%2Fdocs%2Fa.png');
        expect(previewAddress('/api/v1', '/docs/a.png')).toBe('/api/v1/vfs/files/preview?path=%2Fdocs%2Fa.png');
    });

    it('a PDF preview names its version too, and an address that is not there stays not there', () => {
        expect(withVersion('/api/v1/document/preview.pdf?id=1', 'abc')).toBe('/api/v1/document/preview.pdf?id=1&v=abc');
        expect(withVersion('/api/v1/document/preview.pdf?id=1', null)).toBe('/api/v1/document/preview.pdf?id=1');
        expect(withVersion(null, 'abc')).toBeNull();
    });
});
