import { HttpClient, HttpErrorResponse, HttpEvent, HttpHeaders, HttpParams, type HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Store } from '@ngxs/store';
import { Observable, forkJoin, map, throwError } from 'rxjs';
import { AppConfigState } from '@coolms/core-angular';
import { type CapabilityState } from '@coolms/ui-angular';
import {
    CreateDelegationRequest,
    DefinitionCatalogDto,
    DriveAttachResultDto,
    EmailArchiveResultDto,
    EmailAttachmentDto,
    EmailAttachmentSaveResultDto,
    EmailBulkResultDto,
    EmailComposeDto,
    EmailComposeMode,
    EmailDeleteResultDto,
    EmailDraftDto,
    EmailDraftSent,
    EmailFolderDto, EmailFolderTreeDto, EmailFolderTreeNodeDto, FolderActionPreviewDto, FolderChangeDto, FolderJobDto,
    EmailMailboxDto,
    EmailImportResultDto,
    EmailMessageDetailDto,
    RemoteContentDto,
    EmailMessageDto,
    EmailMessageList,
    EmailOAuthProviderDto,
    EmailSearchHitDto,
    EmailSearchQuery,
    EmailSendResultDto,
    InboundWorkflowOption,
    MailboxConnectResultDto,
    MailboxDelegationDto,
    MailboxDraftRequest,
    MailboxTestRequest,
    MailboxTestResult,
    MailboxWriteRequest,
    OutgoingAttachmentDto,
    OutgoingEmailRequest,
    ServerMessageOpenedDto,
    ServerSearchAnswerDto,
    ServerSearchHitDto,
    ServerOlderMessagesDto,
    SystemMailChoice,
    SystemMailDto,
    SystemMailSendAsDto,
    type ListOrder,
    MailboxAccessAction,
    MailboxAccessAnswer,
    MailboxAccessCandidate,
    MailboxAccessDto,
    MailboxAccessPerson,
    MailboxDelegationRow,
} from './email.types';
import type { FilterFolder, MailboxFilter, MailboxFilterWrite } from './mailbox-filters';
import type { MailAliasAsked, MailAliasesDto, MailboxSendAsDto } from './mail-aliases';
import type { RecipientsAnswerDto, RecipientsQuestion } from './recipients';

/** The server's answer to a sync asked for. */
export interface MailboxSyncStarted {
    readonly id: string;
    readonly syncId: string;
    readonly startedAt: string;
    readonly repeated: boolean;
}

/** The actions on a mailbox's settings the page asks about. */
export type MailboxAction = 'email.mailbox.update' | 'email.mailbox.authorize';

/** A section save of a mailbox read with no version is not sent: it could only go over what is stored now, unseen. */
export class MailboxNotReadError extends Error {
    constructor(readonly mailboxId: string) {
        super(`The mailbox "${mailboxId}" was read with no version, so its settings are not saved.`);
        this.name = 'MailboxNotReadError';
    }
}

/**
 * A save refused because the mailbox's settings changed since they were read (412), or because they were read with
 * no version: nothing was saved. What the person can do is reload; the save is never sent again on its own.
 */
export function mailboxChangedSinceRead(err: unknown): boolean {
    return err instanceof MailboxNotReadError || (err instanceof HttpErrorResponse && err.status === 412);
}

/**
 * Thin API client for the Email mailbox client, over the backend
 * read/send/reply/folders/seen resources-). Standalone
 * per-feature service, like {@link MessagesService}.
 *
 * `Accept: application/json` on collection reads forces the BARE array (not a
 * Hydra envelope); {@link unwrap} tolerates both shapes regardless.
 */
/** Whether the server offers opening a server hit. */
export const SERVER_MESSAGE_OPEN_SERVED: boolean = true;

@Injectable({ providedIn: 'root' })
export class EmailService {
    private readonly http = inject(HttpClient);
    private readonly store = inject(Store);

    private get apiBase(): string {
        return this.store.selectSnapshot(AppConfigState.manifest)?.apiBase ?? '/api/v1';
    }

    private get jsonHeaders(): HttpHeaders {
        return new HttpHeaders({ Accept: 'application/json' });
    }

    /** GET /email/mailboxes -- every configured mailbox (ROLE_ADMIN). */
    listMailboxes(): Observable<EmailMailboxDto[]> {
        return this.http
            .get<unknown>(`${this.apiBase}/email/mailboxes`, { headers: this.jsonHeaders })
            .pipe(map(raw => this.unwrap<EmailMailboxDto>(raw)));
    }

    /**
     * GET /email/mailboxes?access=read -- every mailbox the caller may read: their own, the ones they manage, and the
     * ones delegated to them, each with the caller's `access`.
     */
    listReadableMailboxes(): Observable<EmailMailboxDto[]> {
        return this.http
            .get<unknown>(`${this.apiBase}/email/mailboxes`, { headers: this.jsonHeaders, params: { access: 'read' } })
            .pipe(map(raw => this.unwrap<EmailMailboxDto>(raw)));
    }

    /** GET /email/mailboxes/{id} -- one mailbox with its full connection settings. */
    getMailbox(id: string): Observable<EmailMailboxDto> {
        return this.http.get<EmailMailboxDto>(`${this.apiBase}/email/mailboxes/${encodeURIComponent(id)}`, {
            headers: this.jsonHeaders,
        });
    }

    /** POST /email/mailboxes -- create a mailbox connection. */
    createMailbox(request: MailboxWriteRequest): Observable<EmailMailboxDto> {
        return this.http.post<EmailMailboxDto>(`${this.apiBase}/email/mailboxes`, request);
    }

    /**
     * PATCH /email/mailboxes/{id} for one settings section: only the section's fields, naming the version of the
     * settings as read (If-Match). API Platform's Patch requires `application/merge-patch+json` (else 415); only the
     * fields present in the body are applied. A mailbox read with no version is not written -- the save could only go over
     * whatever is stored now, unseen ({@link MailboxNotReadError}); one changed since is refused by the server (412).
     */
    saveMailboxSection(
        id: string,
        request: MailboxWriteRequest,
        version: string | number | null | undefined,
    ): Observable<EmailMailboxDto> {
        if (version === null || version === undefined || version === '') {
            return throwError(() => new MailboxNotReadError(id));
        }
        return this.http.patch<EmailMailboxDto>(
            `${this.apiBase}/email/mailboxes/${encodeURIComponent(id)}`,
            request,
            { headers: new HttpHeaders({ 'Content-Type': 'application/merge-patch+json', 'If-Match': `"${version}"` }) },
        );
    }

