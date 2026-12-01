import assert from 'node:assert/strict';
import { test } from 'node:test';

import { deletes, missingDanger } from './check-danger-actions.mjs';

test('an action that deletes a stored object without danger is found, with its line', () => {
    const source = "const a = 1;\nitems.push({ id: 'delete', label: 'Delete', icon: 'trash' });\n";
    assert.deepEqual(missingDanger(source), [{ line: 2, operation: 'delete' }]);
});

test('declared danger passes, in either order', () => {
    assert.deepEqual(missingDanger("x({ id: 'delete', label: 'Delete', icon: 'trash', danger: true });"), []);
    assert.deepEqual(missingDanger("x({ danger: true, icon: 'trash', action: 'purge-versions', label: 'Purge old versions' });"), []);
});

test('the operation decides, not the words on the button', () => {
    // An operation that deletes, whatever the label says.
    assert.equal(missingDanger("x({ id: 'remove-member', label: 'Take off the team', icon: 'person-x' });").length, 1);
    // A label that says remove on an operation that deletes nothing stored.
    assert.deepEqual(missingDanger("x({ id: 'unstar', label: 'Remove the star', icon: 'star' });"), []);
});

test('every operation that deletes counts, whatever its case', () => {
    for (const op of ['delete', 'VfsDelete', 'removeUser', 'purge', 'erase-all', 'destroy', 'wipe']) {
        assert.equal(missingDanger(`x({ id: '${op}', label: 'x', icon: 'trash' });`).length, 1, op);
    }
});

test('an editing command inside an editor is a content edit, never danger', () => {
    assert.deepEqual(missingDanger("x({ command: 'deleteTable', id: 'deleteTable', icon: 'bi-trash', label: 'Delete table' });"), []);
});

test('something not drawn as an action is not one', () => {
    // A settings section's name: an id and a title, no icon.
    assert.deepEqual(missingDanger("x({ id: 'delete', title: 'Delete this mailbox', help: '' });"), []);
});

test('danger: false is not danger', () => {
    assert.equal(missingDanger("x({ id: 'delete', label: 'Delete', icon: 'trash', danger: false });").length, 1);
});

test('bringing a deleted object back, or showing one, deletes nothing', () => {
    for (const op of ['undelete', 'un-remove', 'restore-deleted', 'recover-removed', 'undo-delete', 'show-removed', 'view-deleted', 'list-deleted']) {
        assert.equal(deletes(op), false, op);
        assert.deepEqual(missingDanger("x({ id: '" + op + "', label: 'x', icon: 'arrow-counterclockwise' });"), [], op);
    }
    for (const op of ['delete', 'remove-member', 'purge-versions', 'DeDeleteField']) {
        assert.equal(deletes(op), true, op);
    }
});

test('the words decide, not a part of a word: a delete whose name holds view, list or show is still a delete', () => {
    for (const op of ['remove-from-list', 'delete-review', 'remove-preview', 'delete-slideshow', 'delete-view', 'purge-listings',
        'deleteViewer', 'remove-overview', 'mark-deleted', 'bulkRemoval', 'VfsDelete', 'DeDeleteRecord']) {
        assert.equal(deletes(op), true, op);
        assert.equal(missingDanger("x({ id: '" + op + "', label: 'x', icon: 'trash' });").length, 1, op);
    }
    for (const op of ['rename', 'unstar', 'removable-media', 'deletions', 'deletion-requests']) {
        assert.equal(deletes(op), false, op + ': a word that names, not one that deletes');
    }
});
