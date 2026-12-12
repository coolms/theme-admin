import type { VfsNodeDto } from '@coolms/ui-angular';
import { personLabel } from '../identity/person-label';

/**
 * A node's owner as a person's name (the person-label rule): "No name" when the server names none, never an id. The
 * server's `uname` falls back to the uid for an account it cannot find, so a `uname` that is the uid counts as no name.
 */
export function ownerNameOf(node: Pick<VfsNodeDto, 'uid'> & { readonly uname?: string | null }): string {
    return personLabel(node.uname && node.uname !== node.uid ? node.uname : null);
}
