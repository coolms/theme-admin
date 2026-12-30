// Cut from the shell's api/api.service.ts: the DTOs of the Identity (manifest.identity.*; getSettings/getRoles through core-angular's IdentityApiClient and the identity manifest) endpoints, verbatim.

// --- Auth DTOs ----------------------------------------------------------------


export interface ProfileSection {
    readonly section: string;
    readonly label:   string;
    readonly icon:    string;
    readonly formId:  string;
}

// --- Identity user/group DTOs -------------------------------------------------

export interface IdentityGroupDto {
    id:          string;
    name:        string;
    label:       string | null;
    role:        string;
    isSystem:    boolean;
    description: string | null;
    memberCount: number;
    /**
     * Groups whose roles are granted by holding THIS group's role -- one
     * hop, the stored edges, not the transitive closure the security hierarchy
     * computes.
     *
     * Present on the ITEM read only; the LIST leaves it absent rather than
     * walking the relation table once per row for something nothing sorts on.
     * Hence optional: `undefined` means "not loaded", `[]` means "grants
     * nothing", and the editor must not confuse the two.
     */
    grantsGroupIds?: string[];
}

/** A legal hold as the deletions list describes it: who placed it and why, whether it still stands. */
export interface AccountDeletionHoldDto {
    id:               string;
    reason:           string;
    placedBy:         string;
    placedByLabel:    string | null;
    placedAt:         string;
    active:           boolean;
    releasedAt?:      string | null;
    releasedBy?:      string | null;
    releasedByLabel?: string | null;
}

/** The last fire of a deletion's schedule row: the hold's name on a skip, the sentence on a success. */
export interface AccountDeletionRunDto {
    outcome:     'success' | 'skipped' | 'failed';
    at:          string;
    detail?:     string | null;
    error?:      string | null;
}

/** What an executed deletion reached, from the record: four lists, whether or not a schedule row fired. */
export interface AccountDeletionCoverageDto {
    erased:    string[];
    minimised: string[];
    kept:      string[];
    uncovered: string[];
}

export type AccountDeletionState = 'pending' | 'held' | 'cancelled' | 'executed';

/** One row of GET /auth/deletions, and the body of GET /auth/users/{id}/deletion. */
export interface AccountDeletionDto {
    id:               string;
    userId:           string;
    accountLabel:     string | null;
    requestedByKind:  'person' | 'administrator';
    requestedBy?:     string | null;
    requestedByLabel: string | null;
    requestedAt:      string;
    dueAt:            string;
    daysLeft?:        number | null;
    state:            AccountDeletionState;
    cancelledAt?:     string | null;
    cancelledByKind?: string | null;
    executedAt?:      string | null;
    heldByHoldId?:    string | null;
    hold?:            AccountDeletionHoldDto | null;
    nextAttemptAt?:   string | null;
    run?:             AccountDeletionRunDto | null;
    coverage?:        AccountDeletionCoverageDto | null;
}

/** One live sign-in of GET /auth/sessions: who, since when, from where, with which audience. */
export interface ActiveSessionDto {
    sessionId:        string;
    person:           { id: string; primaryIdentifier?: string | null; displayName?: string | null };
    audience?:        string | null;
    startedAt?:       string | null;
    lastRefreshedAt?: string | null;
    expiresAt?:       string | null;
    ipAddress?:       string | null;
    browser?: string | null;
    device?: string | null;
    userAgent?:       string | null;
    /** The sign-in this very request comes from: the reader's own, here. */
    current?:         boolean;
}

/** One hold of GET /auth/users/{id}/legal-holds. */
export interface LegalHoldDto {
    id:          string;
    userId:      string;
    placedBy:    string;
    reason:      string;
    placedAt:    string;
    active:      boolean;
    releasedAt?: string | null;
    releasedBy?: string | null;
}

/** One declaration of GET /auth/footprints, with the holds register's values for a category that can hold. */
export interface FootprintDto {
    category:       string;
    label:          string;
    module:         string;
    tables:         string[];
    action:         'delete' | 'minimise' | 'keep';
    canHold:        boolean;
    obligation?:    string | null;
    durationDays?:  number | null;
    obligationKey?: string | null;
    durationKey?:   string | null;
}

export interface IdentityUserDto {
    id:            string;
    identifier:    string;
    identifierType: string;
    isVerified:    boolean;
    identifiers:   Array<{ type: string; value: string; isPrimary: boolean; isVerified: boolean }>;
    avatarUrl:     string | null;
    avatarColor?:  string | null;
    firstName:     string | null;
    lastName:      string | null;
    fullName:      string;
    roles:         string[];
    isActive:      boolean;
    lastLoginAt:   string | null;
    createdAt:     string;
    primaryGroup:  { id: string; name: string; label: string | null } | null;
    groups:        Array<{ id: string; name: string; role: string }>;
    groupsCount:   number;
    uiPrefs:       Record<string, unknown>;
}

