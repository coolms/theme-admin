// Cut from the shell's api/api.service.ts: the Identity (manifest.identity.*; getSettings/getRoles through core-angular's IdentityApiClient and the identity manifest) endpoints,
// verbatim, so a feature stops depending on the shell for its own module's calls.
// Keeps HttpClient for now; the framework-free transport comes with extraction.
import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, of, throwError } from 'rxjs';
import { map, catchError, switchMap } from 'rxjs/operators';
import { Store } from '@ngxs/store';
import { AppConfigState, ApiManifest, resolvePattern, IdentityApiClient, type HydraCollection } from '@coolms/core-angular';
import { everyPage } from '../../shared/every-page';
import {
    type ProfileSection,
    type IdentityGroupDto,
    type AccountDeletionDto,
    type ActiveSessionDto,
    type LegalHoldDto,
    type FootprintDto,
    type IdentityUserDto,
    type UpdateUserDto,
    type CreateUserDto,
    type CreateGroupDto,
    type UpdateGroupDto,
    type GroupChoiceDto,
    type InvitationDto,
    type InvitationSectionDto,
    type SectionOfferDto,
    type GroupPresetDto,
    type GroupPresetInput,
    type InvitationSummaryDto,
    type GroupMemberCandidateDto,
    type GroupMemberDto,
} from './identity.types';

/** The manifest's identity addresses, and the ones an older server does not send. */
type IdentityUrls = NonNullable<ApiManifest['identity']> & {
    readonly groupChoicesUrl?: string;
    readonly invitationsUrl?: string;
    readonly invitationSectionsUrl?: string;
    readonly invitationSectionUrl?: string;
    readonly groupPresetsUrl?: string;
    readonly invitationSummaryUrl?: string;
};

@Injectable({ providedIn: 'root' })
export class IdentityApiService {
    private readonly collectionHeaders = { headers: { Accept: 'application/ld+json' } };
    private readonly patchHeaders = { headers: { 'Content-Type': 'application/merge-patch+json' } };
    private readonly identity = inject(IdentityApiClient);
    private readonly http  = inject(HttpClient);
    private readonly store = inject(Store);

    private get manifest(): ApiManifest {
        const m = this.store.selectSnapshot(AppConfigState.manifest);
        if (!m) throw new Error('ApiManifest not loaded. Call AppInitService.load() first.');
        return m;
    }

    /** The identity addresses, with the group choices address this service reads besides the shared ones. */
    private get identityUrls(): IdentityUrls | undefined {
        return this.manifest.identity;
    }

    /** Full current-user object -- same endpoint as me() but typed as IdentityUserDto. */
    getMe(): Observable<IdentityUserDto> {
        return this.http.get<IdentityUserDto>(this.manifest.identity!.meUrl);
    }

    updateMe(dto: { firstName?: string | null; lastName?: string | null }): Observable<IdentityUserDto> {
        return this.http.patch<IdentityUserDto>(this.manifest.identity!.meUrl, dto, this.patchHeaders);
    }

    uploadAvatar(file: File): Observable<IdentityUserDto> {
        const fd = new FormData();
        fd.append('file', file);
        return this.http.post<IdentityUserDto>(this.manifest.identity!.avatarUploadUrl, fd);
    }

    deleteAvatar(): Observable<void> {
        return this.http.delete<void>(this.manifest.identity!.avatarUploadUrl);
    }

    updateAvatarColor(color: string): Observable<IdentityUserDto> {
        return this.http.patch<IdentityUserDto>(this.manifest.identity!.colorUrl, { color }, this.patchHeaders);
    }

    getSettings(): Observable<Record<string, Record<string, unknown>>> {
        return this.identity.getSettings();
    }

    getSettingsSections(): Observable<ProfileSection[]> {
        return this.http.get<HydraCollection<ProfileSection>>(this.manifest.identity!.settingsSectionsUrl)
            .pipe(map(r => r['member']));
    }

    updateSettings(section: string, data: Record<string, unknown>): Observable<Record<string, unknown>> {
        const url = resolvePattern(this.manifest.identity!.settingsSectionUrl, { section });

        // Accept: application/json for the same reason getSettings() forces it --
        // and this response needs it just as badly. A settings section is a MAP,
        // and API Platform's ld+json turns a map into a Hydra Collection whose
        // `member` array carries the values with the KEYS STRIPPED:
        // `{"member":["system","en",20,false,"#3366ff"]}`. Callers then read
        // `updated['theme']` off an object that has no such property.
        //
        // It failed silently because every caller merges the result into a
        // cache -- the calendar and call preference services included -- so the
        // save persisted correctly on the server and only the in-memory echo was
        // wrong, which looks like nothing until something READS it.
        return this.http.patch<Record<string, unknown>>(url, data, {
            headers: { ...this.patchHeaders.headers, Accept: 'application/json' },
        });
    }

