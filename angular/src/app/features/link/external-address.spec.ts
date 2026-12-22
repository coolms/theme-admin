import { REFUSED_ADDRESSES } from '../../../testing/refused-addresses';
import { externalAddressError } from './external-address';

/** An address typed in the link picker's External tab. */
describe('externalAddressError', () => {
    it.each(['https://example.test/a', 'http://example.test', 'mailto:a@example.test', 'tel:+15550100', '/about', 'about/team', '#hours', '  https://example.test  '])(
        'takes %s', address => {
            expect(externalAddressError(address)).toBeNull();
        });

    it('asks for one when there is none', () => {
        expect(externalAddressError('   ')).toBe('Enter a URL');
    });

    it.each(REFUSED_ADDRESSES)('refuses %s and names its scheme', (_name, address) => {
        expect(externalAddressError(address)).toBe(`Scheme "${address.split(':')[0].toLowerCase()}:" is not allowed`);
    });

    it('reads a scheme as the browser does: a tab in it does not make a path of it', () => {
        expect(externalAddressError('java\tscript:alert(1)')).toBe('Scheme "javascript:" is not allowed');
    });
});