/**
 * One group a person can be given, as GET /auth/group-choices lists it: its label (null when it has none: the key
 * then stands in, as a hint), its key, its one-line description, whether it is the administrators' group (drawn
 * apart), whether its rights act only in an elevated session, and the server's note on it (the administrators' group
 * and any elevation group carry one).
 */
export interface GroupChoiceDto {
    id:          string;
    label:       string | null;
    name:        string;
    description: string | null;
    admin:       boolean;
    elevation:   boolean;
    note?:       string | null;
    /**
     * False for a group that gives nothing (user, inbox, desk): not offered for choosing, though a person already in it
     * keeps it until it is taken away. Absent (an older server) reads as true.
     */
    assignable?: boolean;
}

/** An app a person can be given in a section; `on` when an invitation begins with it. */
export interface OfferedAppDto {
    key:         string;
    label:       string;
    description: string | null;
    groupId:     string;
    on:          boolean;
    /** The keys of the apps this one is of no use without; absent or empty for most. */
    needs?:      string[];
}

/** How much a person can have of an app in a space; the one with no group gives nothing. */
export interface OfferedLevelDto {
    key:          string;
    label:        string;
    description?: string | null;
    groupId:      string | null;
    /** Whether a space given at first begins with this level. */
    on?:          boolean;
}

/** An app that keeps content in a space, under the key it has among the section's apps. */
export interface OfferedSpaceAppDto {
    key:    string;
    label:  string;
    levels: OfferedLevelDto[];
}

/** A space of a section; `on` when an invitation begins with it. */
export interface OfferedSpaceDto {
    key:   string;
    label: string;
    on:    boolean;
    apps:  OfferedSpaceAppDto[];
}

/** What can be given in one section: its apps, and its spaces with the apps that keep content in them. */
export interface SectionOfferDto {
    key:      string;
    label:    string;
    /** The group that lets a person into the section. */
    groupId?: string;
    apps:     OfferedAppDto[];
    spaces:   OfferedSpaceDto[];
    /** Whether the server keeps its mail on its own machine, so that no invitation reaches a person. */
    lettersKept?: boolean;
}

/** A named starting point for an invitation: picking it ticks exactly its groups. The invitation stores groups. */
export interface GroupPresetDto {
    id:          string;
    name:        string;
    description: string | null;
    groupIds:    string[];
    /** When it was last changed; absent from an older server. */
    updatedAt?:  string;
}

/** What a preset is written with: its name, a line on what it is for, and the groups it ticks. */
export interface GroupPresetInput {
    name:        string;
    description: string | null;
    groupIds:    string[];
}

/** What a choice gives, in the server's words, and the groups the person inviting may not give, with why. */
export interface InvitationSummaryDto {
    lines:   string[];
    /** The apps used, and the spaces seen with the levels; absent from an older server. */
    uses?:   string[];
    sees?:   string[];
    refused: { groupId: string; reason: string }[];
}

/** A section a person can be invited to: where they sign in. */
export interface InvitationSectionDto {
    key:   string;
    label: string;
}

/** An invitation as the server answers its creation. */
export interface InvitationDto {
    id:        string;
    email:     string;
    groupIds:  string[];
    section:   string;
    state:     string;
    expiresAt: string;
    /** Whether its mail was handed over for sending; absent from a server that does not say. */
    mailed?:   boolean;
    /**
     * Where that mail went: on its way out, or kept on the server's own machine; null when none could be made, absent
     * from a server that does not say.
     */
    letter?:   'handed over' | 'kept' | null;
}

/** A person's groups as the user dialog edits them: every membership, the primary group among them. */
export interface MembershipsValue {
    groupIds:       string[];
    primaryGroupId: string | null;
}

export interface UpdateUserDto {
    firstName?: string | null;
    lastName?:  string | null;
    isActive?:  boolean;
    /** Why the account is made inactive: the server requires it then, and records it with who and when. */
    deactivatedReason?: string | null;
}

export interface CreateUserDto {
    identifier:  string;
    password:    string;
    firstName?:  string | null;
    lastName?:   string | null;
    isActive?:   boolean;
    /** Why the account is created inactive: required by the server when isActive is false. */
    deactivatedReason?: string | null;
    /** Sent only when the form has the Groups field: every membership, the primary group among them. */
    groupIds?:       string[];
    primaryGroupId?: string | null;
}

export interface CreateGroupDto {
    name:         string;
    label?:       string | null;
    description?: string | null;
}

export interface UpdateGroupDto {
    label?:       string | null;
    description?: string | null;
}

/** One member of a group, as GET /auth/groups/{id}/members answers it. */
export interface GroupMemberDto {
    readonly id: string;
    /** Absent when the person has none: shown as "No name". */
    readonly name?: string | null;
    /** This group is the person's primary group. */
    readonly primary: boolean;
    readonly state: 'active' | 'deactivated';
}

/** A person who may be added to a group. */
export interface GroupMemberCandidateDto {
    readonly userId: string;
    readonly name?: string | null;
    readonly identifier?: string | null;
}
