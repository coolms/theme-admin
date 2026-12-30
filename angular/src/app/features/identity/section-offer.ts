import type { OfferedAppDto, OfferedSpaceAppDto, OfferedSpaceDto, SectionOfferDto } from './identity.types';

/**
 * What a person is given in a section, as the set of groups they are in, read and changed against what the server
 * offers there. Everything named here comes from that answer; groups it does not name are never touched.
 */
export type Groups = ReadonlySet<string>;

function groupsOfLevels(app: OfferedSpaceAppDto): string[] {
    return app.levels.flatMap(level => level.groupId === null ? [] : [level.groupId]);
}

/** The level a person has of an app in a space: the last one offered whose group they are in, or the one with no group. */
export function levelOf(app: OfferedSpaceAppDto, groups: Groups): string | null {
    const held = app.levels.filter(level => level.groupId !== null && groups.has(level.groupId)).at(-1);
    return (held ?? app.levels.find(level => level.groupId === null))?.key ?? null;
}

/** Whether the person has any level of any app in a space. */
export function hasSomethingIn(space: OfferedSpaceDto, groups: Groups): boolean {
    return space.apps.some(app => groupsOfLevels(app).some(id => groups.has(id)));
}

/** The groups, with the app of every level held: a level is of no use to a person who has not the app. */
export function withTheirApps(offer: SectionOfferDto, groups: Groups): Set<string> {
    const next = new Set(groups);
    for (const app of offer.spaces.flatMap(space => space.apps)) {
        if (!groupsOfLevels(app).some(id => groups.has(id))) continue;
        const own = offer.apps.find(one => one.key === app.key);
        if (own) next.add(own.groupId);
    }
    return next;
}

/** The groups the server names in its offer: the only ones an invitation or a preset can hold. */
export function offeredGroups(offer: SectionOfferDto): Set<string> {
    return new Set([
        ...offer.apps.map(app => app.groupId),
        ...offer.spaces.flatMap(space => space.apps.flatMap(groupsOfLevels)),
    ]);
}

/** Each offered group in words: the app, or the app and its level in a space. */
export function namesOfGroups(offer: SectionOfferDto): Map<string, string> {
    return new Map([
        ...offer.apps.map(app => [app.groupId, app.label] as const),
        ...offer.spaces.flatMap(space => space.apps.flatMap(app => app.levels.flatMap(level =>
            level.groupId === null ? [] : [[level.groupId, `${space.label}: ${app.label} (${level.label})`] as const]))),
    ]);
}

/** What the server suggests to begin with: its apps, and in the spaces given at first the levels marked so. */
export function suggestedGroups(offer: SectionOfferDto): Set<string> {
    const levels = offer.spaces.filter(space => space.on).flatMap(space => space.apps).flatMap(app => app.levels);
    return withTheirApps(offer, new Set([
        ...offer.apps.filter(app => app.on).map(app => app.groupId),
        ...levels.flatMap(level => level.on === true && level.groupId !== null ? [level.groupId] : []),
    ]));
}

/** The apps this one needs that the person has not: it can be given only once there are none. */
export function missingFor(offer: SectionOfferDto, groups: Groups, app: OfferedAppDto): OfferedAppDto[] {
    return offer.apps.filter(other => (app.needs ?? []).includes(other.key) && !groups.has(other.groupId));
}

/** An app given or taken. Taken, it goes with every level of it in the spaces, and with the apps that need it. */
export function withApp(offer: SectionOfferDto, groups: Groups, app: OfferedAppDto, on: boolean): Set<string> {
    let next = new Set(groups);
    if (on) {
        next.add(app.groupId);
        return next;
    }
    next.delete(app.groupId);
    for (const one of offer.spaces.flatMap(space => space.apps).filter(one => one.key === app.key)) {
        for (const id of groupsOfLevels(one)) next.delete(id);
    }
    for (const other of offer.apps.filter(one => next.has(one.groupId) && (one.needs ?? []).includes(app.key))) {
        next = withApp(offer, next, other, false);
    }
    return next;
}

/** One level of an app in a space, in place of any other of it there. */
export function withLevel(groups: Groups, app: OfferedSpaceAppDto, key: string): Set<string> {
    const next = new Set(groups);
    for (const id of groupsOfLevels(app)) next.delete(id);
    const group = app.levels.find(level => level.key === key)?.groupId ?? null;
    if (group !== null) next.add(group);
    return next;
}

/** The groups without anything in a space. */
export function withoutSpace(groups: Groups, space: OfferedSpaceDto): Set<string> {
    const next = new Set(groups);
    for (const id of space.apps.flatMap(groupsOfLevels)) next.delete(id);
    return next;
}