    /**
     * POST /email/mailboxes/{id}/test: signs in to the incoming and the outgoing server with what is given -- a field
     * left out comes from the stored mailbox, the stored credential when no password is given -- and stores nothing.
     * IMAP answers connected, or its error kind in a fixed sentence; sending answers a severity and a sentence for the
     * path a real send takes, with SMTP's answer when SMTP was tried. Ten tests a person in ten minutes: then
     * 429, with Retry-After.
     */
    testMailbox(id: string, request: MailboxTestRequest): Observable<MailboxTestResult> {
        return this.http.post<MailboxTestResult>(`${this.apiBase}/email/mailboxes/${encodeURIComponent(id)}/test`, request);
    }

    /**
     * What the caller may do to one mailbox's settings, as GET /capabilities answers it -- `allowed`, `elevate` or
     * `denied` per action. An action the answer leaves out is `denied`.
     */
    mailboxCapabilities(id: string): Observable<Record<MailboxAction, CapabilityState>> {
        const actions: readonly MailboxAction[] = ['email.mailbox.update', 'email.mailbox.authorize'];
        const params = new HttpParams().set('actions', actions.join(',')).set('subject', id);
        return this.http
            .get<{ results?: ReadonlyArray<{ action?: string; state?: string }> }>(`${this.apiBase}/capabilities`, {
                headers: this.jsonHeaders,
                params,
            })
            .pipe(map(answer => {
                const states = {} as Record<MailboxAction, CapabilityState>;
                for (const action of actions) {
                    const state = (answer.results ?? []).find(r => r.action === action)?.state;
                    states[action] = state === 'allowed' || state === 'elevate' ? state : 'denied';
                }
                return states;
            }));
    }

    /**
     * Who has access to a mailbox, and the levels on offer, from the server's answers: the levels and their words from
     * GET /email/mailbox-kinds (`accessLevels`), the people given access from GET .../delegations, and the owner (who
     * has no row) first, from the mailbox, when the server names them.
     */
    mailboxAccess(id: string, owner: { userId: string; name: string } | null = null): Observable<MailboxAccessDto> {
        const kinds$ = this.http.get<{ accessLevels?: unknown }>(`${this.apiBase}/email/mailbox-kinds`, { headers: this.jsonHeaders });
        return forkJoin([kinds$, this.mailboxDelegations(id)]).pipe(map(([kinds, rows]) => {
            const levels = (Array.isArray(kinds?.accessLevels) ? kinds.accessLevels : []).flatMap((l: unknown) => {
                const o = l as { key?: unknown; label?: unknown } | null;
                return typeof o?.key === 'string' && typeof o.label === 'string' ? [{ key: o.key, label: o.label }] : [];
            });
            const people: MailboxAccessPerson[] = rows.map(r => ({
                rowId: r.id,
                userId: r.delegateUserId,
                person: r.name && r.name.trim() !== '' ? r.name : 'No name',
                identifier: '',
                level: r.level,
                levelLabel: r.levelLabel,
                owner: false,
            }));
            const head: MailboxAccessPerson[] = owner === null ? [] : [{
                rowId: '', userId: owner.userId, person: owner.name, identifier: '', level: null, levelLabel: null, owner: true,
            }];
            return { levels, people: [...head, ...people] };
        }));
    }

    /** GET /email/mailboxes/{id}/delegations -- the people given access, one row each (the owner has none). */
    mailboxDelegations(id: string): Observable<MailboxDelegationRow[]> {
        return this.http.get<MailboxDelegationRow[] | { member?: MailboxDelegationRow[] }>(
            `${this.apiBase}/email/mailboxes/${encodeURIComponent(id)}/delegations`, { headers: this.jsonHeaders },
        ).pipe(map(r => (Array.isArray(r) ? r : r?.member ?? [])));
    }

    /** POST /email/mailboxes/{id}/delegations -- give a person access at a level; given again, the row is unchanged. */
    giveMailboxAccess(id: string, userId: string, level: string): Observable<unknown> {
        return this.http.post<unknown>(
            `${this.apiBase}/email/mailboxes/${encodeURIComponent(id)}/delegations`,
            { delegateUserId: userId, level },
            { headers: this.jsonHeaders },
        );
    }

    /** PATCH /email/mailboxes/{id}/delegations/{rowId} -- change one person's level. */
    changeMailboxAccess(id: string, rowId: string, level: string): Observable<unknown> {
        return this.http.patch<unknown>(
            `${this.apiBase}/email/mailboxes/${encodeURIComponent(id)}/delegations/${encodeURIComponent(rowId)}`,
            { level },
            { headers: this.jsonHeaders.set('Content-Type', 'application/merge-patch+json') },
        );
    }

    /** DELETE /email/mailboxes/{id}/delegations/{rowId} -- take a person's access away. */
    removeMailboxAccess(id: string, rowId: string): Observable<unknown> {
        return this.http.delete<unknown>(
            `${this.apiBase}/email/mailboxes/${encodeURIComponent(id)}/delegations/${encodeURIComponent(rowId)}`,
        );
    }

    /** GET /email/mailboxes/{id}/access-candidates?q= -- people who may be given access, at most 20, by name. */
    mailboxAccessCandidates(id: string, query: string): Observable<MailboxAccessCandidate[]> {
        return this.http.get<ReadonlyArray<{ id?: unknown; name?: unknown }>>(
            `${this.apiBase}/email/mailboxes/${encodeURIComponent(id)}/access-candidates`,
            { headers: this.jsonHeaders, params: { q: query } },
        ).pipe(map(rows => (Array.isArray(rows) ? rows : []).flatMap(r =>
            typeof r?.id === 'string'
                ? [{ userId: r.id, person: typeof r.name === 'string' && r.name.trim() !== '' ? r.name : 'No name', identifier: '' }]
                : [])));
    }

