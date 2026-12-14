import { listedFor } from './vfs-hidden';

/** File System lists a hidden node to an administrator only; anyone else is shown the folder without it. */
describe('listedFor -- the hidden nodes of a folder', () => {
    const nodes = [
        { name: 'docs', isHidden: false },
        { name: 'chat-uploads', isHidden: true },
        { name: 'notes.txt' },
    ];

    it('an administrator is shown every node, the hidden one included', () => {
        expect(listedFor(nodes, true).map(n => n.name)).toEqual(['docs', 'chat-uploads', 'notes.txt']);
    });

    it('anyone else is shown the folder without its hidden nodes', () => {
        expect(listedFor(nodes, false).map(n => n.name)).toEqual(['docs', 'notes.txt']);
    });
});
