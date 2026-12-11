import { createSpyObj, type SpyObj } from '../../../testing/spy-obj';
import { vi } from 'vitest';
import type { Mock } from 'vitest';
import { DestroyRef } from '@angular/core';
import { UserPreferencesService } from '@coolms/core-angular';
import { rememberPanelWidth, type ResizablePanel } from './panel-width';

/** The properties panel's width is each person's, kept per editor where the console keeps its other panel widths. */
describe('rememberPanelWidth -- the panel\'s width, kept for each person and editor', () => {
    function aPanel(): ResizablePanel & { set: number[]; emit: (w: number) => void; off: Mock } {
        const listeners: ((w: number) => void)[] = [];
        const off = vi.fn();
        const set: number[] = [];
        return {
            set, off,
            setWidth: (w: number) => set.push(w),
            onWidthChange: (l: (w: number) => void) => { listeners.push(l); return off; },
            emit: (w: number) => listeners.forEach(l => l(w)),
        };
    }
    let destroyed: (() => void)[];
    const destroyRef = { onDestroy: (fn: () => void) => { destroyed.push(fn); return () => undefined; } } as unknown as DestroyRef;

    beforeEach(() => (destroyed = []));

    it('sets the width the person chose for this editor, and keeps each new one under the editor\'s key', () => {
        const prefs = createSpyObj<UserPreferencesService>('prefs', ['getPanelState', 'setPanelState']);
        prefs.getPanelState.mockReturnValue({ width: 520, collapsed: false });
        const panel = aPanel();
        rememberPanelWidth(panel, prefs, 'designer.bpmn.properties', destroyRef);
        expect(prefs.getPanelState).toHaveBeenCalledWith('designer.bpmn.properties');
        expect(panel.set).toEqual([520]);

        panel.emit(610);
        expect(prefs.setPanelState).toHaveBeenCalledExactlyOnceWith('designer.bpmn.properties', 610, false);
    });

    it('leaves the panel at its default when nothing is kept, and stops listening when the editor goes', () => {
        const prefs = createSpyObj<UserPreferencesService>('prefs', ['getPanelState', 'setPanelState']);
        prefs.getPanelState.mockReturnValue(null);
        const panel = aPanel();
        rememberPanelWidth(panel, prefs, 'designer.state.properties', destroyRef);
        expect(panel.set).toEqual([]);
        destroyed.forEach(fn => fn());
        expect(panel.off).toHaveBeenCalled();
    });
});
