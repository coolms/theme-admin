import type { SectionOfferDto } from './identity.types';
import { hasSomethingIn, levelOf, missingFor, offeredGroups, suggestedGroups, withApp, withLevel, withTheirApps, withoutSpace } from './section-offer';

/** A section with three levels in one space, more than any has today: the number is the server's. */
const OFFER: SectionOfferDto = {
    key: 'workspace', label: 'Workspace', groupId: 'g-in',
    apps: [
        { key: 'mail', label: 'Mail', description: null, groupId: 'g-mail', on: true },
        { key: 'document', label: 'Documents', description: null, groupId: 'g-doc', on: true },
        { key: 'calendar', label: 'Calendar', description: null, groupId: 'g-cal', on: false },
    ],
    spaces: [
        { key: 'shared', label: 'Shared', on: true, apps: [{ key: 'document', label: 'Documents', levels: [
            { key: 'none', label: 'None', groupId: null },
            { key: 'view', label: 'Can view', groupId: 'g-shared-view' },
            { key: 'edit', label: 'Can edit', groupId: 'g-shared-edit', on: true },
        ] }] },
        { key: 'site:default', label: 'Website: Main Site', on: false, apps: [{ key: 'document', label: 'Documents', levels: [
            { key: 'none', label: 'None', groupId: null },
            { key: 'edit', label: 'Can edit', groupId: 'g-site-edit', on: true },
        ] }] },
    ],
};
const [SHARED, SITE] = OFFER.spaces;
const sorted = (groups: ReadonlySet<string>): string[] => [...groups].sort();

describe('what a section offers, read and changed as groups', () => {
    it('begins with the apps and the spaces the server suggests, and no other space', () => {
        expect(sorted(suggestedGroups(OFFER))).toEqual(['g-doc', 'g-mail', 'g-shared-edit']);
    });

    it('reads the level held, and the one that gives nothing where none is', () => {
        expect(levelOf(SHARED.apps[0], new Set(['g-shared-view']))).toBe('view');
        expect(levelOf(SHARED.apps[0], new Set(['g-doc']))).toBe('none');
        expect(hasSomethingIn(SHARED, new Set(['g-shared-view']))).toBe(true);
        expect(hasSomethingIn(SITE, new Set(['g-shared-view']))).toBe(false);
    });

    it('puts one level in place of another, in that space alone', () => {
        const before = new Set(['g-doc', 'g-shared-view', 'g-site-edit']);
        expect(sorted(withLevel(before, SHARED.apps[0], 'edit'))).toEqual(['g-doc', 'g-shared-edit', 'g-site-edit']);
        expect(sorted(withLevel(before, SHARED.apps[0], 'none'))).toEqual(['g-doc', 'g-site-edit']);
    });

    it('takes an app away with its levels in every space, and gives it without any', () => {
        const before = new Set(['g-mail', 'g-doc', 'g-shared-edit', 'g-site-edit']);
        expect(sorted(withApp(OFFER, before, OFFER.apps[1], false))).toEqual(['g-mail']);
        expect(sorted(withApp(OFFER, new Set(['g-mail']), OFFER.apps[1], true))).toEqual(['g-doc', 'g-mail']);
    });

    it('an app that needs another goes with it, and is said to lack it until then', () => {
        const calls = { key: 'calls', label: 'Calls', description: null, groupId: 'g-calls', on: true, needs: ['mail'] };
        const offer: SectionOfferDto = { ...OFFER, apps: [...OFFER.apps, calls] };
        expect(missingFor(offer, new Set(['g-doc']), calls).map(app => app.label)).toEqual(['Mail']);
        expect(missingFor(offer, new Set(['g-mail']), calls)).toEqual([]);
        expect(missingFor(offer, new Set(), offer.apps[0]), 'most need nothing').toEqual([]);
        expect(sorted(withApp(offer, new Set(['g-mail', 'g-calls', 'g-doc']), offer.apps[0], false))).toEqual(['g-doc']);
        expect(sorted(withApp(offer, new Set(['g-mail', 'g-calls']), calls, false))).toEqual(['g-mail']);
    });

    it('takes a space away and leaves the app', () => {
        expect(sorted(withoutSpace(new Set(['g-doc', 'g-shared-edit', 'g-site-edit']), SITE))).toEqual(['g-doc', 'g-shared-edit']);
    });

    it('adds the app a held level needs, as an older preset may name the level alone', () => {
        expect(sorted(withTheirApps(OFFER, new Set(['g-shared-edit'])))).toEqual(['g-doc', 'g-shared-edit']);
    });

    it('never touches a group the offer does not name, nor the set it was given', () => {
        const before = new Set(['g-other', 'g-doc', 'g-shared-edit']);
        expect(sorted(withApp(OFFER, before, OFFER.apps[1], false))).toEqual(['g-other']);
        expect(sorted(withoutSpace(before, SHARED))).toEqual(['g-doc', 'g-other']);
        expect(sorted(before)).toEqual(['g-doc', 'g-other', 'g-shared-edit']);
        expect(offeredGroups(OFFER).has('g-other')).toBe(false);
        expect(offeredGroups(OFFER).has('g-in')).toBe(false);
    });
});