    // -- Identity Users ------------------------------------------------------

    /**
     * List users using RQL query params.
     *
     * filters -- RQL filter expressions, e.g. ['isActive eq true', 'groupId eq "uuid"']
     *           Each entry is sent as a separate `filter=...` query param; the PHP
     *           RqlParser collects them all as AND conditions.
     * sort    -- RQL sort string, e.g. '-identifier' (desc) or 'displayName' (asc).
     * page    -- 1-based page number (omit or 1 = first page).
     * limit   -- items per page.
     */
    listUsers(params: {
        filters?: string[];
        sort?:    string;
        page?:    number;
        limit?:   number;
    } = {}): Observable<{ members: IdentityUserDto[]; total: number }> {
        let httpParams = new HttpParams();
        if (params.limit)              httpParams = httpParams.set('limit', String(params.limit));
        if (params.page && params.page > 1) httpParams = httpParams.set('page', String(params.page));
        if (params.sort)               httpParams = httpParams.set('sort', params.sort);
        for (const f of params.filters ?? []) {
            // Repeated `filter=...` keys -- RqlParser collects all of them as AND conditions.
            httpParams = httpParams.append('filter', f);
        }
        return this.http
            .get<HydraCollection<IdentityUserDto>>(this.manifest.identity!.usersUrl, {
                headers: this.collectionHeaders.headers,
                params:  httpParams,
            })
            .pipe(map(r => ({ members: r['member'], total: r['totalItems'] })));
    }

    createUser(dto: CreateUserDto): Observable<IdentityUserDto> {
        return this.http.post<IdentityUserDto>(this.manifest.identity!.usersUrl, dto);
    }

    getUser(id: string): Observable<IdentityUserDto> {
        const url = resolvePattern(this.manifest.identity!.userUrl, { id });
        return this.http.get<IdentityUserDto>(url);
    }

    updateUser(id: string, dto: UpdateUserDto): Observable<IdentityUserDto> {
        const url = resolvePattern(this.manifest.identity!.userUrl, { id });
        return this.http.patch<IdentityUserDto>(url, dto, this.patchHeaders);
    }

    deleteUser(id: string): Observable<void> {
        const url = resolvePattern(this.manifest.identity!.userUrl, { id });
        return this.http.delete<void>(url);
    }

    /** Every membership by group id, the primary group among them; a null primary keeps the current one. */
    assignUserGroups(id: string, groupIds: string[], primaryGroupId: string | null): Observable<void> {
        const url = resolvePattern(this.manifest.identity!.assignGroupsUrl, { id });
        return this.http.post<void>(url, { groupIds, primaryGroupId });
    }

    /** Whether the server sends the address of the groups a person can be given. */
    get hasGroupChoices(): boolean {
        return !!this.identityUrls?.groupChoicesUrl;
    }

    /** Every group a person can be given, unpaged, by label. */
    getGroupChoices(): Observable<GroupChoiceDto[]> {
        return this.http
            .get<HydraCollection<GroupChoiceDto>>(this.identityUrls!.groupChoicesUrl!, this.collectionHeaders)
            .pipe(map(r => r['member']));
    }

    /** Whether the server takes invitations: it sends every address they need. */
    get hasInvitations(): boolean {
        const m = this.identityUrls;
        return !!(m?.invitationsUrl && m.invitationSectionsUrl && m.invitationSectionUrl);
    }

    /** The sections a person can be invited to, in the server's order. */
    getInvitationSections(): Observable<InvitationSectionDto[]> {
        return this.http
            .get<HydraCollection<InvitationSectionDto>>(this.identityUrls!.invitationSectionsUrl!, this.collectionHeaders)
            .pipe(map(r => r['member']));
    }

    /** What can be given in a section: its apps and its spaces, in the server's order. */
    getSectionOffer(key: string): Observable<SectionOfferDto> {
        return this.http.get<SectionOfferDto>(resolvePattern(this.identityUrls!.invitationSectionUrl!, { key }));
    }

    /** What can be given in the first section, for a choice made for no section in particular; null without any. */
    getFirstSectionOffer(): Observable<SectionOfferDto | null> {
        return this.getInvitationSections().pipe(switchMap(sections => sections[0] ? this.getSectionOffer(sections[0].key) : of(null)));
    }