    /**
     * What the caller may do on one mailbox's access, as GET /capabilities answers it, with the server's sentence for
     * an action it may not take. An action the answer leaves out is refused, with no sentence of its own.
     */
    mailboxAccessCapabilities(id: string): Observable<Record<MailboxAccessAction, MailboxAccessAnswer>> {
        const actions: readonly MailboxAccessAction[] = [
            'email.mailbox.access.grant', 'email.mailbox.access.change', 'email.mailbox.access.revoke',
        ];
        const params = new HttpParams().set('actions', actions.join(',')).set('subject', id);
        return this.http
            .get<{ results?: ReadonlyArray<{ action?: string; state?: string; reasonText?: string | null }> }>(
                `${this.apiBase}/capabilities`, { headers: this.jsonHeaders, params })
            .pipe(map(answer => {
                const out = {} as Record<MailboxAccessAction, MailboxAccessAnswer>;
                for (const action of actions) {
                    const row = (answer.results ?? []).find(r => r.action === action);
                    const state = row?.state === 'allowed' || row?.state === 'elevate' ? row.state : 'denied';
                    out[action] = { state, reasonText: row?.reasonText ?? null };
                }
                return out;
            }));
    }

    /** DELETE /email/mailboxes/{id} -- remove a mailbox connection. */
    deleteMailbox(id: string): Observable<unknown> {
        return this.http.delete<unknown>(`${this.apiBase}/email/mailboxes/${encodeURIComponent(id)}`);
    }

    /**
     * POST /email/mailboxes/{id}/retry -- ask the next fetch to try a stopped mailbox again. `lifted` is false when
     * it was not stopped; that is still a success.
     */
    retryMailbox(id: string): Observable<{ connectionKind?: string | null; lifted?: boolean | null }> {
        return this.http.post<{ connectionKind?: string | null; lifted?: boolean | null }>(
            `${this.apiBase}/email/mailboxes/${encodeURIComponent(id)}/retry`,
            {},
        );
    }

    /**
     * POST /email/mailboxes/{id}/sync -- ask the server to sync the mailbox's inbox now. It answers at once; how it
     * ended arrives as a frame on the person's mailbox channel. A press inside 30 seconds is answered with the sync
     * already asked for, `repeated`.
     */
    syncMailbox(id: string): Observable<MailboxSyncStarted> {
        return this.http.post<MailboxSyncStarted>(`${this.apiBase}/email/mailboxes/${encodeURIComponent(id)}/sync`, {});
    }

    /**
     * POST /email/mailboxes/{id}/authorize -- begin the OAuth connect flow for an
     * EXISTING OAuth mailbox (re-authorising one whose grant died). Returns the
     * provider consent URL; the caller redirects the browser there. Empty body (the
     * mailbox is the `{id}`).
     */
    authorizeMailbox(id: string): Observable<MailboxConnectResultDto> {
        return this.http.post<MailboxConnectResultDto>(
            `${this.apiBase}/email/mailboxes/${encodeURIComponent(id)}/authorize`,
            {},
        );
    }

    /**
     * POST /email/mailboxes/connect -- begin an AUTHORIZE-FIRST connect for a NEW
     * OAuth mailbox. Creates no mailbox: the server keeps the intended mailbox as a
     * short-lived draft, answers with the consent URL, and builds the row only after
     * the callback has proven the grant. The caller redirects the browser to
     * `authorizationUrl`; the callback bounces to `/admin/email?oauth=connected&mailbox=`.
     */
    connectMailboxDraft(request: MailboxDraftRequest): Observable<MailboxConnectResultDto> {
        return this.http.post<MailboxConnectResultDto>(`${this.apiBase}/email/mailboxes/connect`, request);
    }

    /** GET /email/oauth/providers -- the registered OAuth mail providers for the picker. */
    listOAuthProviders(): Observable<EmailOAuthProviderDto[]> {
        return this.http
            .get<unknown>(`${this.apiBase}/email/oauth/providers`, { headers: this.jsonHeaders })
            .pipe(map(raw => this.unwrap<EmailOAuthProviderDto>(raw)));
    }

    /**
     * GET /definitions?module=workflow -- every DEPLOYED workflow definition, for the
     * mailbox editor's inbound-workflow picker. Reuses the cross-module
     * Definition-catalog endpoint-, ROLE_ADMIN) rather than a bespoke
     * route, and maps each row to a `{key,label}` option: `key` is the `definitionKey`
     * the backend starts on a new-conversation email, `label` is `displayName (key)`.
     * `unwrap` tolerates the Hydra envelope or a bare array; rows without a key are dropped.
     */
    listInboundWorkflowOptions(): Observable<InboundWorkflowOption[]> {
        const params = new HttpParams().set('module', 'workflow').set('itemsPerPage', '200');
        return this.http
            .get<unknown>(`${this.apiBase}/definitions`, { headers: this.jsonHeaders, params })
            .pipe(map(raw => this.unwrap<DefinitionCatalogDto>(raw).flatMap(row => {
                const key = (row.definitionKey ?? '').trim();
                if (key === '') {
                    return [];
                }
                const name = (row.displayName ?? '').trim();
                return [{ key, label: name !== '' && name !== key ? `${name} (${key})` : key }];
            })));
    }

    /**
     * GET /email/mailboxes/{id}/folders/tree -- the mailbox's folders as the server nests, orders and names them. A role's
     * name is in the reader's language, which the server takes from the person's language setting, and without one from
     * the browser's Accept-Language, which every request carries.
     */
    folderTree(mailboxId: string): Observable<EmailFolderTreeDto> {
        return this.http
            .get<{
                folders?: EmailFolderTreeNodeDto[]; canCreateTop?: unknown; held?: unknown; readOnly?: unknown; offersCreateTop?: unknown;
            }>(
                `${this.apiBase}/email/mailboxes/${encodeURIComponent(mailboxId)}/folders/tree`,
                { headers: this.jsonHeaders },
            )
            .pipe(map(answer => ({
                folders: answer.folders ?? [],
                canCreateTop: answer.canCreateTop === true,
                held: answer.held === true,
                readOnly: answer.readOnly === true,
                // A server that predates offers answers none: New folder shows where the person may make one.
                offersCreateTop: typeof answer.offersCreateTop === 'boolean' ? answer.offersCreateTop : answer.canCreateTop === true,
            })));
    }

    /**
     * POST /email/mailboxes/{id}/folders -- a new folder inside `parent`, or at the top level when it is null. A refusal
     * is a problem whose type names it (folder-exists, folder-parent-invalid, folder-name-invalid, folder-busy...).
     */
    createFolder(mailboxId: string, name: string, parent: string | null): Observable<FolderChangeDto> {
        return this.http.post<FolderChangeDto>(
            `${this.apiBase}/email/mailboxes/${encodeURIComponent(mailboxId)}/folders`,
            { name, parent },
            { headers: this.jsonHeaders },
        );
    }

