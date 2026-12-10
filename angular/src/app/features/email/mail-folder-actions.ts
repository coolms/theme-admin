import { HttpErrorResponse } from '@angular/common/http';
import { type NaviGraphNode } from '@coolms/core-angular';
import { type ContextMenuItem, UNWORDED_REASON } from '@coolms/ui-angular';

import { type EmailFolderTreeNodeDto, type FolderJobAction, type FolderJobDto, type FolderJobReason } from './email.types';
import { actionOf, type NodeConditions } from './message-actions';
import { refusalWords, sentenceOf } from './server-words';

/** The tree whose nodes are the actions on a folder: a folder row's menu, and New folder at the foot of the list. */
export const FOLDER_TOOLBAR_TREE = 'navi.toolbar.email.folder';

/** The actions on a folder this page can run. */
export type FolderAction = 'mark-read' | 'new-folder' | 'rename' | 'move' | 'empty' | 'delete';

/** The list-level action: a folder at the top level. */
export const NEW_TOP_FOLDER = 'new-top-folder';

/** The five actions a folder offers, as the tree names them in a node's `offers`. */
export type FolderOfferKey = 'createChild' | 'rename' | 'delete' | 'empty' | 'markRead';

/** What a folder offers: the actions its menu shows, each one enabled only where the caller may run it. */
export type FolderOffers = Readonly<Record<FolderOfferKey, boolean>>;

/** Each action this page runs on a folder row, and the key of the five that shows it (offers) and runs it (can*). */
const OFFER_OF: Readonly<Record<FolderAction, FolderOfferKey>> = {
    'mark-read': 'markRead',
    'new-folder': 'createChild',
    rename: 'rename',
    move: 'rename',
    empty: 'empty',
    delete: 'delete',
};

/** Each of the five, and the server's flag that says the caller may run it. */
const CAN_OF: Readonly<Record<FolderOfferKey, 'canCreateChild' | 'canRename' | 'canDelete' | 'canEmpty' | 'canMarkRead'>> = {
    createChild: 'canCreateChild',
    rename: 'canRename',
    delete: 'canDelete',
    empty: 'canEmpty',
    markRead: 'canMarkRead',
};

const OFFER_KEYS: readonly FolderOfferKey[] = ['createChild', 'rename', 'delete', 'empty', 'markRead'];

export const FOLDER_ACTIONS_HANDLED: ReadonlySet<string> = new Set<FolderAction>(['mark-read', 'new-folder', 'rename', 'move', 'empty', 'delete']);

/**
 * A folder's flags as the tree gives them: can* is what the caller may run; `offers` is what its menu shows (null: the
 * tree served none, so the can* flags); `readOnly`, the mailbox is shared with the caller to read only.
 */
export type FolderFlags = Required<Pick<EmailFolderTreeNodeDto,
    'canCreateChild' | 'canRename' | 'canDelete' | 'canEmpty' | 'canMarkRead'>> & {
    readonly busy: FolderJobAction | null;
    readonly offers?: FolderOffers | null;
    readonly readOnly?: boolean;
};

/** No flags: nothing offered. What a folder the tree does not describe (or an older server) has. */
export const NO_FLAGS: FolderFlags = {
    canCreateChild: false, canRename: false, canDelete: false, canEmpty: false, canMarkRead: false, busy: null,
    offers: null, readOnly: false,
};

const isJobAction = (v: unknown): v is FolderJobAction => v === 'mark-read' || v === 'empty' || v === 'delete';

/** A node's `offers`, read strictly (only `true` offers), or null when the tree serves none for it. */
function offersOf(raw: unknown): FolderOffers | null {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
        return null;
    }
    const given = raw as Record<string, unknown>;

    return {
        createChild: given['createChild'] === true,
        rename: given['rename'] === true,
        delete: given['delete'] === true,
        empty: given['empty'] === true,
        markRead: given['markRead'] === true,
    };
}

/**
 * A tree node's flags, read strictly: only `true` offers, and a busy that is not a known job is none. `readOnly` is the
 * mailbox's (the tree's `readOnly`, or the caller's access to it).
 */
export function flagsOf(node: Partial<EmailFolderTreeNodeDto>, readOnly = false): FolderFlags {
    return {
        canCreateChild: node.canCreateChild === true,
        canRename: node.canRename === true,
        canDelete: node.canDelete === true,
        canEmpty: node.canEmpty === true,
        canMarkRead: node.canMarkRead === true,
        busy: isJobAction(node.busy) ? node.busy : null,
        offers: offersOf(node.offers),
        readOnly,
    };
}

