/**
 * Who may use a tool, in words, from what the server says it asks for: being signed in, what one API call asks, or a
 * permission. Anything else is shown as the server says it, never as open to anyone: this page is read to rule that
 * out.
 */
export function accessInWords(access: string): string {
    if (access === 'authenticated') return 'Any signed-in account';
    if (access.startsWith('route:')) return `Who may call ${access.slice('route:'.length)}`;
    if (access.startsWith('permission:')) return `Permission ${access.slice('permission:'.length)}`;

    return access;
}
