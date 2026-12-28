import { deleteForGoodQuestion, deleteQuestion, KEPT_OUT_OF_REACH, NO_WAY_BACK } from './delete-question';

describe('the question before something is deleted', () => {
    it('names the page or file that goes, and says that the person cannot bring it back', () => {
        expect(deleteQuestion(['about-us'])).toEqual({
            title:        'Delete about-us?',
            message:      "You won't be able to restore it yourself.",
            confirmLabel: 'Delete',
            danger:       true,
        });
    });

    it('counts several', () => {
        const question = deleteQuestion(['a.png', 'b.png', 'c.png']);

        expect(question.title).toBe('Delete 3 files?');
        expect(question.message).toBe("You won't be able to restore them yourself.");
    });

    it('is the same sentence where the dialog has a box of its own to tick', () => {
        expect(KEPT_OUT_OF_REACH).toBe("You won't be able to restore it yourself.");
    });

    it('says that it is final where nothing is kept', () => {
        expect(deleteForGoodQuestion('Editors')).toEqual({
            title:        'Delete Editors?',
            message:      "This can't be undone.",
            confirmLabel: 'Delete',
            danger:       true,
        });
        expect(NO_WAY_BACK).toBe("This can't be undone.");
    });
});
