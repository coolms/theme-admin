import type { ActionOutput, ActionSetting } from '@coolms/designer/bpmn-lite';
import { HttpClient, HttpHeaders, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Store } from '@ngxs/store';
import { Observable, map } from 'rxjs';
import { AppConfigState } from '@coolms/core-angular';
/**
 * Shape of the `POST /decisions/{key}/deploy` response.
 *
 * Mirrors the `DecisionDraftController::deploy()` JSON body. The
 * `version` field is the just-minted version number (1-based); the
 * Angular wrapper surfaces it in a toast so the editor confirms the
 * deploy landed without needing to re-fetch the definition.
 */
export interface DecisionDeployResult {
    readonly version: number;
    readonly versionId: string;
    readonly definitionId: string;
    /** ISO-8601 / RFC-3339 timestamp from the backend. */
    readonly deployedAt: string;
}

/**
 * -- shape of `GET / PUT /api/v1/state-machines/{key}/draft`
 * ({@see \StateMachineDraftResource}).
 * `body` is the editor's model JSON string; the page seeds the editor via
 * `JSON.parse(body)` -> `StateMachineEditor.load()`. A fresh key returns a
 * blank starter model, so opening a new key mounts an empty machine.
 */
export interface StateMachineDraftPayload {
    readonly key: string;
    readonly body: string;
    readonly latestVersion: number;
    /** The version the draft is at; null (or absent) when there is no draft yet. */
    readonly contentHash?: string | null;
}

/**
 * The version a draft was read at -- the workflow's and state machine's `contentHash`, the decision's ETag -- named by
 * every save of it. Null: the read found no draft, and a save then only creates one.
 */
export type DraftVersion = string | null;

