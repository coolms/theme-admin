import { type Routes } from '@angular/router';
import { unsavedChangesGuard } from '@coolms/ui-angular';

/**
 * FE -- Designer feature routes.
 *
 * For the vertical slice the only surface is the DMN
 * decision-table editor, mounted directly at
 * `/admin/designer/dmn/:key`. The key segment is the same
 * `definitionKey` the backend uses for VFS path minting -- the user
 * navigates there from the cockpit (M4) or a hand-typed URL while
 * the cockpit is still pending.
 *
 * Later ships layer in:
 *  - `/admin/designer/bpmn/:key`         ( BPMN-Lite editor)
 *  - `/admin/designer/state/:key`        ( state-machine editor)
 *  - `/admin/designer` index page        (cockpit list; M4)
 *
 * The lazy-load shape mirrors every other feature module (Inbox,
 * Calendars, Schedules); standalone-component routes flatten the
 * import graph.
 */
export const DESIGNER_ROUTES: Routes = [
    {
        path: 'dmn/:key',
        loadComponent: () =>
            import('./dmn-editor.page').then(m => m.DmnEditorPage),
        canDeactivate: [unsavedChangesGuard],
        data: { activeNav: '/designer', fullHeight: true },
    },
    /**
     * -- BPMN-Lite designer page. Closes the
     * authoring -> deploy loop end-to-end. Routes to the
     * backend draft + deploy endpoints via `DesignerService`.
     */
    {
        path: 'bpmn/:key',
        loadComponent: () =>
            import('./bpmn-editor.page').then(m => m.BpmnEditorPage),
        //  Only on routes whose component actually exposes dirty().
        // dmn/:key and state/:key do NOT yet, and adding it there would
        // make the config read as guarded while nothing is checked.
        canDeactivate: [unsavedChangesGuard],
        // The breadcrumb: Home, the definitions list a workflow belongs to, then the workflow by its name.
        data: { activeNav: '/designer', fullHeight: true, breadcrumb: { label: 'Definitions', routerLink: '/definitions' } },
    },
    /**
     * -- State Machine designer page. Authors a Symfony Workflow
     * `state_machine` config visually; routes to the VFS-backed
     * draft + deploy endpoints via `DesignerService`.
     */
    {
        path: 'state/:key',
        loadComponent: () =>
            import('./state-machine-editor.page').then(
                m => m.StateMachineEditorPage,
            ),
        canDeactivate: [unsavedChangesGuard],
        data: { activeNav: '/designer', fullHeight: true },
    },
    /**
     * Slice 5 -- DMN DRD (Decision Requirements Diagram) designer
     * page. Authors a decision's requirements graph visually + saves it
     * to the decision VFS draft as DMN 1.3 XML via `DesignerService`.
     * Deploy is pending the backend `DmnXmlParser` widening past single
     * decision tables (see the page docblock).
     */
    {
        path: 'decision/:key',
        loadComponent: () =>
            import('./decision-drd-editor.page').then(
                m => m.DecisionDrdEditorPage,
            ),
        canDeactivate: [unsavedChangesGuard],
        data: { activeNav: '/designer', fullHeight: true },
    },
];
