import { firstFit, givingWayUnits, menuCount, sectionPlans, type SectionPlan, type SectionShape } from '@coolms/ui-angular';

import FIXTURE from './header-give-way.fixture.json';

/**
 * The contract's shared fixture (design-tokens contract/fixtures/header-give-way.json, pinned in design-tokens.lock.json):
 * the same rows of actions, as the server declares them, give the same row in every kit. Each case's parts take the
 * widths the fixture states, with no gaps and no padding; the kit's own giving-way order (its units and its plans) picks
 * the first plan that fits each room, and what that plan draws is compared with the fixture: the ids in the row, which
 * carry their labels, whether the title is cut, and More's order. The measuring of real widths is section-fit's own
 * specs'; this is the order.
 */
interface Part { readonly id: string; readonly icon?: boolean; readonly width: number; readonly iconWidth?: number; readonly overflow?: number }
interface Room { readonly room: number; readonly row: string[]; readonly labelled: string[]; readonly titleCut: boolean; readonly menu?: string[] }
interface Case {
    readonly name: string;
    readonly title: { readonly width: number };
    readonly titleFloor: number;
    readonly moreWidth: number;
    readonly actions: readonly Part[];
    readonly primary?: Part;
    readonly expect: readonly Room[];
}

function drawn(c: Case, plan: SectionPlan): { width: number; row: string[]; labelled: string[]; titleCut: boolean; menu: string[] | null } {
    const others = c.actions.filter((a) => a.overflow !== 0);
    const menuOnly = c.actions.filter((a) => a.overflow === 0);
    const units = givingWayUnits(others.map((a) => ({ id: a.id, label: a.id, icon: a.icon ? 'x' : undefined, overflow: a.overflow })));
    const shape = shapeOf(c);
    const count = menuCount(shape, plan);
    const titleCut = plan.fit >= 3;
    let width = titleCut ? Math.min(c.titleFloor, c.title.width) : c.title.width;
    const row: string[] = [];
    const labelled: string[] = [];
    for (const a of others) {
        const unit = units.get(a.id) ?? 0;
        if (unit <= plan.moved) continue;
        row.push(a.id);
        const bare = unit <= plan.bare && a.icon === true;
        width += bare ? a.iconWidth ?? a.width : a.width;
        if (!bare) labelled.push(a.id);
    }
    if (count === 1 && menuOnly.length === 1) {
        const a = menuOnly[0];
        row.push(a.id);
        const bare = plan.loneBare === true && a.icon === true;
        width += bare ? a.iconWidth ?? a.width : a.width;
        if (!bare) labelled.push(a.id);
    }
    const p = c.primary;
    if (p && !plan.primaryMoved) {
        row.push(p.id);
        const bare = plan.primaryBare && p.icon === true;
        width += bare ? p.iconWidth ?? p.width : p.width;
        if (!bare) labelled.push(p.id);
    }
    let menu: string[] | null = null;
    if (count >= 2) {
        row.push('more');
        width += c.moreWidth;
        const gone = others.filter((a) => (units.get(a.id) ?? 0) <= plan.moved)
            .sort((x, y) => (units.get(x.id) ?? 0) - (units.get(y.id) ?? 0));
        menu = [...(p && plan.primaryMoved ? [p.id] : []), ...gone.map((a) => a.id), ...menuOnly.map((a) => a.id)];
    }

    return { width, row, labelled, titleCut, menu };
}

function shapeOf(c: Case): SectionShape {
    const others = c.actions.filter((a) => a.overflow !== 0);
    const units = givingWayUnits(others.map((a) => ({ id: a.id, label: a.id, icon: a.icon ? 'x' : undefined, overflow: a.overflow })));
    const counts: number[] = [];
    const icons: boolean[] = [];
    for (const a of others) {
        const u = (units.get(a.id) ?? 1) - 1;
        counts[u] = (counts[u] ?? 0) + 1;
        icons[u] = (icons[u] ?? false) || a.icon === true;
    }
    const menuOnly = c.actions.filter((a) => a.overflow === 0);

    return {
        primary: c.primary === undefined ? 'none' : c.primary.icon ? 'icon' : 'label',
        units: Array.from(counts, (n) => n ?? 0),
        unitIcons: Array.from(icons, (b) => b ?? false),
        menuOnly: menuOnly.length,
        loneIcon: menuOnly.length === 1 && menuOnly[0].icon === true,
    };
}

describe('the contract\'s shared fixture: a header gives way in the same order in every kit', () => {
    const cases = (FIXTURE as unknown as { cases: Case[] }).cases;

    it('has its cases (the file is the pinned one, not an empty stand-in)', () => {
        expect(cases.length).toBeGreaterThanOrEqual(6);
        expect(cases.reduce((n, c) => n + c.expect.length, 0)).toBeGreaterThanOrEqual(30);
    });

    for (const c of (FIXTURE as unknown as { cases: Case[] }).cases) {
        it(c.name, () => {
            const plans = sectionPlans(shapeOf(c));
            for (const e of c.expect) {
                const plan = firstFit(plans, (p) => drawn(c, p).width <= e.room);
                const got = drawn(c, plan);
                expect(got.row).withContext(`row at ${e.room}`).toEqual(e.row);
                expect([...got.labelled].sort()).withContext(`labelled at ${e.room}`).toEqual([...e.labelled].sort());
                expect(got.titleCut).withContext(`title cut at ${e.room}`).toBe(e.titleCut);
                if (e.menu !== undefined) expect(got.menu).withContext(`More at ${e.room}`).toEqual(e.menu);
            }
        });
    }
});
