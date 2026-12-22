import { linkMayLead, linkScheme } from '@coolms/ui-client';

/** What is wrong with an address typed for a link, or null: one with an allowed scheme, a path or an anchor. */
export function externalAddressError(typed: string): string | null {
    const address = typed.trim();
    if (address === '') return 'Enter a URL';

    return linkMayLead(address) ? null : `Scheme "${linkScheme(address)}:" is not allowed`;
}
