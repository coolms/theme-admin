import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { type NaviGraphNode } from '@coolms/core-angular';

import {
    NO_FLAGS, busyRefusal, busyText, confirmOf, disablingReason, emptyRefusalText, flagsOf, folderChangeRefusalText,
    folderFacts, folderMenuItems, folderNodes, isRenumbered, jobFailureText, markReadRefusalText, mayRun, newFolderNode,
    nodeLabel, offers, offersAny, readFolderJob, readFolderJobEvent, topFolderOffer, withJob,
    type FolderFlags,
} from './mail-folder-actions';

/**
 * The condition evaluation the menu uses, as the NaviGraph service does it: a field absent from the record never
 * holds, and eq, ne and in compare strictly.
 */
function holds(when: Record<string, unknown>, record: Record<string, unknown>): boolean {
    const field = when['field'];
    if (typeof field !== 'string' || !(field in record)) {
        return false;
    }
    const value = record[field];
    switch (when['op']) {
        case 'eq': return value === when['value'];
        case 'ne': return value !== when['value'];
        case 'in': return Array.isArray(when['value']) && (when['value'] as unknown[]).includes(value);
        default: return false;
    }
}
const conditions = {
    isVisible: (node: NaviGraphNode, record: Record<string, unknown>): boolean => {
        const when = node.meta['showWhen'] as Record<string, unknown> | undefined;
        return when === undefined || holds(when, record);
    },
    matchesShowWhen: (when: Record<string, unknown> | null | undefined, record: Record<string, unknown>): boolean =>
        when === null || when === undefined || holds(when, record),
};

const only = (over: Partial<FolderFlags>): FolderFlags => ({ ...NO_FLAGS, ...over });
/** One node of navi.toolbar.email.folder as the server serves it (FolderMenuContributor): title and label alike. */
function treeNode(action: string, label: string, icon: string, fact: string, sortOrder: number,
                  extra: Record<string, unknown> = {}): NaviGraphNode {
    return {
        id: action, path: `/${action}`, title: label, parentId: null, sortOrder, isActive: true, isVisible: true, children: [],
        meta: { icon, label, action, surface: 'context', resource: 'GET /api/v1/email/mailboxes',
                showWhen: { field: fact, op: 'eq', value: true }, ...extra },
    };
}

const PREVIEW = 'GET /api/v1/email/mailboxes/{mailboxId}/folders/action-preview';

/** The served tree, in its order. */
const TREE: readonly NaviGraphNode[] = [
    treeNode('new-folder', 'New folder inside', 'folder-plus', '_canCreateChild', 10),
    treeNode('rename', 'Rename', 'pencil', '_canRename', 20),
    treeNode('move', 'Move to…', 'folder-symlink', '_canRename', 30),
    treeNode('mark-read', 'Mark all as read', 'envelope-open', '_canMarkRead', 40),
    treeNode('empty', 'Empty', 'trash3', '_canEmpty', 50, { danger: true, confirm: { preview: PREVIEW, action: 'empty' } }),
    treeNode('delete', 'Delete folder', 'folder-x', '_canDelete', 60, { danger: true, confirm: { preview: PREVIEW, action: 'delete' } }),
    treeNode('new-top-folder', 'New folder', 'folder-plus', '_canCreateTop', 70, { surface: 'list' }),
];

const ids = (flags: FolderFlags, nodes: readonly NaviGraphNode[] = folderNodes(TREE)): string[] =>
    folderMenuItems(nodes, flags, conditions).map(i => i.id);

/** A served node as the server's folder tree might give it: no condition of its own. */
function served(action: string, title: string): NaviGraphNode {
    return {
        id: action, path: `/${action}`, title, parentId: null, sortOrder: 0, isActive: true, isVisible: true,
        children: [], meta: { action },
    };
}

const problem = (status: number, body: Record<string, unknown>, headers?: HttpHeaders): HttpErrorResponse =>
    new HttpErrorResponse({ status, error: body, ...(headers ? { headers } : {}) });

