import { deleteQuestion, NO_WAY_BACK } from './delete-question';

describe('the question before a page or a file is deleted', () => {
    it('names the one that goes, and says that this is final', () => {
        expect(deleteQuestion(['about-us'])).toEqual({
            title:        'Delete about-us?',
            message:      "This can't be undone.",
            confirmLabel: 'Delete',
            danger:       true,
        });
    });

    it('counts several', () => {
        const question = deleteQuestion(['a.png', 'b.png', 'c.png']);

        expect(question.title).toBe('Delete 3 files?');
        expect(question.message).toBe("This can't be undone.");
    });

    it('is the same sentence where the dialog has a box of its own to tick', () => {
        expect(NO_WAY_BACK).toBe("This can't be undone.");
    });
});