/** What the folder's menu shows: its served offers, or its can* flags where the tree serves none. */
export function offered(flags: FolderFlags): FolderOffers {
    if (flags.offers !== null && flags.offers !== undefined) {
        return flags.offers;
    }

    return {
        createChild: flags.canCreateChild,
        rename: flags.canRename,
        delete: flags.canDelete,
        empty: flags.canEmpty,
        markRead: flags.canMarkRead,
    };
}

/**
 * Whether the folder offers anything at all, busy or not: a busy folder's offers show greyed, so its row stays in the
 * tab order and its menu opens by key; a row with nothing stays out of it.
 */
export function offersAny(flags: FolderFlags): boolean {
    const shown = offered(flags);

    return OFFER_KEYS.some(k => shown[k]);
}

/**
 * A folder's flags with a job this page knows runs on it (started here, before the tree is read again): busy with
 * that job. While busy, it still offers what it offers (shown greyed, with the job's reason), and the caller may run
 * none of it.
 */
export function withJob(flags: FolderFlags, running: FolderJobAction | null): FolderFlags {
    const busy = running ?? flags.busy;

    return busy === null ? flags : {
        ...flags, canCreateChild: false, canRename: false, canDelete: false, canEmpty: false, canMarkRead: false, busy,
    };
}

/**
 * What the folder tree's conditions read about a folder: `_offers*` (what shows), `_can*` (what the caller may run;
 * read by a tree seeded before the offers), `_mailboxReadOnly` and `_busy`: the job running on the folder, or ''
 * when none runs, as the tree's header declares it (its conditions compare strictly, so a null is not '').
 */
export function folderFacts(flags: FolderFlags): Record<string, boolean | string> {
    const free = flags.busy === null;
    const shown = offered(flags);

    return {
        _offersCreateChild: shown.createChild,
        _offersRename: shown.rename,
        _offersDelete: shown.delete,
        _offersEmpty: shown.empty,
        _offersMarkRead: shown.markRead,
        _canCreateChild: free && flags.canCreateChild,
        _canRename: free && flags.canRename,
        _canDelete: free && flags.canDelete,
        _canEmpty: free && flags.canEmpty,
        _canMarkRead: free && flags.canMarkRead,
        _mailboxReadOnly: flags.readOnly === true,
        _busy: flags.busy ?? '',
    };
}

/** Whether the folder's menu shows this action (its offers), busy or not: a busy folder shows it greyed. */
export function offers(flags: FolderFlags, action: string): boolean {
    if (!FOLDER_ACTIONS_HANDLED.has(action)) {
        return false;
    }

    return offered(flags)[OFFER_OF[action as FolderAction]];
}

/** Whether the caller may run this action on the folder (its can* flag): never while it is busy. */
export function mayRun(flags: FolderFlags, action: string): boolean {
    if (flags.busy !== null || !FOLDER_ACTIONS_HANDLED.has(action)) {
        return false;
    }

    return flags[CAN_OF[OFFER_OF[action as FolderAction]]] === true;
}

/**
 * Why a node is disabled for these facts, or null when it is not: the first `disabledBy` entry whose `when` holds,
 * with its served `reasonText`; else `disabledWhen` with `disabledReasonText`. A reason given without words is the
 * one generic reason.
 */
export function disablingReason(
    node: NaviGraphNode,
    facts: Record<string, unknown>,
    conditions: Pick<NodeConditions, 'matchesShowWhen'>,
): string | null {
    const worded = (text: unknown): string => (typeof text === 'string' && text.trim() !== '' ? text.trim() : UNWORDED_REASON);
    const list = node.meta['disabledBy'];
    if (Array.isArray(list)) {
        for (const entry of list) {
            if (typeof entry !== 'object' || entry === null) {
                continue;
            }
            const when = (entry as Record<string, unknown>)['when'];
            if (typeof when === 'object' && when !== null && conditions.matchesShowWhen(when as Record<string, unknown>, facts)) {
                return worded((entry as Record<string, unknown>)['reasonText']);
            }
        }
    }
    const single = node.meta['disabledWhen'];
    if (typeof single === 'object' && single !== null && conditions.matchesShowWhen(single as Record<string, unknown>, facts)) {
        return worded(node.meta['disabledReasonText']);
    }

    return null;
}

/**
 * New folder at the foot of the list, as the tree answers it: shown where it offers a top-level folder
 * (`offersCreateTop`, else `canCreateTop`), and disabled with the node's reason where a condition holds, or where the
 * caller may not make one while no condition says why.
 */
export interface TopFolderOffer {
    readonly label: string;
    readonly disabledReason: string | null;
}