    /** All group presets an invitation may start from; none where the server offers none. */
    getGroupPresets(params: { filters?: readonly string[]; sort?: string } = {}): Observable<GroupPresetDto[]> {
        const url = this.identityUrls?.groupPresetsUrl;
        if (!url) return of([]);
        return everyPage((page, limit) => {
            let httpParams = new HttpParams().set('page', String(page)).set('limit', String(limit));
            if (params.sort) httpParams = httpParams.set('sort', params.sort);
            for (const f of params.filters ?? []) httpParams = httpParams.append('filter', f);
            return this.http
                .get<HydraCollection<GroupPresetDto>>(url, { ...this.collectionHeaders, params: httpParams })
                .pipe(map(r => r['member']));
        });
    }

    /** Whether the server keeps group presets at all: without them there is nothing to save a choice as. */
    get hasGroupPresets(): boolean {
        return !!this.identityUrls?.groupPresetsUrl;
    }

    /** A new preset; an elevated act, which the interceptor prompts for and re-sends. */
    createGroupPreset(input: GroupPresetInput): Observable<GroupPresetDto> {
        return this.http.post<GroupPresetDto>(this.presetsUrl(), input);
    }

    /** A preset changed; an elevated act. */
    updateGroupPreset(id: string, input: GroupPresetInput): Observable<GroupPresetDto> {
        return this.http.patch<GroupPresetDto>(`${this.presetsUrl()}/${encodeURIComponent(id)}`, input, this.patchHeaders);
    }

    /** A preset deleted; no invitation changes, since an invitation keeps groups, not the preset. An elevated act. */
    deleteGroupPreset(id: string): Observable<void> {
        return this.http.delete<void>(`${this.presetsUrl()}/${encodeURIComponent(id)}`);
    }

    /** Where presets live; the manifest names it, the literal is the fallback for a server that names none yet. */
    private presetsUrl(): string {
        return this.identityUrls?.groupPresetsUrl ?? '/api/v1/auth/group-presets';
    }

    /** What these groups give in this section, in the server's words; null where the server offers no summary. */
    invitationSummary(section: string, groupIds: readonly string[]): Observable<InvitationSummaryDto | null> {
        const url = this.identityUrls?.invitationSummaryUrl;
        if (!url) return of(null);
        return this.http.post<InvitationSummaryDto>(url, { section, groupIds });
    }

    /**
     * Invites an address to a section; the person joins the groups when they accept. `again` sends a new invitation to
     * an address invited before and not accepted yet: the earlier link stops working.
     */
    invite(email: string, section: string, groupIds: readonly string[], again = false): Observable<InvitationDto> {
        return this.http.post<InvitationDto>(this.identityUrls!.invitationsUrl!, { email, section, groupIds, ...(again ? { again } : {}) });
    }

    // -- Account deletions and legal holds ----------------------------------
    //
    // Every URL comes from the manifest; an older server sends none of them
    // and the surfaces stay away. Cancel, place and release are elevated
    // acts: the 403 is handled by the elevation interceptor, which prompts
    // and re-sends, so a caller only reloads on success.

    /** Whether the server exposes the deletion screens at all. */
    get hasDeletionScreens(): boolean {
        const m = this.manifest.identity;
        return !!(m?.deletionsUrl && m?.footprintsUrl && m?.userDeletionUrl && m?.userLegalHoldsUrl);
    }

    /** The settings block the holds register lives in, for the link from the screen. */
    get holdsSettingsBlock(): string | null {
        return this.manifest.identity?.holdsSettingsBlock || null;
    }

    /** The server-declared form for placing a hold (its one field: the reason). */
    get legalHoldFormId(): string | null {
        return this.manifest.identity?.legalHoldFormId || null;
    }

    listDeletions(params: {
        filters?: string[];
        sort?:    string;
        page?:    number;
        limit?:   number;
    } = {}): Observable<{ members: AccountDeletionDto[]; total: number }> {
        let httpParams = new HttpParams();
        if (params.limit)                   httpParams = httpParams.set('limit', String(params.limit));
        if (params.page && params.page > 1) httpParams = httpParams.set('page', String(params.page));
        if (params.sort)                    httpParams = httpParams.set('sort', params.sort);
        for (const f of params.filters ?? []) {
            httpParams = httpParams.append('filter', f);
        }
        return this.http
            .get<HydraCollection<AccountDeletionDto>>(this.manifest.identity!.deletionsUrl!, {
                headers: this.collectionHeaders.headers,
                params:  httpParams,
            })
            .pipe(map(r => ({ members: r['member'], total: r['totalItems'] })));
    }