    /** PATCH /email/mailboxes/{id}/folders -- renames `folder` to `name`, and moves it inside `parent` (null: the top). */
    renameFolder(mailboxId: string, folder: string, name: string, parent: string | null): Observable<FolderChangeDto> {
        return this.http.patch<FolderChangeDto>(
            `${this.apiBase}/email/mailboxes/${encodeURIComponent(mailboxId)}/folders`,
            { folder, name, parent },
            { headers: this.jsonHeaders },
        );
    }

    /**
     * POST /email/mailboxes/{id}/folders/mark-read -- marks read every message up to the folder's highest UID at this
     * moment, as a job: 202 with it, or the job already running for this action on the folder.
     */
    markFolderRead(mailboxId: string, folder: string): Observable<FolderJobDto> {
        return this.http.post<FolderJobDto>(
            `${this.apiBase}/email/mailboxes/${encodeURIComponent(mailboxId)}/folders/mark-read`,
            { folder },
            { headers: this.jsonHeaders },
        );
    }

    /**
     * DELETE /email/mailboxes/{id}/folders?folder= -- deletes the folder as a job: 202 with it. Its messages go to Trash
     * first on plain IMAP and Outlook; on Gmail the label goes and its messages stay in All Mail.
     */
    deleteFolder(mailboxId: string, folder: string): Observable<FolderJobDto> {
        return this.http.delete<FolderJobDto>(
            `${this.apiBase}/email/mailboxes/${encodeURIComponent(mailboxId)}/folders`,
            { headers: this.jsonHeaders, params: new HttpParams().set('folder', folder) },
        );
    }

    /** POST /email/messages/{id}/remote-content -- show this message's remote images: its remoteContent as it now stands. */
    allowRemoteMessage(messageId: string): Observable<RemoteContentDto> {
        return this.http.post<{ remoteContent: RemoteContentDto }>(
            `${this.apiBase}/email/messages/${encodeURIComponent(messageId)}/remote-content`, {}, { headers: this.jsonHeaders },
        ).pipe(map(answer => answer.remoteContent));
    }

    /** POST /email/remote-senders -- always show the message's sender's remote images; the call names the message, never an address. */
    allowRemoteSender(messageId: string): Observable<RemoteContentDto> {
        return this.http.post<{ remoteContent: RemoteContentDto }>(
            `${this.apiBase}/email/remote-senders`, { messageId }, { headers: this.jsonHeaders },
        ).pipe(map(answer => answer.remoteContent));
    }

    /** POST /email/messages/{id}/remote-content/disallow-sender -- stop showing the message's sender's remote images. */
    disallowRemoteSender(messageId: string): Observable<RemoteContentDto> {
        return this.http.post<{ remoteContent: RemoteContentDto }>(
            `${this.apiBase}/email/messages/${encodeURIComponent(messageId)}/remote-content/disallow-sender`, {}, { headers: this.jsonHeaders },
        ).pipe(map(answer => answer.remoteContent));
    }

    /**
     * GET /email/mailboxes/{id}/folders/action-preview -- what Empty will do to the folder, counted and worded by the
     * server for the confirm dialog, with the numbers the confirmed request sends back.
     */
    folderActionPreview(mailboxId: string, folder: string, action: 'empty' | 'delete'): Observable<FolderActionPreviewDto> {
        return this.http.get<FolderActionPreviewDto>(
            `${this.apiBase}/email/mailboxes/${encodeURIComponent(mailboxId)}/folders/action-preview`,
            { headers: this.jsonHeaders, params: new HttpParams().set('folder', folder).set('action', action) },
        );
    }

    /**
     * POST /email/mailboxes/{id}/folders/empty -- removes for good exactly the messages the preview counted, as a job:
     * 202 with it. `uidCeiling` and `uidValidity` are the preview's, never numbers of the page's own.
     */
    emptyFolder(mailboxId: string, folder: string, uidCeiling: number, uidValidity: number): Observable<FolderJobDto> {
        return this.http.post<FolderJobDto>(
            `${this.apiBase}/email/mailboxes/${encodeURIComponent(mailboxId)}/folders/empty`,
            { folder, uidCeiling, uidValidity },
            { headers: this.jsonHeaders },
        );
    }

    /** GET /email/mailboxes/{id}/folders/jobs/{jobId} -- a folder job, `running` until it ends. Kept a day. */
    folderJob(mailboxId: string, jobId: string): Observable<FolderJobDto> {
        return this.http.get<FolderJobDto>(
            `${this.apiBase}/email/mailboxes/${encodeURIComponent(mailboxId)}/folders/jobs/${encodeURIComponent(jobId)}`,
            { headers: this.jsonHeaders },
        );
    }

    /** GET /email/mailboxes/{id}/folders -- per-folder total + unread counts. */
    listFolders(mailboxId: string): Observable<EmailFolderDto[]> {
        return this.http
            .get<unknown>(`${this.apiBase}/email/mailboxes/${encodeURIComponent(mailboxId)}/folders`, {
                headers: this.jsonHeaders,
            })
            .pipe(map(raw => this.unwrap<EmailFolderDto>(raw)));
    }

    /** GET /email/messages/{id}/thread -- the message's conversation, oldest-sent first. */
    listThread(messageId: string): Observable<EmailMessageDto[]> {
        return this.http
            .get<unknown>(`${this.apiBase}/email/messages/${encodeURIComponent(messageId)}/thread`, {
                headers: this.jsonHeaders,
            })
            .pipe(map(raw => this.unwrap<EmailMessageDto>(raw)));
    }

    /**
     * GET /email/mailboxes/{id}/messages?folder=&page= -- newest-sent first, page size 50. A folder listed from the mail
     * server pages by `cursor` instead, and `page` is not sent with one: the rows carry the answer's `X-Next-Cursor` as
     * `next` (null on its last page) and its `X-Server-Pages` as `serverPages`.
     */
    listMessages(mailboxId: string, folder: string, page = 1, cursor: string | null = null): Observable<EmailMessageList> {
        const params = cursor !== null
            ? new HttpParams().set('folder', folder).set('cursor', cursor)
            : new HttpParams().set('folder', folder).set('page', String(page));
        return this.http
            .get<unknown>(`${this.apiBase}/email/mailboxes/${encodeURIComponent(mailboxId)}/messages`, {
                headers: this.jsonHeaders,
                params,
                observe: 'response',
            })
            .pipe(map(response => Object.assign(this.unwrap<EmailMessageDto>(response.body), {
                next: response.headers.get('X-Next-Cursor'),
                serverPages: response.headers.get('X-Server-Pages'),
                order: listOrderOf(response.headers.get('X-List-Order')),
            })));
    }