export function topFolderOffer(
    nodes: readonly NaviGraphNode[],
    tree: { readonly canCreateTop: boolean; readonly offersCreateTop: boolean; readonly readOnly: boolean },
    conditions: Pick<NodeConditions, 'isVisible' | 'matchesShowWhen'>,
): TopFolderOffer | null {
    const node = newFolderNode(nodes);
    const facts = { _offersCreateTop: tree.offersCreateTop, _canCreateTop: tree.canCreateTop, _mailboxReadOnly: tree.readOnly };
    if (!tree.offersCreateTop || node === null || !conditions.isVisible(node, facts)) {
        return null;
    }
    const reason = disablingReason(node, facts, conditions) ?? (tree.canCreateTop ? null : UNWORDED_REASON);

    return { label: nodeLabel(node), disabledReason: reason };
}


/** The nodes to draw: the server's tree as it serves it; none while it serves none. */
export function folderNodes(served: readonly NaviGraphNode[]): readonly NaviGraphNode[] {
    return served;
}

/**
 * The confirmation the node for `action` declares (`meta.confirm`): the action its preview is asked for, or null when
 * the node declares none.
 */
export function confirmOf(nodes: readonly NaviGraphNode[], action: string): { readonly action: 'empty' | 'delete' } | null {
    const confirm = nodes.find(n => actionOf(n) === action)?.meta['confirm'];
    if (typeof confirm !== 'object' || confirm === null) {
        return null;
    }
    const asked = (confirm as Record<string, unknown>)['action'];
    return asked === 'empty' || asked === 'delete' ? { action: asked } : null;
}

/** What a node is called where it is drawn: its label, else its title. */
export function nodeLabel(n: NaviGraphNode): string {
    const label = n.meta['label'];
    return typeof label === 'string' && label !== '' ? label : n.title;
}

/** The list-level node (New folder) of the nodes, or null when the tree has none. */
export function newFolderNode(nodes: readonly NaviGraphNode[]): NaviGraphNode | null {
    return nodes.find(n => actionOf(n) === NEW_TOP_FOLDER) ?? null;
}

/**
 * A folder row's menu: the nodes this page has a handler for, that the folder offers, and whose conditions the facts
 * meet, in the tree's order. An offer that is false keeps its action out whatever the node says; a busy folder shows
 * what it offers, each greyed with the job's reason. An item shown is disabled with the node's reason where one of
 * its conditions holds, and disabled where the caller may not run it while no condition says why, so a blocked
 * action is shown, never run. Separators are kept only between two items.
 */
export function folderMenuItems(
    nodes: readonly NaviGraphNode[],
    flags: FolderFlags,
    conditions: Pick<NodeConditions, 'isVisible' | 'matchesShowWhen'>,
): ContextMenuItem[] {
    const facts = folderFacts(flags);
    const items: ContextMenuItem[] = [];
    for (const n of nodes) {
        if (n.meta['type'] === 'separator') {
            if (items.length > 0 && items[items.length - 1].divider !== true) {
                items.push({ id: n.path, divider: true });
            }
            continue;
        }
        const surface = n.meta['surface'];
        if (surface === 'toolbar' || surface === 'list' || n.meta['position'] === 'list') {
            continue;
        }
        const action = actionOf(n);
        if (!offers(flags, action) || !conditions.isVisible(n, facts)) {
            continue;
        }
        const icon = n.meta['icon'];
        const reason = disablingReason(n, facts, conditions)
            ?? (flags.busy !== null ? busyText(flags.busy) : mayRun(flags, action) ? null : UNWORDED_REASON);
        items.push({
            id: action, label: nodeLabel(n),
            ...(typeof icon === 'string' && icon !== '' ? { icon } : {}),
            ...(n.meta['danger'] === true ? { danger: true } : {}),
            ...(reason !== null ? { disabled: true, refusal: reason } : {}),
        });
    }
    while (items.length > 0 && items[items.length - 1].divider === true) {
        items.pop();
    }

    return items;
}

/** Each job's name, as the menu and the busy row say it. */
const JOB_NAMES: Readonly<Record<FolderJobAction, string>> = {
    'mark-read': 'Mark all as read',
    empty: 'Empty',
    delete: 'Delete',
};

/** A job's name; any other action is "Another action". */
export function jobName(action: string | null | undefined): string {
    return isJobAction(action) ? JOB_NAMES[action] : 'Another action';
}

/** What a busy folder says: the action running on it. */
export function busyText(action: string | null | undefined): string {
    return `${jobName(action)} is running in this folder.`;
}

const isReason = (v: unknown): v is FolderJobReason =>
    v === 'server-failed' || v === 'folder-not-found' || v === 'renumbered';

/** Why a Mark all as read failed, in a sentence, by the server's reason code. */
const MARK_READ_FAILURES: Readonly<Record<FolderJobReason, (name: string) => string>> = {
    'server-failed': name => `The mail server did not finish marking the messages in ${name} as read.`,
    'folder-not-found': name => `${name} is no longer on the mail server, so its messages were not all marked read.`,
    renumbered: name => `The mail server renumbered the messages in ${name} while they were being marked read; `
        + 'some may still be unread.',
};