describe('folder actions: what the server\'s flags offer', () => {
    it('each flag offers its action and nothing else; no flag, no action', () => {
        expect(ids(only({ canMarkRead: true }))).toEqual(['mark-read']);
        expect(ids(only({ canCreateChild: true }))).toEqual(['new-folder']);
        expect(ids(only({ canRename: true }))).withContext('Move is offered with Rename').toEqual(['rename', 'move']);
        expect(ids(only({ canDelete: true }))).toEqual(['delete']);
        expect(ids(only({ canMarkRead: true, canCreateChild: true, canRename: true })))
            .withContext('in the tree\'s order').toEqual(['new-folder', 'rename', 'move', 'mark-read']);
        expect(ids(NO_FLAGS)).toEqual([]);
    });

    it('a busy folder runs none of its actions, and under a tree read by can* it shows none', () => {
        const all = only({ canMarkRead: true, canCreateChild: true, canRename: true, canDelete: true, canEmpty: true });

        expect(ids({ ...all, busy: 'mark-read' })).toEqual([]);
        expect(ids(withJob(all, 'mark-read'))).withContext('a job started here').toEqual([]);
        expect(withJob(all, 'mark-read').busy).toBe('mark-read');
        expect(withJob(only({ busy: 'empty' }), null).busy).withContext('the tree\'s own busy stays').toBe('empty');
        for (const action of ['mark-read', 'new-folder', 'rename']) {
            expect(mayRun(withJob(all, 'empty'), action)).withContext(action).toBeFalse();
        }
    });

    it('a served node with no condition of its own is still gated by its flag', () => {
        const nodes = [served('mark-read', 'Mark all as read'), served('rename', 'Rename')];

        expect(ids(only({ canRename: true }), nodes)).toEqual(['rename']);
        expect(ids(only({ canMarkRead: true }), nodes)).toEqual(['mark-read']);
        expect(ids(NO_FLAGS, nodes)).toEqual([]);
    });

    it('Empty and Delete are offered only where their flags are true, both in the danger style', () => {
        const nodes = [served('delete', 'Delete'), served('empty', 'Empty'), served('mark-read', 'Mark all as read')];

        expect(ids(only({ canDelete: true, canEmpty: true, canMarkRead: true }), nodes)).toEqual(['delete', 'empty', 'mark-read']);
        expect(ids(only({ canDelete: true, canMarkRead: true }), nodes)).withContext('canEmpty false').toEqual(['delete', 'mark-read']);
        expect(ids(only({ canEmpty: true }))).withContext('the served tree').toEqual(['empty']);
        expect(folderMenuItems(folderNodes(TREE), only({ canDelete: true }), conditions)[0].danger).toBeTrue();
        expect(ids(only({ canEmpty: true, busy: 'mark-read' }))).withContext('busy').toEqual([]);
        expect(folderMenuItems(folderNodes(TREE), only({ canEmpty: true }), conditions)[0].danger).toBeTrue();
    });

    it('the tree\'s flags are read strictly: only true offers, and an unknown busy is none', () => {
        expect(flagsOf({})).toEqual(NO_FLAGS);
        expect(flagsOf({ canMarkRead: 'yes' as unknown as boolean, busy: 'sleep' as unknown as null })).toEqual(NO_FLAGS);
        expect(flagsOf({ canRename: true, busy: 'mark-read' })).toEqual(only({ canRename: true, busy: 'mark-read' }));
    });

    it('the menu is the served tree as given: none served, no item and no New folder; no stand-in of the page\'s own', () => {
        expect(folderNodes([])).toEqual([]);
        expect(ids(only({ canRename: true, canDelete: true }), folderNodes([]))).toEqual([]);
        expect(newFolderNode(folderNodes([]))).toBeNull();
        expect(newFolderNode(folderNodes(TREE))?.meta['label']).toBe('New folder');
        expect(folderNodes([served('rename', 'Rename')]).map(n => n.title)).toEqual(['Rename']);
        expect(newFolderNode([served('rename', 'Rename')])).toBeNull();
    });

    it('each item is drawn by the node\'s label, its title only when it has none', () => {
        const items = folderMenuItems(folderNodes(TREE), only({ canRename: true, canDelete: true }), conditions);
        expect(items.map(i => i.label)).toEqual(['Rename', 'Move to…', 'Delete folder']);
        const titled = { ...TREE[1], title: 'Rename this folder', meta: { ...TREE[1].meta, label: 'Rename' } };
        expect(nodeLabel(titled)).toBe('Rename');
        expect(nodeLabel(served('rename', 'Rename this folder'))).toBe('Rename this folder');
    });

    it('a confirmed action is the one the node\'s meta.confirm names; a node without it, or a malformed one, has none', () => {
        expect(confirmOf(TREE, 'empty')).toEqual({ action: 'empty' });
        expect(confirmOf(TREE, 'delete')).toEqual({ action: 'delete' });
        expect(confirmOf(TREE, 'rename')).toBeNull();
        expect(confirmOf([], 'empty')).toBeNull();
        const odd = [treeNode('empty', 'Empty', 'trash3', '_canEmpty', 50, { confirm: { action: 'format-disk' } })];
        expect(confirmOf(odd, 'empty')).toBeNull();
        expect(confirmOf([treeNode('empty', 'Empty', 'trash3', '_canEmpty', 50, { confirm: 'yes' })], 'empty')).toBeNull();
    });
});