    /**
     * GET /email/search -- full-text search across stored messages. Scoped by
     * the optional `mailboxId`/`folder`/`seen` filters; offset-paginated (server page
     * size 20). The bare-array read (`Accept: application/json`) carries no total, so
     * the caller pages by "a full page came back" like {@link listMessages}.
     */
    searchMessages(query: EmailSearchQuery): Observable<EmailSearchHitDto[]> {
        let params = new HttpParams().set('q', query.q).set('page', String(query.page ?? 1));
        if (query.mailboxId !== undefined && query.mailboxId !== '') {
            params = params.set('mailboxId', query.mailboxId);
        }
        if (query.folder !== undefined && query.folder !== '') {
            params = params.set('folder', query.folder);
        }
        if (query.seen !== undefined) {
            params = params.set('seen', query.seen ? 'true' : 'false');
        }
        return this.http
            .get<unknown>(`${this.apiBase}/email/search`, { headers: this.jsonHeaders, params })
            .pipe(map(raw => this.unwrap<EmailSearchHitDto>(raw)));
    }

    /**
     * GET /email/mailboxes/{id}/server-search -- one page of what the mail server finds for `q`, headers only, newest
     * first. Without `cursor` the first page; with it the page `next` named. Unsubscribing aborts the request.
     */
    serverSearch(mailboxId: string, q: string, cursor: string | null = null, folder: string | null = null): Observable<ServerSearchAnswerDto> {
        let params = new HttpParams().set('q', q);
        if (folder !== null && folder !== '') {
            params = params.set('folder', folder);
        }
        if (cursor !== null) {
            params = params.set('cursor', cursor);
        }
        return this.http.get<ServerSearchAnswerDto>(
            `${this.apiBase}/email/mailboxes/${encodeURIComponent(mailboxId)}/server-search`,
            { headers: this.jsonHeaders, params },
        );
    }

    /**
     * GET /email/mailboxes/{id}/server-messages -- one page of `folder`'s messages older than the oldest the platform
     * holds there: the first without `cursor`, then the page `next` named. Unsubscribing aborts the request.
     */
    olderMessages(mailboxId: string, folder: string, cursor: string | null = null): Observable<ServerOlderMessagesDto> {
        let params = new HttpParams().set('folder', folder);
        if (cursor !== null) {
            params = params.set('cursor', cursor);
        }
        return this.http.get<ServerOlderMessagesDto>(
            `${this.apiBase}/email/mailboxes/${encodeURIComponent(mailboxId)}/server-messages`,
            { headers: this.jsonHeaders, params },
        );
    }

    /**
     * Opens a server hit the platform does not hold: stores it and answers its id. Null where the server does not offer
     * it ({@link SERVER_MESSAGE_OPEN_SERVED}).
     */
    openServerMessage(mailboxId: string, hit: ServerSearchHitDto, prefetch: readonly string[] = []): Observable<ServerMessageOpenedDto> | null {
        return SERVER_MESSAGE_OPEN_SERVED ? this.postServerMessageOpen(mailboxId, hit.ref, prefetch) : null;
    }

    /**
     * POST /email/mailboxes/{id}/server-messages/{ref}/open, no body: the message is stored and its id answered; opening
     * it again answers the same id. Refused 404 `gone`, 503 `unavailable`, 502 `failed`. `prefetch` names at most two
     * neighbouring server rows the server stores in the background, read only and never marked read, so opening one next
     * answers at once; anything else in it is ignored, never refused.
     */
    postServerMessageOpen(mailboxId: string, ref: string, prefetch: readonly string[] = []): Observable<ServerMessageOpenedDto> {
        const refs = prefetch.filter(r => r !== '' && r !== ref).slice(0, 2);
        return this.http.post<ServerMessageOpenedDto>(
            `${this.apiBase}/email/mailboxes/${encodeURIComponent(mailboxId)}/server-messages/${encodeURIComponent(ref)}/open`,
            null,
            { headers: this.jsonHeaders, ...(refs.length > 0 ? { params: { prefetch: refs.join(',') } } : {}) },
        );
    }

    /**
     * GET /email/messages/{id}/raw -- the message's original source as text: the first 1 MB at most, any invalid
     * UTF-8 already replaced by the server; `X-Raw-Truncated` says whether it was cut.
     */
    getMessageSource(messageId: string): Observable<HttpResponse<string>> {
        return this.http.get(`${this.apiBase}/email/messages/${encodeURIComponent(messageId)}/raw`, {
            observe: 'response',
            responseType: 'text',
        });
    }

    /** GET /email/messages/{id}/raw?download=1 -- the whole original source, as a .eml file. */
    downloadMessageSource(messageId: string): Observable<HttpResponse<Blob>> {
        return this.http.get(`${this.apiBase}/email/messages/${encodeURIComponent(messageId)}/raw`, {
            params: { download: '1' },
            observe: 'response',
            responseType: 'blob',
        });
    }

    /**
     * GET /email/messages/{id} -- one message (detail). `prefetch` names at most two stored rows beside it in the list,
     * whose bodies the server fetches in the background once it reads bodies on opening (read only, never marked read);
     * until then the server ignores it, and it never refuses it.
     */
    getMessage(messageId: string, prefetch: readonly string[] = []): Observable<EmailMessageDetailDto> {
        const ids = prefetch.filter(id => id !== '' && id !== messageId).slice(0, 2);
        return this.http.get<EmailMessageDetailDto>(
            `${this.apiBase}/email/messages/${encodeURIComponent(messageId)}`,
            { headers: this.jsonHeaders, ...(ids.length > 0 ? { params: { prefetch: ids.join(',') } } : {}) },
        );
    }

    /** GET /email/messages/{id}/attachments -- attachment metadata parsed from the stored `.eml`. */
    listAttachments(messageId: string): Observable<EmailAttachmentDto[]> {
        return this.http
            .get<unknown>(`${this.apiBase}/email/messages/${encodeURIComponent(messageId)}/attachments`, {
                headers: this.jsonHeaders,
            })
            .pipe(map(raw => this.unwrap<EmailAttachmentDto>(raw)));
    }

    /**
     * GET /email/messages/{id}/attachments/{index}/download as a Blob. Bearer-only --
     * a plain `<a href>` can't carry the token, so the caller hands the browser an object URL.
     */
    fetchAttachment(messageId: string, index: number): Observable<Blob> {
        return this.http.get(
            `${this.apiBase}/email/messages/${encodeURIComponent(messageId)}/attachments/${index}/download`,
            { responseType: 'blob' },
        );
    }

