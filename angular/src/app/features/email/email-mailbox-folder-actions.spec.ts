import { Dialog } from '@angular/cdk/dialog';
import { HttpErrorResponse } from '@angular/common/http';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { Store } from '@ngxs/store';
import { NEVER, type Observable, Subject, of, throwError } from 'rxjs';
import { NaviGraphService, type NaviGraphNode } from '@coolms/core-angular';
import {
    ConfirmDialogService,
    type ContextMenuItem,
    ContextMenuService,
    DateTimeFormatService,
    DraftStoreService,
    type ToastInput,
    ToastService,
} from '@coolms/ui-angular';
import { ContactsService } from '../contacts/contacts.service';
import { CrumbNamesService } from '../../shell/crumb-names.service';
import { EmailLiveEventsService } from './email-live-events.service';
import { EmailMailboxPageComponent } from './email-mailbox.page';
import { EmailService } from './email.service';
import {
    type EmailFolderTreeDto, type EmailFolderTreeNodeDto, type EmailMailboxDto, type FolderActionPreviewDto,
    type FolderChangeDto, type FolderJobDto,
} from './email.types';
import { type FolderNameDialogData } from './folder-name-dialog.component';
import { type MailFolderJobEvent, jobFailureText } from './mail-folder-actions';
import { POLL_FIRST_MS } from './mail-folder-jobs';
import { MAIL_PREFERENCE_DEFAULTS, MailPreferencesService } from './mail-preferences.service';
import { MailboxSettingsModal } from './mailbox-settings-modal.service';

function node(folder: string, over: Partial<EmailFolderTreeNodeDto> = {}): EmailFolderTreeNodeDto {
    return {
        folder, name: folder, selectable: true, total: 4, unseen: 2, role: null, children: [], system: false,
        hasChildren: false, canCreateChild: false, canRename: false, canDelete: false, canEmpty: false, canMarkRead: false,
        busy: null, ...over,
    };
}

/** Each folder offers something different; one is busy with a job someone else started. */
const TREE: EmailFolderTreeDto = {
    folders: [
        node('INBOX', { name: 'Inbox', role: 'inbox', system: true, canMarkRead: true }),
        node('Projects', { canCreateChild: true, canRename: true }),
        node('Old', { busy: 'empty' }),
        node('Archive', { canRename: true, canDelete: true }),
    ],
    canCreateTop: true,
    held: false,
};

const running = (over: Partial<FolderJobDto> = {}): FolderJobDto => ({
    jobId: 'job-1', mailboxId: 'mb1', folder: 'INBOX', action: 'mark-read', outcome: 'running', count: 0, reason: null,
    ...over,
});

/** The showWhen evaluation of the NaviGraph service, for `eq`. */
const isVisible = (n: NaviGraphNode, record: Record<string, unknown>): boolean => {
    const when = n.meta['showWhen'] as { field: string; value: unknown } | undefined;
    return when === undefined || (when.field in record && record[when.field] === when.value);
};
/** One condition's evaluation, for `eq`: what the NaviGraph service does with disabledWhen and disabledBy. */
const matchesShowWhen = (when: Record<string, unknown> | null | undefined, record: Record<string, unknown>): boolean =>
    when !== null && when !== undefined && typeof when['field'] === 'string' && record[when['field']] === when['value'];

/** The read-only reason as the folder tree's nodes serve it (navi.toolbar.email.folder, disabledBy). */
const READ_ONLY_TEXT = 'This mailbox is shared with you to read only.';

/**
 * A mailbox shared to read only, as the tree answers it to that delegate: every can* false, each folder's offers what
 * its owner may do, offersCreateTop true and readOnly.
 */
const READ_ONLY_TREE: EmailFolderTreeDto = {
    folders: [
        node('INBOX', { name: 'Inbox', role: 'inbox', system: true, offers: { markRead: true } }),
        node('Projects', { offers: { createChild: true, rename: true, delete: true } }),
    ],
    canCreateTop: false,
    held: false,
    readOnly: true,
    offersCreateTop: true,
};