    listFootprints(): Observable<FootprintDto[]> {
        return this.http
            .get<HydraCollection<FootprintDto>>(this.manifest.identity!.footprintsUrl!, this.collectionHeaders)
            .pipe(map(r => r['member']));
    }

    /**
     * The pending deletion of an account, or null when none is pending. The server answers an account with no
     * deletion pending with its state `none` (an earlier server answered 404); both are null here.
     */
    getPendingDeletion(userId: string): Observable<AccountDeletionDto | null> {
        const url = resolvePattern(this.manifest.identity!.userDeletionUrl!, { id: userId });
        return this.http.get<AccountDeletionDto | { readonly state: 'none' }>(url).pipe(
            map(d => d.state === 'none' ? null : d),
            catchError((e: { status?: number }) => e?.status === 404 ? of(null) : throwError(() => e)),
        );
    }

    cancelDeletion(userId: string): Observable<void> {
        const url = resolvePattern(this.manifest.identity!.userDeletionUrl!, { id: userId });
        return this.http.delete<void>(url);
    }

    listLegalHolds(userId: string): Observable<LegalHoldDto[]> {
        const url = resolvePattern(this.manifest.identity!.userLegalHoldsUrl!, { id: userId });
        return this.http
            .get<HydraCollection<LegalHoldDto>>(url, this.collectionHeaders)
            .pipe(map(r => r['member']));
    }

    placeLegalHold(userId: string, reason: string): Observable<LegalHoldDto> {
        const url = resolvePattern(this.manifest.identity!.userLegalHoldsUrl!, { id: userId });
        return this.http.post<LegalHoldDto>(url, { reason });
    }

    releaseLegalHold(userId: string, holdId: string): Observable<void> {
        const url = resolvePattern(this.manifest.identity!.userLegalHoldsUrl!, { id: userId }) + '/' + encodeURIComponent(holdId);
        return this.http.delete<void>(url);
    }

    // -- Signed-in sessions ---------------------------------------------------
    //
    // People's data: the list answers an elevated administrator only, and
    // every read and ending is audited by the server. Ending is an elevated
    // act: the 403 is handled by the elevation interceptor, which prompts and
    // re-sends, so a caller only reloads on success.

    /** Whether the server exposes the sessions page at all. */
    get hasSessionsPage(): boolean {
        const m = this.manifest.identity;
        return !!(m?.sessionsUrl && m?.sessionUrl && m?.userSessionsUrl);
    }

    listSessions(params: {
        page?:         number;
        itemsPerPage?: number;
        personId?:     string;
        audience?:     string;
        filters?:      ReadonlyArray<string>;
        sort?:         string;
    } = {}): Observable<{ members: ActiveSessionDto[]; total: number }> {
        let httpParams = new HttpParams();
        if (params.page && params.page > 1) httpParams = httpParams.set('page', String(params.page));
        if (params.itemsPerPage)            httpParams = httpParams.set('itemsPerPage', String(params.itemsPerPage));
        if (params.personId)                httpParams = httpParams.set('personId', params.personId);
        if (params.audience)                httpParams = httpParams.set('audience', params.audience);
        if (params.sort)                    httpParams = httpParams.set('sort', params.sort);
        // Repeated `filter=...` keys: the list reads them all, as AND conditions.
        for (const f of params.filters ?? []) httpParams = httpParams.append('filter', f);
        return this.http
            .get<HydraCollection<ActiveSessionDto>>(this.manifest.identity!.sessionsUrl!, {
                headers: this.collectionHeaders.headers,
                params:  httpParams,
            })
            .pipe(map(r => ({ members: r['member'], total: r['totalItems'] })));
    }

    /** Ends one sign-in: its tokens are revoked and its realtime connections closed. */
    endSession(sessionId: string): Observable<void> {
        const url = resolvePattern(this.manifest.identity!.sessionUrl!, { sessionId });
        return this.http.delete<void>(url);
    }

    /** Ends every sign-in of one account, and forgets its known devices. */
    endAllSessions(userId: string): Observable<void> {
        const url = resolvePattern(this.manifest.identity!.userSessionsUrl!, { id: userId });
        return this.http.delete<void>(url);
    }

    // -- Identity Groups -----------------------------------------------------