    /** The same download as {@link fetchAttachment}, with the answer's headers (its Content-Type). */
    fetchAttachmentResponse(messageId: string, index: number): Observable<HttpResponse<Blob>> {
        return this.http.get(
            `${this.apiBase}/email/messages/${encodeURIComponent(messageId)}/attachments/${index}/download`,
            { responseType: 'blob', observe: 'response' },
        );
    }

    /** POST /email/messages/{id}/attachments/{index}/save -- copy an attachment into the user's VFS home. */
    saveAttachment(messageId: string, index: number): Observable<EmailAttachmentSaveResultDto> {
        return this.http.post<EmailAttachmentSaveResultDto>(
            `${this.apiBase}/email/messages/${encodeURIComponent(messageId)}/attachments/${index}/save`,
            {},
        );
    }

    /** POST /email/messages/{id}/seen -- mark read/unread. */
    markSeen(messageId: string, seen = true): Observable<unknown> {
        return this.http.post<unknown>(
            `${this.apiBase}/email/messages/${encodeURIComponent(messageId)}/seen`,
            { seen },
        );
    }

    /** POST /email/messages/{id}/flag -- flag/star or unflag a message. */
    markFlagged(messageId: string, flagged = true): Observable<unknown> {
        return this.http.post<unknown>(
            `${this.apiBase}/email/messages/${encodeURIComponent(messageId)}/flag`,
            { flagged },
        );
    }

    /**
     * POST /email/messages/{id}/move -- move a message to another folder.
     * PROPAGATES to the remote IMAP server; on success the message leaves its
     * current folder (re-homed under a new UID by the server).
     */
    moveMessage(messageId: string, folder: string): Observable<unknown> {
        return this.http.post<unknown>(
            `${this.apiBase}/email/messages/${encodeURIComponent(messageId)}/move`,
            { folder },
        );
    }

    /**
     * POST /email/messages/{id}/delete -- moves the message to Trash on the remote IMAP server, keeping its id. One
     * already in Trash is refused (409 `/errors/email/already-in-trash`). `permanent: true` is refused every time
     * (409 `permanent-deletion`) until the server's permanent slice; then it deletes for good, from Trash only.
     */
    deleteMessage(messageId: string, permanent = false): Observable<EmailDeleteResultDto> {
        return this.http.post<EmailDeleteResultDto>(
            `${this.apiBase}/email/messages/${encodeURIComponent(messageId)}/delete`,
            permanent ? { permanent } : {},
        );
    }

    /**
     * POST /email/messages/delete -- the bulk form, at most 200 ids of one mailbox: one outcome per id, in order. A
     * partial failure is the `refused` outcomes; the rest are done.
     */
    deleteMessages(ids: readonly string[], permanent = false): Observable<EmailBulkResultDto> {
        return this.http.post<EmailBulkResultDto>(
            `${this.apiBase}/email/messages/delete`,
            permanent ? { ids, permanent } : { ids },
        );
    }

    /**
     * POST /email/messages/{id}/archive -- archives as the mail server does; the answer names the folder the message
     * is in now. 422 `/errors/email/cannot-archive` with a `reason` when it cannot be; 502 when the server did not
     * complete it.
     */
    archiveMessage(messageId: string): Observable<EmailArchiveResultDto> {
        return this.http.post<EmailArchiveResultDto>(
            `${this.apiBase}/email/messages/${encodeURIComponent(messageId)}/archive`,
            null,
        );
    }

    /**
     * POST /email/messages/archive -- the bulk form, at most 200 ids of one mailbox: one outcome per id, in order,
     * `archived` with its folder or `refused` with a reason.
     */
    archiveMessages(ids: readonly string[]): Observable<EmailBulkResultDto> {
        return this.http.post<EmailBulkResultDto>(`${this.apiBase}/email/messages/archive`, { ids });
    }

    /**
     * POST /email/messages/restore -- the undo of a delete: back from Trash to the folder each was deleted from. Valid
     * while the message is still in Trash, with no time limit on the server.
     */
    restoreMessages(ids: readonly string[]): Observable<EmailBulkResultDto> {
        return this.http.post<EmailBulkResultDto>(`${this.apiBase}/email/messages/restore`, { ids });
    }

    /** POST /email/mailboxes/{id}/send -- send a new message through the mailbox's SMTP. */
    send(mailboxId: string, request: OutgoingEmailRequest): Observable<EmailSendResultDto> {
        return this.http.post<EmailSendResultDto>(
            `${this.apiBase}/email/mailboxes/${encodeURIComponent(mailboxId)}/send`,
            request,
        );
    }

    /** POST /email/mailboxes/{id}/attachments -- upload one file to send, with its progress events. */
    uploadAttachment(mailboxId: string, file: File): Observable<HttpEvent<OutgoingAttachmentDto>> {
        const body = new FormData();
        body.append('file', file, file.name);

        return this.http.post<OutgoingAttachmentDto>(
            `${this.apiBase}/email/mailboxes/${encodeURIComponent(mailboxId)}/attachments`,
            body,
            { reportProgress: true, observe: 'events' },
        );
    }

    /** POST /email/mailboxes/{id}/attachments/from-drive -- attach Drive files by node id (at most 50), one row each. */
    attachFromDrive(mailboxId: string, nodes: readonly string[]): Observable<DriveAttachResultDto> {
        return this.http.post<DriveAttachResultDto>(
            `${this.apiBase}/email/mailboxes/${encodeURIComponent(mailboxId)}/attachments/from-drive`,
            { nodes },
            { headers: this.jsonHeaders },
        );
    }

    /** DELETE /email/mailboxes/{mailboxId}/attachments/{id} -- take a file out; a Drive file stays in Drive. */
    removeAttachment(mailboxId: string, id: string): Observable<void> {
        return this.http.delete<void>(
            `${this.apiBase}/email/mailboxes/${encodeURIComponent(mailboxId)}/attachments/${encodeURIComponent(id)}`,
        );
    }

    /**
     * GET /email/messages/{id}/compose?mode= -- what an answer or a forward of the message starts with, prepared by the
     * server. 404 for a message that is not there to read; 422 for a mode it does not know.
     */
    composePrefill(messageId: string, mode: EmailComposeMode): Observable<EmailComposeDto> {
        return this.http.get<EmailComposeDto>(
            `${this.apiBase}/email/messages/${encodeURIComponent(messageId)}/compose`,
            { headers: this.jsonHeaders, params: { mode } },
        );
    }

