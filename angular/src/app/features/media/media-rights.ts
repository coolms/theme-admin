/** What a group, or everyone, may do: nothing, look, or look and change. */
export type Access = '' | 'r' | 'rw';

/** Who may do what with an image or a collection, besides its owner. */
export interface Rights {
    group:  Access;
    others: '' | 'r';
}

export interface RightsPreset extends Rights {
    key:   string;
    label: string;
}

/** A folder keeps this bit, so what is put into it belongs to the folder's group. */
const SETGID = 0o2000;

export const IMAGE_PRESETS: readonly RightsPreset[] = [
    { key: 'public',  label: 'Public',  group: 'r', others: 'r' },
    { key: 'members', label: 'Members', group: 'r', others: ''  },
    { key: 'private', label: 'Private', group: '',  others: ''  },
];

/** The server's own four; the group of a members' collection looks and changes nothing. */
export const COLLECTION_PRESETS: readonly RightsPreset[] = [
    { key: 'public',  label: 'Public',  group: 'rw', others: 'r' },
    { key: 'members', label: 'Members', group: 'r',  others: ''  },
    { key: 'private', label: 'Private', group: 'rw', others: ''  },
    { key: 'secret',  label: 'Secret',  group: '',   others: ''  },
];

/** Whether everyone may change it, which no choice here gives: a dialog says so instead of showing less. */
export function everyoneChanges(mode: number): boolean {
    return (mode & 0o002) !== 0;
}

export function rightsOf(mode: number): Rights {
    const group = (mode & 0o040) === 0 ? '' : (mode & 0o020) === 0 ? 'r' : 'rw';
    return { group, others: (mode & 0o004) === 0 ? '' : 'r' };
}

/** Whatever everyone may see, the group may see too: it is part of everyone. */
export function withGroup(rights: Rights, group: Access): Rights {
    return { group, others: group === '' ? '' : rights.others };
}

export function withOthers(rights: Rights, others: '' | 'r'): Rights {
    return { group: others === 'r' && rights.group === '' ? 'r' : rights.group, others };
}

export function imageMode({ group, others }: Rights): number {
    return 0o600 | (group === 'rw' ? 0o060 : group === 'r' ? 0o040 : 0) | (others === 'r' ? 0o004 : 0);
}

export function collectionMode({ group, others }: Rights): number {
    return SETGID | 0o700 | (group === 'rw' ? 0o070 : group === 'r' ? 0o050 : 0) | (others === 'r' ? 0o005 : 0);
}

/** Only the media library writes thumbnails. Everyone sees those of a members' collection: a free preview. */
export function thumbnailsMode(rights: Rights): number {
    return SETGID | 0o750 | (rights.others === 'r' || collectionPreset(rights) === 'members' ? 0o005 : 0);
}

/** The preset that an image's rights amount to; none when they are a choice of their own. */
export function imagePreset({ group, others }: Rights): string {
    return others === 'r' ? 'public' : group === 'r' ? 'members' : group === '' ? 'private' : '';
}

/** As the server names it; none for what everyone may see and the group not change: its public one gives the group more. */
export function collectionPreset({ group, others }: Rights): string {
    return others === 'r' ? (group === 'rw' ? 'public' : '') : group === '' ? 'secret' : group === 'r' ? 'members' : 'private';
}
