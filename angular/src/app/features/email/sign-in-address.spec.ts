import { REFUSED_ADDRESSES } from '../../../testing/refused-addresses';
import { signInAddress } from './sign-in-address';

/** Where the browser leaves for to sign a mailbox in: the address is the server's, and is still looked at. */
describe('signInAddress', () => {
    it('is a whole https address, as it will be opened', () => {
        expect(signInAddress('https://login.example.test/authorize?state=a%20b')).toBe('https://login.example.test/authorize?state=a%20b');
    });

    it.each(['http://localhost:8080/authorize', 'http://127.0.0.1/authorize', 'http://[::1]/authorize', 'http://sign-in.example.test/authorize'])(
        'is an http address on this machine: %s', address => {
            expect(signInAddress(address)).toBe(address);
        });

    it.each(['http://login.example.com/', 'http://localhost.example.com/', 'mailto:a@example.test', 'tel:+15550100', '/authorize', '//login.example.test/', 'login', ''])(
        'is no address to sign in at: "%s"', address => {
            expect(signInAddress(address)).toBeNull();
        });

    it('is none when the server gave none', () => {
        expect(signInAddress(undefined)).toBeNull();
    });

    it.each(REFUSED_ADDRESSES)('is never %s', (_name, address) => {
        expect(signInAddress(address)).toBeNull();
    });
});