describe('folder actions: offers show, can* runs, disabledBy says why', () => {
    const SAID = 'This mailbox is shared with you to read only.';
    const readOnlyEntry = { when: { field: '_mailboxReadOnly', op: 'eq', value: true }, reason: 'mailbox-read-only', reasonText: SAID };
    const OFFERS: readonly NaviGraphNode[] = [
        treeNode('new-folder', 'New folder inside', 'folder-plus', '_offersCreateChild', 10, { disabledBy: [readOnlyEntry] }),
        treeNode('rename', 'Rename', 'pencil', '_offersRename', 20, { disabledBy: [readOnlyEntry] }),
        treeNode('move', 'Move to…', 'folder-symlink', '_offersRename', 30, { disabledBy: [readOnlyEntry] }),
        treeNode('mark-read', 'Mark all as read', 'envelope-open', '_offersMarkRead', 40, { disabledBy: [readOnlyEntry] }),
        treeNode('new-top-folder', 'New folder', 'folder-plus', '_offersCreateTop', 70, { surface: 'list', disabledBy: [readOnlyEntry] }),
    ];
    /** A read-only delegate's folder: nothing it may run, what the owner may do as its offers. */
    const delegate = flagsOf({ offers: { createChild: true, rename: true, markRead: true } }, true);

    it('a node\'s offers are read strictly; a tree with none offers what the can* flags say', () => {
        expect(flagsOf({ offers: { rename: true, delete: 'yes' as unknown as boolean } }).offers)
            .toEqual({ createChild: false, rename: true, delete: false, empty: false, markRead: false });
        expect(flagsOf({ canRename: true }).offers).withContext('none served').toBeNull();
        expect(offers(flagsOf({ canRename: true }), 'move')).withContext('can* stands in').toBeTrue();
        expect(flagsOf({}, true).readOnly).toBeTrue();
    });

    it('the facts carry the offers, the can* flags and the read-only mark; busy keeps the offers and turns can* off', () => {
        const facts = folderFacts(delegate);

        expect(facts['_offersRename']).toBeTrue();
        expect(facts['_canRename']).toBeFalse();
        expect(facts['_mailboxReadOnly']).toBeTrue();
        const owner = flagsOf({ canRename: true, offers: { rename: true } });
        const busy = folderFacts(withJob(owner, 'empty'));
        expect(busy['_offersRename']).withContext('what the folder offers stays').toBeTrue();
        expect(busy['_canRename']).withContext('what may run now').toBeFalse();
        expect(busy['_busy']).toBe('empty');
        expect(folderFacts(owner)['_busy']).withContext('no job: the empty string the tree declares').toBe('');
    });

    it('a free folder is not greyed by the tree\'s busy condition; a busy one is, in the tree\'s words', () => {
        const busyWhen = { when: { field: '_busy', op: 'ne', value: '' }, reason: 'folder-busy',
                           reasonText: 'This folder is busy with another change. Try again when it ends.' };
        const rename = treeNode('rename', 'Rename', 'pencil', '_offersRename', 20, { disabledBy: [busyWhen] });
        const owner = flagsOf({ canRename: true, offers: { rename: true } });

        const free = folderMenuItems([rename], owner, conditions);
        expect(free.map(i => i.id)).toEqual(['rename']);
        expect(free[0].disabled).withContext('a free folder runs it').toBeFalsy();
        expect(free[0].refusal).toBeUndefined();
        const busy = folderMenuItems([rename], withJob(owner, 'empty'), conditions);
        expect(busy[0].disabled).toBeTrue();
        expect(busy[0].refusal).toBe('This folder is busy with another change. Try again when it ends.');
    });

    it('a busy folder still offers something, so its row keeps its tab stop and its menu opens by key', () => {
        const owner = flagsOf({ canDelete: true, offers: { delete: true } });

        expect(offersAny(withJob(owner, 'delete'))).toBeTrue();
        expect(offersAny(withJob(NO_FLAGS, 'delete'))).withContext('a folder offering nothing stays out').toBeFalse();
    });

    it('a busy folder\'s menu: what it offers, each greyed with the job\'s reason', () => {
        const owner = flagsOf({ canRename: true, canMarkRead: true, offers: { rename: true, markRead: true } });
        const items = folderMenuItems(OFFERS, withJob(owner, 'empty'), conditions);

        expect(items.map(i => i.id)).toEqual(['rename', 'move', 'mark-read']);
        expect(items.map(i => [i.disabled, i.refusal])).toEqual(items.map(() => [true, busyText('empty')]));
    });

    it('offers decides what shows, can* what runs', () => {
        expect(offers(delegate, 'rename')).toBeTrue();
        expect(mayRun(delegate, 'rename')).toBeFalse();
        expect(mayRun(only({ canRename: true }), 'move')).toBeTrue();
        expect(mayRun(only({ canRename: true, busy: 'empty' }), 'rename')).withContext('busy').toBeFalse();
        expect(offersAny(delegate)).toBeTrue();
        expect(offersAny(only({ canDelete: true }))).withContext('Delete alone still opens the row\'s menu').toBeTrue();
        expect(offersAny(NO_FLAGS)).toBeFalse();
    });

    it('a read-only delegate\'s menu: the owner\'s actions, each disabled with the served reason', () => {
        const items = folderMenuItems(OFFERS, delegate, conditions);

        expect(items.map(i => i.id)).toEqual(['new-folder', 'rename', 'move', 'mark-read']);
        expect(items.map(i => [i.disabled, i.refusal])).toEqual(items.map(() => [true, SAID]));
    });

    it('an owner\'s menu under the same nodes: enabled, no reason', () => {
        const owner = flagsOf({ canRename: true, offers: { rename: true } });
        const items = folderMenuItems(OFFERS, owner, conditions);

        expect(items.map(i => i.id)).toEqual(['rename', 'move']);
        expect(items.some(i => i.disabled === true || i.refusal !== undefined)).toBeFalse();
    });

    it('shown but not runnable with no condition saying why: disabled with the one generic reason, never runnable', () => {
        const odd = flagsOf({ offers: { rename: true } });
        const items = folderMenuItems([treeNode('rename', 'Rename', 'pencil', '_offersRename', 20)], odd, conditions);

        expect(items).toEqual([jasmine.objectContaining({ id: 'rename', disabled: true, refusal: 'Not available right now' })]);
    });

    it('disabledBy: the first entry that holds wins; disabledWhen when there is no list; a blank sentence is the generic one', () => {
        const node = treeNode('rename', 'Rename', 'pencil', '_offersRename', 20, {
            disabledBy: [
                { when: { field: '_held', op: 'eq', value: true }, reasonText: 'Held.' },
                { when: { field: '_mailboxReadOnly', op: 'eq', value: true }, reasonText: '  Read only.  ' },
                { when: { field: '_mailboxReadOnly', op: 'eq', value: true }, reasonText: 'Second.' },
            ],
        });
        expect(disablingReason(node, { _mailboxReadOnly: true }, conditions)).toBe('Read only.');
        expect(disablingReason(node, { _held: true, _mailboxReadOnly: true }, conditions)).toBe('Held.');
        expect(disablingReason(node, {}, conditions)).toBeNull();

        const single = treeNode('rename', 'Rename', 'pencil', '_offersRename', 20, {
            disabledWhen: { field: '_mailboxReadOnly', op: 'eq', value: true }, disabledReasonText: ' ',
        });
        expect(disablingReason(single, { _mailboxReadOnly: true }, conditions)).toBe('Not available right now');
    });

    it('New folder at the foot: shown by offersCreateTop, disabled with the served reason when read only', () => {
        expect(topFolderOffer(OFFERS, { canCreateTop: false, offersCreateTop: true, readOnly: true }, conditions))
            .toEqual({ label: 'New folder', disabledReason: SAID });
        expect(topFolderOffer(OFFERS, { canCreateTop: true, offersCreateTop: true, readOnly: false }, conditions))
            .toEqual({ label: 'New folder', disabledReason: null });
        expect(topFolderOffer(OFFERS, { canCreateTop: false, offersCreateTop: false, readOnly: false }, conditions)).toBeNull();
        expect(topFolderOffer(folderNodes(TREE), { canCreateTop: false, offersCreateTop: true, readOnly: true }, conditions))
            .withContext('the tree seeded before the offers shows it by _canCreateTop: hidden').toBeNull();
    });
});

