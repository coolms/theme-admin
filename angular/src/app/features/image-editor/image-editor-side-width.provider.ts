import { inject, type Provider } from '@angular/core';
import { UserPreferencesService } from '@coolms/core-angular';
import { IMAGE_EDITOR_SIDE_PANEL_WIDTH, type SidePanelWidthStore } from '@coolms/image-editor-angular';

/** The key the image editor's side panel width is kept under, beside the console's other panel widths. */
export const IMAGE_EDITOR_SIDE_PANEL_KEY = 'imageEditor.side';

/**
 * The image editor's side panel width (properties above, layers below), kept for the person where the console keeps
 * its other panel widths: their preferences on the server, which follow them to another browser.
 */
export function provideImageEditorSideWidth(): Provider {
    return {
        provide: IMAGE_EDITOR_SIDE_PANEL_WIDTH,
        useFactory: (): SidePanelWidthStore => {
            const prefs = inject(UserPreferencesService);
            return {
                load: () => {
                    const kept = prefs.getPanelState(IMAGE_EDITOR_SIDE_PANEL_KEY);
                    return kept !== null && Number.isFinite(kept.width) && kept.width > 0 ? kept.width : null;
                },
                save: width => prefs.setPanelState(IMAGE_EDITOR_SIDE_PANEL_KEY, width, false),
            };
        },
    };
}