    /** POST /email/recipients/parse -- what a typed or pasted text, or someone picked, is as recipients. */
    readRecipients(question: RecipientsQuestion): Observable<RecipientsAnswerDto> {
        return this.http.post<RecipientsAnswerDto>(`${this.apiBase}/email/recipients/parse`, question);
    }

    /** POST /email/messages/{id}/reply -- reply to a stored message, threaded. */
    reply(messageId: string, request: OutgoingEmailRequest): Observable<EmailSendResultDto> {
        return this.http.post<EmailSendResultDto>(
            `${this.apiBase}/email/messages/${encodeURIComponent(messageId)}/reply`,
            request,
        );
    }

    /**
     * POST /email/mailboxes/{mailboxId}/drafts -- a new draft, with what it answers. A second reply draft to a message
     * is refused (409 /errors/email/reply-draft-exists) naming the one there is. `idempotencyKey` is sent as the
     * Idempotency-Key header: the same create sent again with it gives the first draft back, never a second. The body
     * says where the draft is written (`composedIn`); a value the server does not know is refused (422).
     */
    createDraft(mailboxId: string, body: EmailDraftSent, idempotencyKey: string): Observable<EmailDraftDto> {
        return this.http.post<EmailDraftDto>(this.draftsBase(mailboxId), body, {
            headers: this.jsonHeaders.set('Idempotency-Key', idempotencyKey),
        });
    }

    /**
     * PATCH /email/mailboxes/{mailboxId}/drafts/{id} -- the whole draft, made from `version` (If-Match). One made from
     * an older version is refused (409 /errors/email/draft-stale) with the version stored. It says where the draft is
     * written (`composedIn`) as a create does; once a draft says `window` the server keeps it, and a later
     * `quick-reply` is ignored without an error.
     */
    saveDraft(mailboxId: string, id: string, version: number, body: EmailDraftSent): Observable<EmailDraftDto> {
        return this.http.patch<EmailDraftDto>(`${this.draftsBase(mailboxId)}/${encodeURIComponent(id)}`, body, {
            headers: new HttpHeaders({
                Accept: 'application/json', 'Content-Type': 'application/merge-patch+json', 'If-Match': `"${version}"`,
            }),
        });
    }

    /** GET /email/mailboxes/{mailboxId}/drafts/{id} -- one draft of the person's. */
    readDraft(mailboxId: string, id: string): Observable<EmailDraftDto> {
        return this.http.get<EmailDraftDto>(`${this.draftsBase(mailboxId)}/${encodeURIComponent(id)}`, { headers: this.jsonHeaders });
    }

    /** DELETE /email/mailboxes/{mailboxId}/drafts/{id} -- a draft already gone answers the same (204). */
    deleteDraft(mailboxId: string, id: string): Observable<void> {
        return this.http.delete<void>(`${this.draftsBase(mailboxId)}/${encodeURIComponent(id)}`);
    }

    /** GET /email/mailboxes/{mailboxId}/drafts?answers= -- the person's own drafts answering a message, the reply one first. */
    draftsAnswering(mailboxId: string, messageId: string): Observable<EmailDraftDto[]> {
        return this.http
            .get<EmailDraftDto[] | null>(this.draftsBase(mailboxId), { headers: this.jsonHeaders, params: { answers: messageId } })
            .pipe(map(list => (Array.isArray(list) ? list : [])));
    }

    /** GET /email/mailboxes/{mailboxId}/drafts -- the person's own drafts in the mailbox, the newest save first. */
    listDrafts(mailboxId: string): Observable<EmailDraftDto[]> {
        return this.http
            .get<EmailDraftDto[] | null>(this.draftsBase(mailboxId), { headers: this.jsonHeaders })
            .pipe(map(list => (Array.isArray(list) ? list : [])));
    }

    private draftsBase(mailboxId: string): string {
        return `${this.apiBase}/email/mailboxes/${encodeURIComponent(mailboxId)}/drafts`;
    }

    /**
     * POST /email/mailboxes/{id}/import -- import a `.eml`/`.mbox` file's text into the
     * mailbox. The file is read client-side and sent as the `content` string,
     * mirroring the module's other JSON action-POSTs; `mbox: true` bulk-splits an mbox
     * archive, else it's a single `.eml`. Imported mail is searchable but does NOT
     * trigger inbound workflows (the backend flags it, ).
     */
    importMail(mailboxId: string, content: string, folder: string, mbox: boolean): Observable<EmailImportResultDto> {
        return this.http.post<EmailImportResultDto>(
            `${this.apiBase}/email/mailboxes/${encodeURIComponent(mailboxId)}/import`,
            { content, folder, mbox },
        );
    }

    /** GET /email/mailboxes/{mailboxId}/delegations -- the mailbox's delegates, MANAGE-gated. */
    listDelegations(mailboxId: string): Observable<MailboxDelegationDto[]> {
        return this.http
            .get<unknown>(`${this.apiBase}/email/mailboxes/${encodeURIComponent(mailboxId)}/delegations`, {
                headers: this.jsonHeaders,
            })
            .pipe(map(raw => this.unwrap<MailboxDelegationDto>(raw)));
    }

    /** POST /email/mailboxes/{mailboxId}/delegations -- grant a delegate read + send-as; notifies the owner. */
    grantDelegation(mailboxId: string, request: CreateDelegationRequest): Observable<MailboxDelegationDto> {
        return this.http.post<MailboxDelegationDto>(
            `${this.apiBase}/email/mailboxes/${encodeURIComponent(mailboxId)}/delegations`,
            request,
        );
    }

    /** DELETE /email/mailboxes/{mailboxId}/delegations/{id} -- revoke a delegate. */
    revokeDelegation(mailboxId: string, id: string): Observable<unknown> {
        return this.http.delete<unknown>(
            `${this.apiBase}/email/mailboxes/${encodeURIComponent(mailboxId)}/delegations/${encodeURIComponent(id)}`,
        );
    }

    /** GET /email/mailboxes/{mailboxId}/rules -- the mailbox's filters, in the order they are checked. */
    listFilters(mailboxId: string): Observable<MailboxFilter[]> {
        return this.http
            .get<unknown>(`${this.rulesBase(mailboxId)}`, { headers: this.jsonHeaders })
            .pipe(map(raw => this.unwrap<MailboxFilter>(raw)));
    }