/**
 * Folder actions on the mail page: a row's menu offers exactly what the tree's flags say; Mark all as read runs as a
 * job, the row busy until its end (realtime, or read over REST while realtime is down); a refusal is said in words.
 */
describe('EmailMailboxPageComponent -- folder actions', () => {
    let treeAsked: number;
    let marks: Array<[string, string]>;
    let markAnswer: () => Observable<FolderJobDto>;
    let jobReads: string[];
    let jobAnswer: () => Observable<FolderJobDto>;
    let realtime: boolean;
    let menus: ContextMenuItem[][];
    let shown: ToastInput[];
    let errors: string[];
    let dialogs: FolderNameDialogData[];
    let creates: Array<[string, string | null]>;
    let renames: Array<[string, string, string | null]>;
    let deletes: string[];
    let previewsAsked: Array<[string, string]>;
    let previewAnswer: Partial<FolderActionPreviewDto>;
    let confirms: unknown[];
    let confirmAnswer: boolean;

    function build(tree: EmailFolderTreeDto = TREE): EmailMailboxPageComponent {
        treeAsked = 0;
        marks = [];
        jobReads = [];
        menus = [];
        shown = [];
        errors = [];
        dialogs = [];
        creates = [];
        renames = [];
        deletes = [];
        previewsAsked = [];
        confirms = [];
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: EmailService,
                    useValue: {
                        listMailboxes: () => of([{ id: 'mb1', label: 'Work' } as EmailMailboxDto]),
                        listFolders: () => of([]),
                        folderTree: () => {
                            treeAsked++;
                            return of(tree);
                        },
                        listMessages: () => of([]),
                        markFolderRead: (mailboxId: string, folder: string) => {
                            marks.push([mailboxId, folder]);
                            return markAnswer();
                        },
                        folderJob: (_mailboxId: string, jobId: string) => {
                            jobReads.push(jobId);
                            return jobAnswer();
                        },
                        createFolder: (_mailboxId: string, name: string, parent: string | null): Observable<FolderChangeDto> => {
                            creates.push([name, parent]);
                            return of({ folder: `${parent ?? ''}/${name}`, from: null });
                        },
                        renameFolder: (_mailboxId: string, folder: string, name: string, parent: string | null): Observable<FolderChangeDto> => {
                            renames.push([folder, name, parent]);
                            return of({ folder: `${parent ?? ''}/${name}`, from: folder });
                        },
                        folderActionPreview: (_mailboxId: string, folder: string, action: string): Observable<FolderActionPreviewDto> => {
                            previewsAsked.push([folder, action]);
                            return of({
                                mailboxId: 'mb1', folder, action: 'delete', title: 'Delete Archive?', body: 'Its 4 messages move to Trash.',
                                confirm: 'Delete folder', count: 4, uidCeiling: 0, uidValidity: 0, possible: true, ...previewAnswer,
                            });
                        },
                        deleteFolder: (_mailboxId: string, folder: string): Observable<FolderJobDto> => {
                            deletes.push(folder);
                            return of(running({ folder, action: 'delete' }));
                        },
                    },
                },
                { provide: MailPreferencesService, useValue: { readOrDefaults: () => of(MAIL_PREFERENCE_DEFAULTS) } },
                {
                    provide: ToastService,
                    useValue: {
                        error: (m: string): void => { errors.push(m); },
                        success: (): void => {},
                        info: (): void => {},
                        show: (t: ToastInput): number => shown.push(t),
                        dismiss: (): void => {},
                    },
                },
                { provide: Router, useValue: { events: NEVER } },
                { provide: ActivatedRoute, useValue: { queryParamMap: NEVER } },
                { provide: Store, useValue: { selectSnapshot: () => null } },
                { provide: ConfirmDialogService, useValue: { open: (d: unknown) => { confirms.push(d); return of(confirmAnswer); } } },
                { provide: DraftStoreService, useValue: {} },
                { provide: ContactsService, useValue: {} },
                { provide: DateTimeFormatService, useValue: {} },
                { provide: EmailLiveEventsService, useValue: { watch: () => NEVER, connected: () => realtime, reconnects: () => NEVER } },
                { provide: NaviGraphService, useValue: { isVisible, matchesShowWhen } },
                {
                    provide: ContextMenuService,
                    useValue: {
                        open: (_e: MouseEvent, items: ContextMenuItem[]): void => { menus.push(items); },
                        openFrom: (_o: HTMLElement, items: ContextMenuItem[]): void => { menus.push(items); },
                    },
                },
                {
                    provide: Dialog,
                    useValue: {
                        open: (_c: unknown, config: { data: FolderNameDialogData }) => {
                            dialogs.push(config.data);
                            return { closed: NEVER };
                        },
                    },
                },
                { provide: CrumbNamesService, useValue: { setTail: (): void => {} } },
                { provide: MailboxSettingsModal, useValue: {} },
            ],
        });
        const page = TestBed.runInInjectionContext(() => new EmailMailboxPageComponent());
        built.push(page);
        page.loadMailboxes();

        return page;
    }

    /** Every page built in a case: its jobs are stopped after it, so no timer reads on into the next spec. */
    let built: EmailMailboxPageComponent[] = [];
    afterEach(() => {
        built.forEach(page => page.folderJobs.stop());
        built = [];
    });

    beforeEach(() => {
        previewAnswer = {};
        confirmAnswer = true;
        realtime = true;
        markAnswer = () => of(running());
        jobAnswer = () => of(running());
    });

    /** The menu a folder opens, or null when it opens none. */
    const menuOf = (page: EmailMailboxPageComponent, folder: string): string[] | null => {
        const before = menus.length;
        page.onFolderMenu({ folder, event: new MouseEvent('contextmenu'), opener: null });
        return menus.length === before ? null : menus[menus.length - 1].map(i => i.id);
    };
    const busyOf = (page: EmailMailboxPageComponent, folder: string): string | null =>
        page.railRows().find(r => r.folder.folder === folder)?.flags?.busy ?? null;
    const hear = (page: EmailMailboxPageComponent, over: Partial<FolderJobDto>): void => {
        const evt: MailFolderJobEvent = { ...running(over), type: 'mail.folders.job', outcome: over.outcome === 'failed' ? 'failed' : 'done' };
        (page as unknown as { onFolderJob(e: MailFolderJobEvent): void }).onFolderJob(evt);
    };

    /** The folder action tree as the server serves it: its action names, context surface, and the list-level node. */
    const served = (action: string, label: string, fact: string, order: number, extra: Record<string, unknown> = {}): NaviGraphNode => ({
        id: `folder/${action}`, path: `/${action}`, title: label, parentId: null, sortOrder: order, isActive: true, isVisible: true,
        children: [],
        meta: { action, label, icon: 'folder', surface: 'context', showWhen: { field: fact, op: 'eq', value: true }, ...extra },
    });
    const SERVED_TREE: NaviGraphNode[] = [
        served('new-folder', 'New folder', '_canCreateChild', 10),
        served('rename', 'Rename', '_canRename', 20),
        served('move', 'Move', '_canRename', 30),
        served('mark-read', 'Mark all as read', '_canMarkRead', 40),
        served('empty', 'Empty', '_canEmpty', 50, { danger: true }),
        served('delete', 'Delete folder', '_canDelete', 60, { danger: true }),
        served('new-top-folder', 'New folder', '_canCreateTop', 70, { surface: 'list', icon: 'folder-plus' }),
    ];

    it('with the tree the server serves: its names reach the menus, New folder stands below the list', () => {
        const page = build();
        page.folderActionNodes.set(SERVED_TREE);

        expect(menuOf(page, 'INBOX')).toEqual(['mark-read']);
        expect(menuOf(page, 'Projects')).toEqual(['new-folder', 'rename', 'move']);
        expect(menuOf(page, 'Archive')).toEqual(['rename', 'move', 'delete']);
        expect(menuOf(page, 'Old')).withContext('busy: no menu opens').toBeNull();
        expect(page.newFolderLabel()).toBe('New folder');
        expect(menus[1].map(i => i.label)).withContext('drawn by each node\'s label').toEqual(['New folder', 'Rename', 'Move']);

        page.onFolderAction('new-folder', 'Projects');
        expect(dialogs.length).withContext('New folder inside opens its dialog').toBe(1);
    });

    /** The tree as seeded with the offers: each action shown by its offer, disabled while the mailbox is read only. */
    const blocked = { disabledBy: [{ when: { field: '_mailboxReadOnly', op: 'eq', value: true }, reason: 'mailbox-read-only', reasonText: READ_ONLY_TEXT }] };
    const OFFERS_TREE: NaviGraphNode[] = [
        served('new-folder', 'New folder inside', '_offersCreateChild', 10, blocked),
        served('rename', 'Rename', '_offersRename', 20, blocked),
        served('move', 'Move', '_offersRename', 30, blocked),
        served('mark-read', 'Mark all as read', '_offersMarkRead', 40, blocked),
        served('empty', 'Empty', '_offersEmpty', 50, { danger: true, ...blocked }),
        served('delete', 'Delete folder', '_offersDelete', 60, { danger: true, ...blocked }),
        served('new-top-folder', 'New folder', '_offersCreateTop', 70, { surface: 'list', icon: 'folder-plus', ...blocked }),
    ];

    it('a mailbox shared to read only: the owner\'s actions are shown disabled with the served reason, and none runs', () => {
        const page = build(READ_ONLY_TREE);
        page.folderActionNodes.set(OFFERS_TREE);

        expect(menuOf(page, 'Projects')).toEqual(['new-folder', 'rename', 'move', 'delete']);
        const items = menus[menus.length - 1];
        expect(items.every(i => i.disabled === true)).withContext('every item disabled').toBeTrue();
        expect(items.map(i => i.refusal)).withContext('each says the served reason')
            .toEqual([READ_ONLY_TEXT, READ_ONLY_TEXT, READ_ONLY_TEXT, READ_ONLY_TEXT]);
        expect(menuOf(page, 'INBOX')).toEqual(['mark-read']);
        expect(page.topFolder()).toEqual({ label: 'New folder', disabledReason: READ_ONLY_TEXT });

        page.onFolderAction('rename', 'Projects');
        page.onFolderAction('new-folder', 'Projects');
        page.onFolderAction('mark-read', 'INBOX');
        page.onFolderAction('delete', 'Projects');
        page.createTopFolder();
        expect(dialogs).withContext('no dialog opens').toEqual([]);
        expect(marks).withContext('no job starts').toEqual([]);
        expect(previewsAsked).withContext('no preview is asked').toEqual([]);
    });

    it('an owner sees the offers tree exactly as before: every item enabled, New folder pressable', () => {
        const page = build();
        page.folderActionNodes.set(OFFERS_TREE);

        expect(menuOf(page, 'Projects')).toEqual(['new-folder', 'rename', 'move']);
        expect(menus[menus.length - 1].some(i => i.disabled === true)).toBeFalse();
        expect(page.topFolder()).toEqual({ label: 'New folder', disabledReason: null });

        page.onFolderAction('rename', 'Projects');
        expect(dialogs.length).toBe(1);
    });

    it('read only under the tree seeded before the offers: nothing is shown, so nothing is offered that would be refused', () => {
        const page = build(READ_ONLY_TREE);
        page.folderActionNodes.set(SERVED_TREE);

        expect(menuOf(page, 'Projects')).toBeNull();
        expect(menuOf(page, 'INBOX')).toBeNull();
        expect(page.newFolderLabel()).toBeNull();
    });

    it('no tree served: no row opens a menu and there is no New folder; the page has no tree of its own', () => {
        const page = build();

        expect(menuOf(page, 'INBOX')).toBeNull();
        expect(menuOf(page, 'Projects')).toBeNull();
        expect(page.newFolderLabel()).toBeNull();
    });

    it('each row offers exactly what its flags say, a busy folder none; an action not offered does nothing', () => {
        const page = build();
        page.folderActionNodes.set(SERVED_TREE);

        expect(menuOf(page, 'INBOX')).toEqual(['mark-read']);
        expect(menuOf(page, 'Projects')).toEqual(['new-folder', 'rename', 'move']);
        expect(menuOf(page, 'Old')).withContext('busy with Empty: no menu opens').toBeNull();
        expect(busyOf(page, 'Old')).toBe('empty');
        expect(page.newFolderLabel()).toBe('New folder');

        page.onFolderAction('rename', 'INBOX');
        page.onFolderAction('mark-read', 'Projects');
        page.onFolderAction('mark-read', 'Old');
        expect(dialogs).toEqual([]);
        expect(marks).toEqual([]);
    });

    it('Mark all as read posts, shows the row busy offering nothing, and ends on mail.folders.job done', () => {
        const page = build();
        page.onFolderAction('mark-read', 'INBOX');

        expect(marks).toEqual([['mb1', 'INBOX']]);
        expect(busyOf(page, 'INBOX')).toBe('mark-read');
        expect(menuOf(page, 'INBOX')).withContext('busy: no menu opens').toBeNull();
        const asked = treeAsked;

        hear(page, { outcome: 'done', count: 40 });

        expect(busyOf(page, 'INBOX')).toBeNull();
        expect(treeAsked).withContext('the folders and their counts are read again').toBe(asked + 1);
        expect(shown).withContext('a job that is done adds nothing').toEqual([]);
        expect(errors).toEqual([]);
    });

    it('a failed job says its reason in a sentence with Retry, for each reason, and the row is no longer busy', () => {
        const page = build();
        const said: string[] = [];
        for (const reason of ['server-failed', 'folder-not-found', 'renumbered']) {
            shown = [];
            marks = [];
            page.onFolderAction('mark-read', 'INBOX');
            hear(page, { outcome: 'failed', reason });

            expect(busyOf(page, 'INBOX')).withContext(reason).toBeNull();
            expect(shown.length).withContext(reason).toBe(1);
            expect(shown[0].type).toBe('error');
            expect(shown[0].message).toContain('Inbox');
            said.push(shown[0].message);
            expect(shown[0].action?.label).toBe('Retry');
            shown[0].action?.run();
            expect(marks).withContext('Retry asks again').toEqual([['mb1', 'INBOX'], ['mb1', 'INBOX']]);
            hear(page, { outcome: 'done' });
        }
        expect(new Set(said).size).withContext('each reason its own sentence').toBe(3);
    });

    it('without realtime, the job is read until it ends', fakeAsync(() => {
        realtime = false;
        const page = build();
        page.onFolderAction('mark-read', 'INBOX');
        tick(POLL_FIRST_MS);
        expect(jobReads).toEqual(['job-1']);
        expect(busyOf(page, 'INBOX')).toBe('mark-read');

        jobAnswer = () => of(running({ outcome: 'done', count: 7 }));
        const asked = treeAsked;
        tick(POLL_FIRST_MS * 2);

        expect(jobReads.length).toBe(2);
        expect(busyOf(page, 'INBOX')).toBeNull();
        expect(treeAsked).toBe(asked + 1);
        tick(POLL_FIRST_MS * 100);
        expect(jobReads.length).withContext('nothing read after the end').toBe(2);
    }));

    it('done heard before the POST answers: the row is not busy, and nothing is said', () => {
        const answer = new Subject<FolderJobDto>();
        markAnswer = () => answer;
        const page = build();
        page.onFolderAction('mark-read', 'INBOX');
        hear(page, { outcome: 'done', count: 2 });
        answer.next(running());

        expect(busyOf(page, 'INBOX')).toBeNull();
        expect(page.folderJobs.running().size).toBe(0);
        expect(shown).toEqual([]);
        expect(errors).toEqual([]);
    });

    it('failed heard before the POST answers: the row is not busy, and its reason is said', () => {
        const answer = new Subject<FolderJobDto>();
        markAnswer = () => answer;
        const page = build();
        page.onFolderAction('mark-read', 'INBOX');
        hear(page, { outcome: 'failed', reason: 'server-failed' });
        expect(shown).withContext('not said while it is not known as this page\'s').toEqual([]);
        answer.next(running());

        expect(busyOf(page, 'INBOX')).toBeNull();
        expect(shown.map(t => t.message)).toEqual([jobFailureText({ action: 'mark-read', reason: 'server-failed' }, 'Inbox')]);
    });

    it('a repeated click while it runs asks nothing more: the one job stays followed', () => {
        const page = build();
        page.onFolderAction('mark-read', 'INBOX');
        page.onFolderAction('mark-read', 'INBOX');

        expect(marks.length).toBe(1);
        expect(page.folderJobs.running().size).toBe(1);
        hear(page, { outcome: 'done' });
    });

    it('a folder-busy refusal names the running action, and the folders are read again', () => {
        markAnswer = () => throwError(() => new HttpErrorResponse({
            status: 409, error: { type: '/errors/email/folder-busy', action: 'empty', title: 'Conflict', detail: 'Empty is running in this folder.' },
        }));
        const page = build();
        const asked = treeAsked;
        page.onFolderAction('mark-read', 'INBOX');

        expect(errors).toEqual(['Empty is running in this folder.']);
        expect(busyOf(page, 'INBOX')).toBeNull();
        expect(treeAsked).toBe(asked + 1);
    });

    it('Move asks only where to: the name is kept, the folder itself is not a place, and it is moved there', () => {
        const page = build();
        page.folderActionNodes.set(SERVED_TREE);
        page.onFolderAction('move', 'Archive');

        expect(dialogs.length).toBe(1);
        expect(dialogs[0].title).toBe('Move Archive');
        expect(dialogs[0].nameFixed).toBeTrue();
        expect(dialogs[0].places.map(pl => pl.parent)).withContext('never into itself').not.toContain('Archive');
        expect(dialogs[0].places[0]).toEqual({ parent: null, label: 'Top level' });
        dialogs[0].save('Archive', 'Projects').subscribe();
        expect(renames).toEqual([['Archive', 'Archive', 'Projects']]);
    });

    it('Delete asks the server\'s preview for delete, shows its words as given, and deletes as a job once confirmed', () => {
        const page = build();
        page.folderActionNodes.set(SERVED_TREE);
        page.onFolderAction('delete', 'Archive');

        expect(previewsAsked).toEqual([['Archive', 'delete']]);
        expect(confirms).toEqual([{ title: 'Delete Archive?', message: 'Its 4 messages move to Trash.', confirmLabel: 'Delete folder', danger: true }]);
        expect(deletes).toEqual(['Archive']);
        expect(busyOf(page, 'Archive')).toBe('delete');
    });

    it('Delete cancelled deletes nothing; a preview that says it cannot be done offers no confirm and says why', () => {
        confirmAnswer = false;
        const page = build();
        page.folderActionNodes.set(SERVED_TREE);
        page.onFolderAction('delete', 'Archive');
        expect(deletes).toEqual([]);

        previewAnswer = { possible: false, body: 'Archive holds mail under a legal hold.' };
        page.onFolderAction('delete', 'Archive');
        expect(confirms.length).withContext('only the first preview offered a confirm').toBe(1);
        expect(errors).toEqual(['Archive holds mail under a legal hold.']);
        expect(deletes).toEqual([]);
    });

    it('New folder inside asks for a name, creates it there, and says a \\Noinferiors refusal in the server\'s words', () => {
        const page = build();
        page.folderActionNodes.set(SERVED_TREE);
        page.onFolderAction('new-folder', 'Projects');

        expect(dialogs.length).toBe(1);
        expect(dialogs[0].title).toBe('New folder in Projects');
        dialogs[0].save('Mango', dialogs[0].parent).subscribe();
        expect(creates).toEqual([['Mango', 'Projects']]);
        expect(dialogs[0].refusal(new HttpErrorResponse({
            status: 422, error: { type: '/errors/email/folder-parent-invalid', detail: 'Said by the server.' },
        }))).toBe('Said by the server.');

        page.createTopFolder();
        expect(dialogs[1].parent).withContext('New folder at the foot: the top level').toBeNull();
    });
});