describe('folder actions: what is said', () => {
    it('a job that failed says its reason, each in its own sentence', () => {
        const said = ['server-failed', 'folder-not-found', 'renumbered', 'other']
            .map(reason => jobFailureText({ action: 'mark-read', reason }, 'Projects'));

        expect(new Set(said).size).withContext('four different sentences').toBe(4);
        expect(jobFailureText({ action: 'mark-read', reason: null }, 'Projects')).withContext('no reason: the plain one')
            .toBe(said[3]);
        said.forEach(s => expect(s).toContain('Projects'));
        expect(said[0]).toContain('did not finish');
        expect(said[1]).toContain('no longer on the mail server');
        expect(said[2]).toContain('renumbered');
    });

    it('a folder refusal says the server\'s detail as given; one without says Not available right now; a fault the generic sentence', () => {
        const busy = problem(409, { type: '/errors/email/folder-busy', action: 'empty', detail: 'Empty is running in this folder.' });
        expect(busyRefusal(busy)).withContext('the code still drives behaviour').toBe('empty');
        expect(markReadRefusalText(busy, 'Trash')).toBe('Empty is running in this folder.');
        expect(folderChangeRefusalText(busy)).toBe('Empty is running in this folder.');
        expect(emptyRefusalText(problem(409, { type: '/errors/email/mailbox-held', detail: 'Said by the server.' }), 'Trash')).toBe('Said by the server.');
        expect(folderChangeRefusalText(problem(422, { type: '/errors/email/folder-parent-invalid' }))).toBe('Not available right now');
        expect(folderChangeRefusalText(problem(500, { detail: 'internals' }))).toBe('Something went wrong. Try again.');
        expect(emptyRefusalText(problem(502, {}), 'Trash')).toBe('Something went wrong. Try again.');
        expect(busyText(null)).toBe('Another action is running in this folder.');
        expect(busyRefusal(problem(404, { type: '/errors/email/folder-not-found' }))).toBeUndefined();
        expect(isRenumbered(problem(409, { type: '/errors/email/folder-renumbered' }))).toBeTrue();
        expect(isRenumbered(problem(409, { type: '/errors/email/mailbox-held' }))).toBeFalse();
    });

    it('a failed Empty says its reason, each in its own sentence', () => {
        const said = ['server-failed', 'folder-not-found', 'renumbered', null]
            .map(reason => jobFailureText({ action: 'empty', reason }, 'Spam'));

        expect(new Set(said).size).toBe(4);
        said.forEach(s => expect(s).toContain('Spam'));
    });

    it('a failed job says the server\'s sentence as given; without one, the action\'s plain failure', () => {
        expect(jobFailureText({ action: 'empty', reason: 'renumbered', reasonText: 'Said by the server.' }, 'Trash')).toBe('Said by the server.');
        expect(jobFailureText({ action: 'empty', reason: 'something-new', reasonText: null }, 'Trash')).toBe('Emptying Trash did not finish.');
        expect(readFolderJob({ jobId: 'j', mailboxId: 'mb', folder: 'F', action: 'empty', outcome: 'failed', count: 0, reason: 'x', reasonText: 'Sentence.' })?.reasonText)
            .toBe('Sentence.');
    });

    it('the realtime end of a job is read strictly', () => {
        const evt = { type: 'mail.folders.job', mailboxId: 'mb1', jobId: 'j1', folder: 'INBOX', action: 'mark-read',
            outcome: 'failed', count: 3, reason: 'renumbered' };

        expect(readFolderJobEvent(evt)).toEqual({ ...evt, type: 'mail.folders.job', action: 'mark-read', outcome: 'failed', reasonText: null });
        expect(readFolderJobEvent({ ...evt, outcome: 'running' })).withContext('a job ends: done or failed').toBeNull();
        expect(readFolderJobEvent({ ...evt, action: 'shred' })).toBeNull();
        expect(readFolderJobEvent({ ...evt, jobId: 7 })).toBeNull();
    });
});