/** An ETag as a version: its quotes and weak mark off; none, or an empty one, is no version. */
export function draftVersionOf(etag: string | null): DraftVersion {
    const v = (etag ?? '').replace(/^W\//, '').replace(/"/g, '').trim();
    return v === '' ? null : v;
}

/**
 * The precondition a save of a draft read at `version` sends: If-Match that version -- a newer draft answers 412, one
 * deleted 404 -- or, when the read found none, If-None-Match: *, so the save creates the draft and never writes over
 * one made since (412).
 */
function draftPrecondition(version: DraftVersion, headers: Record<string, string> = {}): HttpHeaders {
    return new HttpHeaders(version === null
        ? { ...headers, 'If-None-Match': '*' }
        : { ...headers, 'If-Match': `"${version}"` });
}

/** -- shape of `POST /api/v1/state-machines/{key}/deploy`. */
export interface StateMachineDeployResult {
    readonly key: string;
    readonly version: number;
    /** ISO-8601 timestamp from the backend. */
    readonly deployedAt: string;
}

/**
 * FE -- thin HTTP client for the
 * `@coolms/designer`-backed DMN admin page.
 *
 * **Three operations, all keyed by definition key:**
 *  - `getDraft(key)` -> XML body string. The page seeds the editor
 *    via `editor.fromXml(body)`.
 *  - `saveDraft(key, xml)` -> 204 No Content. The page issues this
 *    on the "Save" toolbar action with `editor.toXml()`.
 *  - `deploy(key)` -> `DecisionDeployResult`. Issued on the
 *    "Deploy" toolbar action; the backend reads the just-saved
 *    draft body, parses + validates it, and mints `v{N+1}.dmn`.
 *    Save MUST precede deploy -- the deployer reads VFS bytes, not
 *    request body.
 *
 * **XML wire-format.** HttpClient's `responseType: 'text'`
 * branches are typed via overloads, so the call sites get
 * `Observable<string>` directly. The Content-Type header keeps the
 * intent visible on the wire and matches the controller's
 * `Accept`-agnostic body read.
 *
 * Mirrors the precedent set by the `InboxService` -- per-feature
 * thin client, not bolted onto the platform `ApiService`.
 */
/** The draft routes' collection: a workflow's or a decision's. */
export type DraftKind = 'workflows' | 'decisions';

/** The problem type a deploy answers when the draft is older than the version deployed now. */
export const OLDER_DRAFT_PROBLEM = '/errors/definitions/older-draft';

/** Whether a refused deploy was refused because the draft is older than the version deployed now. */
export function isOlderDraftRefusal(err: unknown): boolean {
    if (!(err instanceof HttpErrorResponse) || err.status !== 409) return false;
    const type = (err.error as { type?: unknown } | null)?.type;
    return typeof type === 'string' && (type === OLDER_DRAFT_PROBLEM || type.endsWith(OLDER_DRAFT_PROBLEM));
}

@Injectable({ providedIn: 'root' })
export class DesignerService {
    private readonly http  = inject(HttpClient);
    private readonly store = inject(Store);

    private get apiBase(): string {
        const manifest = this.store.selectSnapshot(AppConfigState.manifest);
        return manifest?.apiBase ?? '/api/v1';
    }

    /** GET the current draft XML for a decision keyed by `key`, and the version it is at (the answer's ETag). */
    getDraft(key: string): Observable<{ xml: string; version: DraftVersion }> {
        return this.http.get(this.draftUrl(key), {
            headers: new HttpHeaders({ Accept: 'application/xml' }),
            responseType: 'text',
            observe: 'response',
        }).pipe(map(r => ({ xml: r.body ?? '', version: draftVersionOf(r.headers.get('ETag')) })));
    }

    /**
     * PUT the editor's current XML as the new draft body, naming the version it was read at; answers the version it
     * wrote (the 204's ETag).
     */
    saveDraft(key: string, xml: string, version: DraftVersion): Observable<DraftVersion> {
        return this.http.put(this.draftUrl(key), xml, {
            headers: draftPrecondition(version, { 'Content-Type': 'application/xml' }),
            observe: 'response',
            responseType: 'text',
        }).pipe(map(r => draftVersionOf(r.headers.get('ETag'))));
    }

    /** POST the deploy trigger; backend reads the just-saved draft from VFS. */
    deploy(key: string): Observable<DecisionDeployResult> {
        return this.http.post<DecisionDeployResult>(
            `${this.apiBase}/decisions/${encodeURIComponent(key)}/deploy`,
            null,
        );
    }

    /** A decision's deployed version, its XML exactly as deployed (GET /decisions/{key}/versions/{n}); 404 when not deployed. */
    getDecisionVersion(key: string, version: number): Observable<string> {
        return this.http.get(`${this.apiBase}/decisions/${encodeURIComponent(key)}/versions/${version}`, { responseType: 'text' });
    }

    /**
     * Drops a workflow's or decision's draft: it then reads as the deployed body, and the catalog shows no draft.
     * 404 when there is none.
     */
    discardDraft(kind: DraftKind, key: string): Observable<void> {
        return this.http.delete<void>(`${this.apiBase}/${kind}/${encodeURIComponent(key)}/draft`);
    }

    /**
     * Keeps the draft's content and bases it on the version deployed now: a deploy is then no longer refused, and
     * replaces the newer version's content. 404 when there is no draft.
     */
    rebaseDraft(kind: DraftKind, key: string): Observable<void> {
        return this.http.post<void>(`${this.apiBase}/${kind}/${encodeURIComponent(key)}/draft/rebase`, null);
    }

    private draftUrl(key: string): string {
        return `${this.apiBase}/decisions/${encodeURIComponent(key)}/draft`;
    }

    /* -------------------- BPMN-Lite endpoints -------------------- */

    /**
     * GET the current BPMN-Lite draft body for a workflow definition
     * keyed by `key`. The page seeds the editor via
     * `bpmnLiteJsonToModel(result.body)` -> `editor.load(model)`.
     *
     * Backend returns the `WorkflowDraftResource` shape:
     * `{definitionKey, body, lastModifiedAt}`. The page uses
     * `body` to seed; `lastModifiedAt` for the "saved at" indicator.
     */
    getWorkflowDraft(key: string): Observable<WorkflowDraftPayload> {
        return this.http.get<WorkflowDraftPayload>(this.workflowDraftUrl(key));
    }

    /**
     * PUT the editor's current BPMN-Lite JSON as the new draft body.
     * Backend echoes the updated `lastModifiedAt` so the page can
     * refresh the "saved at" indicator without a follow-up GET.
     */
    saveWorkflowDraft(
        key: string,
        body: string,
        version: DraftVersion,
        name?: string,
    ): Observable<WorkflowDraftPayload> {
        // A name is read only by the save that makes the workflow; sent with no other.
        return this.http.put<WorkflowDraftPayload>(
            this.workflowDraftUrl(key),
            name !== undefined && name !== '' ? { body, name } : { body },
            { headers: draftPrecondition(version) },
        );
    }

    /**
     * GET an immutable deployed version's BPMN-Lite body for a workflow
     * definition. polish-bundle (F-1) read-only viewer seam.
     *
     * Distinct from {@link getWorkflowDraft}: this endpoint returns the
     * BYTES PINNED AT DEPLOY TIME, not the latest draft body. The
     * versioned VFS Node is chmod-clamped to 0o440 at deploy time so
     * the bytes are immutable; the editor mounts them in viewer mode
     * with no save / deploy / mutation surface.
     *
     * Backend returns the `WorkflowVersionResource` shape:
     * `{definitionKey, version, body, deployedAt}`. The viewer page
     * surfaces `deployedAt` in the header as "Deployed {ts}".
     */
    getWorkflowVersion(
        key: string,
        version: number,
    ): Observable<WorkflowVersionPayload> {
        return this.http.get<WorkflowVersionPayload>(
            `${this.apiBase}/workflows/${encodeURIComponent(key)}/versions/${version}`,
        );
    }

    /**
     * POST the workflow deploy trigger. Backend reads the just-saved
     * draft body from VFS, parses + validates via, mints
     * `v{N+1}.bpmn.json` via's `WorkflowDeployer`. Save MUST
     * precede deploy -- the deployer reads VFS bytes, not request
     * body.
     *
     * Returns the `WorkflowDeployResource` shape with the
     * just-minted version row's id + monotonic version + deployedAt
     * timestamp.
     */
    deployWorkflow(key: string): Observable<WorkflowDeployResult> {
        return this.http.post<WorkflowDeployResult>(
            `${this.apiBase}/workflows/${encodeURIComponent(key)}/deploy`,
            null,
        );
    }

    /* -------------------- State Machine endpoints -------------------- */

    /**
     * GET the current State Machine draft for a definition keyed by `key`.
     * The page seeds the editor via `JSON.parse(result.body)` ->
     * `StateMachineEditor.load(model)`. A new key returns a blank model.
     */
    getStateMachineDraft(key: string): Observable<StateMachineDraftPayload> {
        return this.http.get<StateMachineDraftPayload>(this.stateMachineDraftUrl(key));
    }

    /** PUT the editor's current model JSON as the new draft body, naming the version it was read at. */
    saveStateMachineDraft(
        key: string,
        body: string,
        version: DraftVersion,
    ): Observable<StateMachineDraftPayload> {
        return this.http.put<StateMachineDraftPayload>(
            this.stateMachineDraftUrl(key),
            { body },
            { headers: draftPrecondition(version) },
        );
    }

    /**
     * POST the State Machine deploy trigger. Backend validates the draft +
     * mints `/state-machines/{key}/v{N}.json`. Save MUST precede deploy.
     */
    deployStateMachine(key: string): Observable<StateMachineDeployResult> {
        return this.http.post<StateMachineDeployResult>(
            `${this.apiBase}/state-machines/${encodeURIComponent(key)}/deploy`,
            null,
        );
    }

    private stateMachineDraftUrl(key: string): string {
        return `${this.apiBase}/state-machines/${encodeURIComponent(key)}/draft`;
    }

    /**
     * POST the Fork-to-VFS lifecycle
     * action for a contributor-source workflow definition. Backend
     * mints a `/workflows/{key}/draft.bpmn.json` Node from the
     * contributor's current body + stamps `moduleLock=true` on the
     * contributor row.
     *
     * Returns the just-minted editable draft (same `WorkflowDraftPayload`
     * shape the GET endpoint returns) so the editor can mount on the
     * same HTTP round-trip the fork POST completes.
     *
     * Surfaces:
     *  - 409 (`NotForkableException`) -- the definition isn't in a
     *    forkable state (no deployed version, not contributor-
     *    source, or already forked).
     *  - 404 -- unknown definitionKey.
     *
     * The Designer 409 banner CTA wires this; the editor reloads
     * automatically into normal edit mode on success.
     */
    forkWorkflowToVfs(key: string): Observable<WorkflowDraftPayload> {
        return this.http.post<WorkflowDraftPayload>(
            `${this.apiBase}/workflows/${encodeURIComponent(key)}/fork-to-vfs`,
            null,
        );
    }

    /**
     * POST the Revert-to-module
     * lifecycle action. Symmetric undo of `forkWorkflowToVfs`. Clears
     * `moduleLock` on the latest contributor row + re-points
     * `latestVersionId` back at it.
     *
     * Returns the restored contributor baseline as a
     * `WorkflowVersionPayload` so the Designer can mount the read-only
     * viewer on the same round-trip. The local draft + any deployed
     * VFS-source versions stay in history but are no longer the
     * active body.
     *
     * Surfaces:
     *  - 409 (`NotRevertibleException`) -- the definition isn't in a
     *    forked state, or has no contributor baseline to revert to.
     *  - 404 -- unknown definitionKey.
     */
    revertWorkflowToModule(key: string): Observable<WorkflowVersionPayload> {
        return this.http.post<WorkflowVersionPayload>(
            `${this.apiBase}/workflows/${encodeURIComponent(key)}/revert-to-module`,
            null,
        );
    }

    private workflowDraftUrl(key: string): string {
        return `${this.apiBase}/workflows/${encodeURIComponent(key)}/draft`;
    }

    /* -------------------- XRefs catalogs -------------------- */

    /** Where a stored file is, by its id: the name it has now. Refused to whoever may not see it. */
    filePlace(id: string): Observable<{ entry?: { name?: unknown } }> {
        return this.http.get<{ entry?: { name?: unknown } }>(`${this.apiBase}/vfs/files/${encodeURIComponent(id)}/place`);
    }

    /**
     * GET the workflow service-task handler catalog. Feeds the
     * BPMN-Lite property panel's `serviceTask.implementation`
     * autocomplete via the XRefs scope `'workflow.handlers'`.
     *
     * Hits the `/api/v1/workflow/handlers` endpoint. Returns a
     * JSON-LD Hydra collection -- the page slices `member` (the
     * canonical Hydra key for the row array). Empty catalog returns
     * `{ member: [] }` rather than 404.
     */
    listWorkflowHandlers(): Observable<HydraCollection<WorkflowHandlerEntry>> {
        return this.http.get<HydraCollection<WorkflowHandlerEntry>>(
            `${this.apiBase}/workflow/handlers`,
        );
    }

    /**
     * The forms a user task may name, for the properties panel's `formKey` (the XRefs scope `'workflow.forms'`): each
     * form's key and label, from the list kept for whoever authors workflows (`/api/v1/workflow/forms`). The forms list
     * itself is configuration, read only by members of admin: an author asking it got 403 and an empty picker.
     */
    listForms(): Observable<HydraCollection<WorkflowFormKey>> {
        return this.http.get<HydraCollection<WorkflowFormKey>>(`${this.apiBase}/workflow/forms`);
    }

    /**
     * The decision tables a service task may call, for the properties panel's decision-table picker (the XRefs scope
     * `'workflow.decisions'`): each deployed table's key and name, from the list kept for whoever authors workflows
     * (`/api/v1/workflow/decisions`).
     */
    listDecisions(): Observable<HydraCollection<WorkflowDecisionKey>> {
        return this.http.get<HydraCollection<WorkflowDecisionKey>>(`${this.apiBase}/workflow/decisions`);
    }
}

/**
 * Minimal JSON-LD Hydra collection envelope. The page only
 * reads `member`; the rest of the Hydra metadata
 * (`@context`, `totalItems`, `view`) is irrelevant to the picker
 * population path.
 */
export interface HydraCollection<T> {
    readonly member: ReadonlyArray<T>;
}

/**
 * Shape of one row in `GET /api/v1/workflow/handlers`. Mirrors the
 * backend `WorkflowHandlerResource`. Optional `description` + `fqcn`
 * are reserved for a richer label affordance the schema
 * doesn't yet surface.
 */
export interface WorkflowHandlerEntry {
    readonly key: string;
    readonly label: string;
    readonly description?: string;
    readonly fqcn?: string;
    /** The rest comes only with an action that declares a form. */
    readonly group?: string;
    readonly icon?: string;
    readonly settings?: ReadonlyArray<ActionSetting>;
    readonly outputs?: ReadonlyArray<ActionOutput>;
}

/** One row of `GET /api/v1/workflow/forms`: the key a user task stores, and the form's label. */
export interface WorkflowFormKey {
    readonly key: string;
    readonly label: string;
}

/** One row of `GET /api/v1/workflow/decisions`: the key a service task calls, and the decision table's name. */
export interface WorkflowDecisionKey {
    readonly key: string;
    readonly label: string;
}

/** The decision-table picker's choices, offered the way the form picker's are. */
export function decisionChoices(rows: ReadonlyArray<WorkflowDecisionKey>): { id: string; label: string; description: string }[] {
    return formChoices(rows);
}

/** The picker's choices: the key is the value, the label is shown, the key under it; a row without a key is left out. */
export function formChoices(rows: ReadonlyArray<WorkflowFormKey>): { id: string; label: string; description: string }[] {
    return rows.filter((row) => typeof row.key === 'string' && row.key !== '')
        .map((row) => ({ id: row.key, label: row.label || row.key, description: row.key }));
}

/**
 * Shape of the `GET / PUT /api/v1/workflows/{key}/draft`
 * responses. Mirrors the backend `WorkflowDraftResource`.
 */
export interface WorkflowDraftPayload {
    readonly definitionKey: string;
    /**
     * BPMN-Lite JSON body as a string. Round-trips verbatim through
     * GET / PUT -- not parsed into a typed object on the wire.
     */
    readonly body: string;
    /** ISO 8601 timestamp; surface as "saved at". */
    readonly lastModifiedAt: string;
    /**
     * Lifecycle source of the active
     * version row at the moment this draft was loaded. `'vfs'` or
     * `null` means standard Designer flow (no badge). `'contributor'`
     * combined with `moduleLock=true` means this draft was minted by
     * a Fork-to-VFS action; the FE renders the "Forked from module"
     * chip + the "Revert to module" header button.
     */
    readonly latestVersionSource?: 'vfs' | 'contributor' | null;
    /**
     * The `moduleLock` flag on the
     * latest version row. Only meaningful when
     * `latestVersionSource === 'contributor'`.
     */
    readonly moduleLock?: boolean | null;
    /** The version the draft is at, named by every save of it; null (or absent) when there is none. */
    readonly contentHash?: string | null;
}

/**
 * Shape of the `POST /api/v1/workflows/{key}/deploy`
 * response. Mirrors the backend `WorkflowDeployResource`. The
 * `version` field is the just-minted version number (1-based); the
 * wrapper surfaces it in a toast so the editor confirms the deploy
 * landed without needing to re-fetch the definition.
 */
export interface WorkflowDeployResult {
    readonly definitionKey: string;
    readonly version: number;
    readonly versionId: string;
    /** ISO 8601 / RFC 3339 timestamp. */
    readonly deployedAt: string;
}

/**
 * Shape of the polish-bundle (F-1)
 * `GET /api/v1/workflows/{key}/versions/{version}` response. Mirrors
 * the backend `WorkflowVersionResource`. The viewer surfaces
 * `deployedAt` in the header chrome and mounts `body` via the same
 * `bpmnLiteJsonToModel` path the draft editor uses.
 */
export interface WorkflowVersionPayload {
    readonly definitionKey: string;
    readonly version: number;
    /** BPMN-Lite JSON body string, pinned at deploy time. */
    readonly body: string;
    /** ISO 8601 timestamp the version row was deployed at. */
    readonly deployedAt: string;
    /**
     * The source discriminator on
     * this specific version row. `'contributor'` triggers the
     * "shipped by module" badge in the viewer; `'vfs'` (or null on
     * older API responses) renders no badge.
     */
    readonly source?: 'vfs' | 'contributor' | null;
    /**
     * The `moduleLock` flag on this
     * specific version row. Used by the viewer to decide whether to
     * show the "Fork to VFS" CTA (locked rows have already been
     * forked; the fork would 409).
     */
    readonly moduleLock?: boolean | null;
}