/** Why an Empty failed, in a sentence, by the server's reason code. */
const EMPTY_FAILURES: Readonly<Record<FolderJobReason, (name: string) => string>> = {
    'server-failed': name => `The mail server did not finish emptying ${name}; some messages may still be there.`,
    'folder-not-found': name => `${name} is no longer on the mail server, so it was not emptied.`,
    renumbered: name => `The mail server renumbered the messages in ${name} while it was being emptied; `
        + 'nothing more was removed.',
};

/** A failed job in a sentence: the server's sentence for its reason as given, else a plain failure of the action. */
export function jobFailureText(job: Pick<FolderJobDto, 'action' | 'reason' | 'reasonText'>, name: string): string {
    const said = sentenceOf(job.reasonText);
    if (said !== null) {
        return said;
    }
    if (job.action === 'mark-read') {
        return isReason(job.reason) ? MARK_READ_FAILURES[job.reason](name) : `Marking the messages in ${name} as read did not finish.`;
    }
    if (job.action === 'empty') {
        return isReason(job.reason) ? EMPTY_FAILURES[job.reason](name) : `Emptying ${name} did not finish.`;
    }

    return `${jobName(job.action)} did not finish in ${name}.`;
}

/** The problem's last segment and its fields, from a refused folder call. */
function problemFields(err: unknown): { kind: string | null; fields: Record<string, unknown> } {
    const body = err instanceof HttpErrorResponse && typeof err.error === 'object' && err.error !== null
        ? err.error as Record<string, unknown>
        : {};
    const type = body['type'];
    const kind = typeof type === 'string' && type.includes('/errors/email/') ? type.slice(type.lastIndexOf('/') + 1) : null;

    return { kind, fields: body };
}

/** A refused folder call's running job (folder-busy), or undefined when it is not that refusal. */
export function busyRefusal(err: unknown): string | null | undefined {
    const { kind, fields } = problemFields(err);
    if (kind !== 'folder-busy') {
        return undefined;
    }

    return typeof fields['action'] === 'string' ? fields['action'] : null;
}

/** Why the server refused a folder create, rename or move: its detail as given, or the generic sentence for a fault. */
export function folderChangeRefusalText(err: unknown): string {
    return refusalWords(err);
}

/** Why Mark all as read did not start: the server's detail as given, or the generic sentence for a fault. */
export function markReadRefusalText(err: unknown, _name: string): string {
    return refusalWords(err);
}

/** A refusal is the folder renumbered since its preview (409 folder-renumbered): the preview is asked again. */
export function isRenumbered(err: unknown): boolean {
    return problemFields(err).kind === 'folder-renumbered';
}

/** Why Empty, or its preview, was refused: the server's detail as given, or the generic sentence for a fault. */
export function emptyRefusalText(err: unknown, _name: string): string {
    return refusalWords(err);
}

/** The realtime end of a folder job, on the person's mail channel. */
export interface MailFolderJobEvent extends FolderJobDto {
    readonly type: 'mail.folders.job';
    readonly outcome: 'done' | 'failed';
}

/** The event, read strictly: anything not in its shape is no event. */
export function readFolderJobEvent(raw: unknown): MailFolderJobEvent | null {
    const job = readFolderJob(raw);
    if (job === null || (raw as Record<string, unknown>)['type'] !== 'mail.folders.job' || job.outcome === 'running') {
        return null;
    }

    return { ...job, type: 'mail.folders.job', outcome: job.outcome };
}

/** A job as the server answers it, read strictly; null when it is not one. */
export function readFolderJob(raw: unknown): FolderJobDto | null {
    if (typeof raw !== 'object' || raw === null) {
        return null;
    }
    const o = raw as Record<string, unknown>;
    const outcome = o['outcome'];
    if (typeof o['jobId'] !== 'string' || typeof o['mailboxId'] !== 'string' || typeof o['folder'] !== 'string'
        || !isJobAction(o['action']) || (outcome !== 'running' && outcome !== 'done' && outcome !== 'failed')) {
        return null;
    }

    return {
        jobId: o['jobId'],
        mailboxId: o['mailboxId'],
        folder: o['folder'],
        action: o['action'],
        outcome,
        count: typeof o['count'] === 'number' && Number.isInteger(o['count']) && o['count'] >= 0 ? o['count'] : 0,
        reason: typeof o['reason'] === 'string' && o['reason'] !== '' ? o['reason'] : null,
        reasonText: sentenceOf(o['reasonText']),
    };
}