    /** Every group that passes the filters. */
    listGroups(params: { filters?: string[]; sort?: string } = {}): Observable<IdentityGroupDto[]> {
        return everyPage((page, limit) => {
            let httpParams = new HttpParams().set('page', String(page)).set('limit', String(limit));
            if (params.sort) httpParams = httpParams.set('sort', params.sort);
            for (const f of params.filters ?? []) {
                httpParams = httpParams.append('filter', f);
            }
            return this.http
                .get<HydraCollection<IdentityGroupDto>>(this.manifest.identity!.groupsUrl, {
                    headers: this.collectionHeaders.headers,
                    params:  httpParams,
                })
                .pipe(map(r => r['member']));
        });
    }

    getGroup(id: string): Observable<IdentityGroupDto> {
        const url = resolvePattern(this.manifest.identity!.groupUrl, { id });
        return this.http.get<IdentityGroupDto>(url);
    }

    createGroup(dto: CreateGroupDto): Observable<IdentityGroupDto> {
        return this.http.post<IdentityGroupDto>(this.manifest.identity!.groupsUrl, dto);
    }

    updateGroup(id: string, dto: UpdateGroupDto): Observable<IdentityGroupDto> {
        const url = resolvePattern(this.manifest.identity!.groupUrl, { id });
        return this.http.patch<IdentityGroupDto>(url, dto, this.patchHeaders);
    }

    /** GET /auth/groups/{id}/members -- the group's members, by name, unpaged. */
    listGroupMembers(groupId: string): Observable<GroupMemberDto[]> {
        return this.http.get<GroupMemberDto[] | { member?: GroupMemberDto[] }>(this.groupMembersUrl(groupId), this.collectionHeaders)
            .pipe(map(r => (Array.isArray(r) ? r : r?.member ?? [])));
    }

    /** GET /auth/groups/{id}/members/candidates?q= -- people this caller may add, not members already, at most 20. */
    groupMemberCandidates(groupId: string, q: string): Observable<GroupMemberCandidateDto[]> {
        return this.http.get<GroupMemberCandidateDto[] | { member?: GroupMemberCandidateDto[] }>(
            `${this.groupMembersUrl(groupId)}/candidates`, { ...this.collectionHeaders, params: { q } },
        ).pipe(map(r => (Array.isArray(r) ? r : r?.member ?? [])));
    }

    /** POST /auth/groups/{id}/members {userId} -- answers the member's row; one who is a member already stays as is. */
    addGroupMember(groupId: string, userId: string): Observable<GroupMemberDto> {
        return this.http.post<GroupMemberDto>(this.groupMembersUrl(groupId), { userId });
    }

    /** DELETE /auth/groups/{id}/members/{userId}. */
    removeGroupMember(groupId: string, userId: string): Observable<void> {
        return this.http.delete<void>(`${this.groupMembersUrl(groupId)}/${encodeURIComponent(userId)}`);
    }

    private groupMembersUrl(groupId: string): string {
        return `${this.manifest.identity!.groupsUrl}/${encodeURIComponent(groupId)}/members`;
    }

    deleteGroup(id: string): Observable<void> {
        const url = resolvePattern(this.manifest.identity!.groupUrl, { id });
        return this.http.delete<void>(url);
    }

    /**
     * Replace the groups whose roles are granted by holding THIS group's role
     * -- the role-inheritance edges behind `DynamicRoleHierarchy`.
     *
     * An edge means "holding the parent's role also grants the child's", so this
     * is the most privilege-bearing write in the admin. The server refuses a
     * change that would let a group grant its own role (422) -- directly or
     * through another group -- and returns the edges AS PERSISTED, which differ
     * from what was sent whenever the request contained a duplicate.
     */
    setGroupRoleGrants(id: string, grantsGroupIds: readonly string[]): Observable<{ grantsGroupIds: string[] }> {
        const url = `${resolvePattern(this.manifest.identity!.groupUrl, { id })}/role-grants`;
        return this.http.patch<{ grantsGroupIds: string[] }>(url, { grantsGroupIds }, this.patchHeaders);
    }

    /**
     * Returns all available Symfony security roles (derived from registered groups).
     * Used to populate role selectors in the Schema Editor.
     */
    getRoles(): Observable<Array<{ value: string; label: string }>> {
        const url = this.manifest.identity?.rolesUrl;
        if (!url) return of([]);
        return this.http
            .get<HydraCollection<{ value: string; label: string }>>(url)
            .pipe(map(r => r['member']));
    }
}
