import { wholeLink } from '@coolms/ui-client';

/** This machine, for a provider run beside the app. */
const THIS_MACHINE = /^(localhost|127\.0\.0\.1|\[::1\]|.+\.(localhost|test))$/;

/**
 * The address the browser leaves for to sign a mailbox in, as it will be opened: a whole https address, or an http one
 * on this machine. Null for any other, a script URL or a bare word too: no address to sign in at.
 */
export function signInAddress(address: string | undefined): string | null {
    const whole = wholeLink(address ?? '');
    if (whole === null) return null;
    const { protocol, hostname } = new URL(whole);

    return protocol === 'https:' || (protocol === 'http:' && THIS_MACHINE.test(hostname)) ? whole : null;
}