    /** POST /email/mailboxes/{mailboxId}/rules -- a new filter, placed last. */
    createFilter(mailboxId: string, filter: MailboxFilterWrite): Observable<MailboxFilter> {
        return this.http.post<MailboxFilter>(this.rulesBase(mailboxId), filter, { headers: this.jsonHeaders });
    }

    /** PATCH /email/mailboxes/{mailboxId}/rules/{id} -- a merge patch of the filter's writable fields. */
    updateFilter(mailboxId: string, id: string, patch: Partial<MailboxFilterWrite>): Observable<MailboxFilter> {
        return this.http.patch<MailboxFilter>(
            `${this.rulesBase(mailboxId)}/${encodeURIComponent(id)}`,
            patch,
            { headers: new HttpHeaders({ Accept: 'application/json', 'Content-Type': 'application/merge-patch+json' }) },
        );
    }

    /** DELETE /email/mailboxes/{mailboxId}/rules/{id} -- the filters after it move up. */
    deleteFilter(mailboxId: string, id: string): Observable<unknown> {
        return this.http.delete<unknown>(`${this.rulesBase(mailboxId)}/${encodeURIComponent(id)}`);
    }

    /** PUT /email/mailboxes/{mailboxId}/rules/order -- every filter once, in the new order; answers them so. */
    reorderFilters(mailboxId: string, ids: readonly string[]): Observable<MailboxFilter[]> {
        return this.http
            .put<{ rules?: MailboxFilter[] }>(`${this.rulesBase(mailboxId)}/order`, { ids }, { headers: this.jsonHeaders })
            .pipe(map(answer => answer?.rules ?? []));
    }

    /**
     * GET /email/mailboxes/{mailboxId}/rules/folders -- every folder on the mail server, asked live, for a filter's
     * Move. The rail's list ({@link listFolders}) names only folders holding imported mail, so a new folder would be
     * missing from it.
     */
    listFilterFolders(mailboxId: string): Observable<FilterFolder[]> {
        return this.http
            .get<unknown>(`${this.rulesBase(mailboxId)}/folders`, { headers: this.jsonHeaders })
            .pipe(map(raw => this.unwrap<FilterFolder>(raw)));
    }

    /** GET /email/mailboxes/{mailboxId}/send-as -- the addresses a message may come from: own first, then the provider's, then confirmed aliases. */
    getSendAs(mailboxId: string): Observable<MailboxSendAsDto> {
        return this.http.get<MailboxSendAsDto>(
            `${this.apiBase}/email/mailboxes/${encodeURIComponent(mailboxId)}/send-as`,
            { headers: this.jsonHeaders },
        );
    }

    /** GET /email/mailboxes/{mailboxId}/aliases -- the typed addresses, each with its status, and `canManage`. */
    listAliases(mailboxId: string): Observable<MailAliasesDto> {
        return this.http
            .get<Partial<MailAliasesDto> | null>(`${this.aliasesBase(mailboxId)}`, { headers: this.jsonHeaders })
            .pipe(map(raw => ({ canManage: raw?.canManage === true, aliases: Array.isArray(raw?.aliases) ? raw.aliases : [] })));
    }

    /** POST /email/mailboxes/{mailboxId}/aliases -- mails the address a confirmation link (202); again: a fresh link. */
    askAlias(mailboxId: string, address: string): Observable<MailAliasAsked> {
        return this.http.post<MailAliasAsked>(this.aliasesBase(mailboxId), { address }, { headers: this.jsonHeaders });
    }

    /** DELETE /email/mailboxes/{mailboxId}/aliases/{id} -- a pending link stops working; a confirmed address leaves send-as. */
    withdrawAlias(mailboxId: string, id: string): Observable<unknown> {
        return this.http.delete<unknown>(`${this.aliasesBase(mailboxId)}/${encodeURIComponent(id)}`);
    }

    /** GET /email/system-mail -- the system mail choice and its state (an elevated administrator). */
    getSystemMail(): Observable<SystemMailDto> {
        return this.http.get<SystemMailDto>(`${this.apiBase}/email/system-mail`, { headers: this.jsonHeaders });
    }

    /** GET /email/system-mail/send-as/{mailboxId} -- the Froms that mailbox may send system mail as. */
    getSystemMailSendAs(mailboxId: string): Observable<SystemMailSendAsDto> {
        return this.http.get<SystemMailSendAsDto>(
            `${this.apiBase}/email/system-mail/send-as/${encodeURIComponent(mailboxId)}`,
            { headers: this.jsonHeaders },
        );
    }

    /** PUT /email/system-mail -- choose the mailbox and the From; answers the new state. */
    chooseSystemMail(choice: SystemMailChoice): Observable<SystemMailDto> {
        return this.http.put<SystemMailDto>(`${this.apiBase}/email/system-mail`, choice, { headers: this.jsonHeaders });
    }

    /** DELETE /email/system-mail -- clear the choice: the configured transport carries system mail again. */
    clearSystemMail(): Observable<unknown> {
        return this.http.delete<unknown>(`${this.apiBase}/email/system-mail`);
    }

    /**
     * POST /email/system-mail/test -- a test sent at once (204), to `to`, or to the signed-in administrator's own
     * address when none is given. A few an hour per account: past that, a 429 with Retry-After.
     */
    testSystemMail(to?: string): Observable<unknown> {
        const body = undefined === to || '' === to.trim() ? {} : { to: to.trim() };

        return this.http.post<unknown>(`${this.apiBase}/email/system-mail/test`, body, { headers: this.jsonHeaders });
    }

    private aliasesBase(mailboxId: string): string {
        return `${this.apiBase}/email/mailboxes/${encodeURIComponent(mailboxId)}/aliases`;
    }

    private rulesBase(mailboxId: string): string {
        return `${this.apiBase}/email/mailboxes/${encodeURIComponent(mailboxId)}/rules`;
    }

    /** Tolerate a bare array OR a Hydra collection envelope. */
    private unwrap<T>(raw: unknown): T[] {
        if (Array.isArray(raw)) {
            return raw as T[];
        }
        if (raw !== null && typeof raw === 'object') {
            const obj = raw as Record<string, unknown>;
            const member = obj['member'] ?? obj['hydra:member'];
            if (Array.isArray(member)) {
                return member as T[];
            }
        }
        return [];
    }
}

/** The order a list answer says its rows are in; null for none, or a word this page does not know. */
export function listOrderOf(header: string | null): ListOrder | null {
    const word = (header ?? '').trim();
    return word === 'date' || word === 'server' ? word : null;
}
