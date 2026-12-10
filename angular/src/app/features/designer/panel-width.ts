import { DestroyRef } from '@angular/core';
import { UserPreferencesService } from '@coolms/core-angular';

/** The part of the designer's properties panel this needs: its width, set and heard. */
export interface ResizablePanel {
    setWidth(width: number): void;
    onWidthChange(listener: (width: number) => void): () => void;
}

/**
 * The properties panel's width, kept for each person and each editor where the console keeps its other panel widths
 * (the person's preferences on the server): the width they chose is set when the editor opens, and each new choice is
 * kept. Without one kept, the panel has its own default.
 */
export function rememberPanelWidth(
    panel: ResizablePanel,
    prefs: UserPreferencesService,
    key: string,
    destroyRef: DestroyRef,
): void {
    const kept = prefs.getPanelState(key);
    if (kept !== null && Number.isFinite(kept.width) && kept.width > 0) {
        panel.setWidth(kept.width);
    }
    const off = panel.onWidthChange(width => prefs.setPanelState(key, width, false));
    destroyRef.onDestroy(off);
}
