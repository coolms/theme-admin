/**
 * A file's mode as File System shows it: owner, group and others, each read, write and run (rwxrwsr-x), with the
 * set-group-id and sticky bits in the group's and others' run place (s/S, t/T).
 */
export function modeString(modeInt: number): string {
    const p = ['---', '--x', '-w-', '-wx', 'r--', 'r-x', 'rw-', 'rwx'];
    const m = modeInt;
    let group = p[(m >> 3) & 7];
    let others = p[m & 7];
    if (m & 0o2000) group = group.slice(0, 2) + ((m & 0o010) ? 's' : 'S');
    if (m & 0o1000) others = others.slice(0, 2) + ((m & 0o001) ? 't' : 'T');
    return p[(m >> 6) & 7] + group + others;
}
