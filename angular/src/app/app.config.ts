import { type ApplicationConfig, APP_INITIALIZER, inject, provideAppInitializer } from '@angular/core';
import { provideRouter, withEnabledBlockingInitialNavigation, withNavigationErrorHandler } from '@angular/router';
import { provideHttpClient, withInterceptors, withXhr } from '@angular/common/http';
import { Store } from '@ngxs/store';
import { provideCoolmsPdf } from '@coolms/pdf-angular';
import {
    EDITOR_MANIFEST_PROVIDER,
    type EditorManifestProvider,
    type EditorProfileManifest,
    provideCoolmsEditor,
    provideCoolmsEditorFormField,
} from '@coolms/editor-angular';
import { CentrifugoNotificationStreamService, CheckboxFieldWidgetComponent, CodeEditorComponent, DateFieldWidgetComponent, DynamicRecordListComponent, FileEditorRegistry, provideEditorPlaces, NOTIFICATION_STREAM, OptionSourceFilterWidgetComponent, provideDataGridFilterWidget, provideDialogsCloseOnNavigation, provideFloatingScroll, provideFieldWidget, TagFieldWidgetComponent, TaxonomyFieldWidgetComponent, TextareaFieldWidgetComponent, TextFieldWidgetComponent } from '@coolms/ui-angular';
import { MembershipsFieldComponent } from './features/identity/memberships-field.component';
import { provideVfsNodeWatch } from './features/vfs/vfs-node-watch.provider';
import { provideImageEditorRailMode } from './features/image-editor/image-editor-rail-mode.provider';
import { provideImageEditorSideWidth } from './features/image-editor/image-editor-side-width.provider';
import { loadSpreadsheetEditor } from './shared/spreadsheet-editor';
import { SHEET_DOCUMENT_MIME, XLSX_MIME, XLTX_MIME } from './shared/spreadsheet-formats';
import { provideDtmplEditors } from '@coolms/dtmpl-angular';
import { CoolmsImageEditorHostComponent, IMAGE_EDITOR_MIMES } from '@coolms/image-editor-angular';
import { routes } from './app.routes';
import { CONSOLE_ENTRIES } from './console.registry';
import { AUTH_AUDIENCE, AuthState, AppConfigState, CURRENT_SECTION, type CurrentSectionPort, authInterceptor, elevationInterceptor, passwordChangeInterceptor, sectionInterceptor, AppInitService, ComponentRegistry, provideConsole } from '@coolms/core-angular';
import { clientHeaderInterceptor } from './client-header.interceptor';
import { provideElevationPrompt } from './shell/elevation-prompt.provider';
import { pageNotOpened } from './shell/page-not-opened';
import { providePreferencesNotice } from './shell/preferences-notice.provider';
import { provideOverlayStacking } from './shell/overlay-stacking.provider';
import { CallsEndWithTheSession } from './features/rtc/calls-end-with-the-session.service';
import { APageServesOnePerson } from './shell/a-page-serves-one-person.service';
import { SectionState } from './features/sections/section.state';

// The shell's own registry binding: the shared dynamic-record list from
// ui-angular, which the modules' server layouts name. Every module's bindings
// come from its console entry (features/<feature>/entries/console.ts), through
// provideConsole() below; Identity's profile.tab slot is filled the same way.
ComponentRegistry.register('DynamicRecordList', DynamicRecordListComponent);

// File editor registry -- CodeMirror for text files
FileEditorRegistry.register('text/*',           { component: CodeEditorComponent });
FileEditorRegistry.register('application/json', { component: CodeEditorComponent });
FileEditorRegistry.register('application/xml',  { component: CodeEditorComponent });

// The DTMPL formats -- `text/x-dtmpl` and the native document -- are
// registered by `provideDtmplEditors()` in the providers below: the dialog
// that edits them is `@coolms/dtmpl-angular`'s, and so is the decision about
// which mimes it answers for.

// File editor registry -- native spreadsheet templates. A `.dsheet`
// is a JSON grid document, and this is the GRID surface for it; CodeMirror held
// the mime while that was being built, which made the format authorable only by
// someone willing to hand-edit JSON.
//
// The EXACT registration is required, not decoration: the resolver's wildcard
// fallback is the mime's first segment plus `/*` -- `application/*` -- which
// nothing registers, so `application/x-coolms-sheet+json` would otherwise miss
// every lookup and the Documents library would show "No editor is registered
// for this template format".
// It is fetched when the first spreadsheet is opened, not with the admin.
FileEditorRegistry.register(SHEET_DOCUMENT_MIME, { load: loadSpreadsheetEditor });
// An Office spreadsheet and its template open in the same grid, read and saved in place through the document xlsx
// endpoints.
FileEditorRegistry.register(XLSX_MIME, { load: loadSpreadsheetEditor });
FileEditorRegistry.register(XLTX_MIME, { load: loadSpreadsheetEditor });
// An image opened at its own address (`/files/.../photo.jpg#edit`) is drawn in the page; File System's double click
// still opens its dialog.
for (const mime of IMAGE_EDITOR_MIMES) FileEditorRegistry.register(mime, { component: CoolmsImageEditorHostComponent });



export const appConfig: ApplicationConfig = {
    providers: [
        // A sign-in here is for the admin: its tokens say so, and a refresh keeps it.
        { provide: AUTH_AUDIENCE, useValue: 'admin' },
        // An open editor's file watch: a change made elsewhere is said at once.
        provideVfsNodeWatch(),
        // The image editor's rail mode, remembered in the person's preferences.
        provideImageEditorRailMode(),
        provideImageEditorSideWidth(),
        // The section interceptor stamps `X-CoolMS-Section` and needs the
        // active slug; Sections owns that state. Binding the two here is
        // what lets `core` stay free of feature imports.
        {
            provide:    CURRENT_SECTION,
            useFactory: (store: Store): CurrentSectionPort => ({
                currentSlug: () => store.selectSnapshot(SectionState.currentSectionSlug),
            }),
            deps:       [Store],
        },
        // withEnabledBlockingInitialNavigation ensures the router waits for all
        // APP_INITIALIZER promises to resolve before starting the initial
        // navigation.  Without it the router evaluates authGuard concurrently
        // with AppInitService.load(), so RestoreSession's non-null (but expired)
        // accessToken satisfies isAuthenticated and VFS renders before the
        // interceptor has a chance to dispatch Logout.
        // A page whose part of the admin is gone since an update says so and offers a reload.
        provideRouter(routes, withEnabledBlockingInitialNavigation(), withNavigationErrorHandler(pageNotOpened)),
        // Floating elements follow their field whichever box scrolls (the main area, a dialog body, a pane).
        provideFloatingScroll(),
        // A dialog belongs to its page: every open dialog closes when the page changes.
        provideDialogsCloseOnNavigation(),
        // Interceptor order matters: section runs before auth so the
        // X-CoolMS-Section header is in place before the auth interceptor
        // queues the request behind initService.ready$. Both are pure
        // request-mutators; ordering does not affect correctness, only
        // observability.
        //
        // Elevation sits BEFORE auth on purpose: on a 403 it opens
        // the prompt and, on a grant, sends the refused request again through
        // , which re-enters auth -- so the retry carries the token that
        // is current THEN, not the one stamped before a prompt the person may
        // have left open across a refresh.
        // The client header innermost: a call the elevation interceptor sends again carries it too.
        // The password change outermost: it sees each call's final answer, after a refresh or an elevation retry, and
        // sends the person to the change on the declared refusal.
        provideHttpClient(withXhr(), withInterceptors([
            passwordChangeInterceptor, sectionInterceptor, elevationInterceptor, authInterceptor, clientHeaderInterceptor,
        ])),
        // Overlays stack by z-index, not in the browser's top layer: toasts, the context menu and call overlays
        // must be able to sit above a dialog (see the provider).
        provideOverlayStacking(),
        // The prompt core asks for through its port: a CDK dialog here.
        provideElevationPrompt(),
        // A refusal to store the person's preferences, shown through core's port as a toast.
        providePreferencesNotice(),
        // A file opens in its editor where the person left it.
        provideEditorPlaces(() => {
            const store = inject(Store);
            return () => store.selectSnapshot(AuthState.accessToken);
        }),
        // A signed-out browser closes its own calls: the server ends a 1:1
        // call by telling the OTHER party, and this one never hears it.
        provideAppInitializer(() => inject(CallsEndWithTheSession).start()),
        // Another person signing in where someone was signed in before gets a page loaded anew.
        provideAppInitializer(() => inject(APageServesOnePerson).start()),
        // Centrifugo realtime replaces the
        // 2 s polling stream. `PollingNotificationStreamService` stays
        // in the repo as a fallback reference; remove once
        // confidence builds.
        { provide: NOTIFICATION_STREAM, useExisting: CentrifugoNotificationStreamService },
        {
            provide: APP_INITIALIZER,
            useFactory: (init: AppInitService) => () => init.load(),
            deps: [AppInitService],
            multi: true,
        },

 // the viewer federation. PDF lives in `@coolms/pdf-angular` and registers
        // itself via `provideCoolmsPdf()`. DOCX hasn't been extracted to
        // `@coolms/word` yet, so register the component inline here --
        // the bootstrap call is the only thing that has to move when
        // the Word frontend package is created.
        provideCoolmsPdf(),

        // Bridge: built-in handlers + foundation Tiptap extensions.
        ...provideCoolmsEditor(),
        // The DTMPL dialog as the file editor for `text/x-dtmpl` and the
        // native document. The widget translation it asks for through
        // DTMPL_CONTENT_ADAPTER comes from Content's console entry, so a
        // build without that module opens the body with its tokens visible
        // instead of failing.
        provideDtmplEditors(),
        // formField universal atom: registers `formField.upsert` action handler
        // (opens the picker dialog) and the `formField` Tiptap extension factory.
        ...provideCoolmsEditorFormField(),
        // Built-in field widgets: the registry is the single resolution path for
        // every field-panel input. A field with no richer module widget resolves
        // to one of these by its `type` (`text` is also the fallback for unknown
        // types), so there is no hardcoded per-type input branch in the renderer.
        provideFieldWidget('text', TextFieldWidgetComponent),
        provideFieldWidget('textarea', TextareaFieldWidgetComponent),
        provideFieldWidget('date', DateFieldWidgetComponent),
        // `checkbox` and `boolean` are one type under two spellings: module field
        // YAML writes `checkbox`, the schema editor's dropdown offers `boolean`,
        // and FieldTypeMap stores both as `bool`. Both must resolve to the switch
        // or a field created from the dropdown renders no control at all.
        provideFieldWidget('checkbox', CheckboxFieldWidgetComponent),
        provideFieldWidget('boolean', CheckboxFieldWidgetComponent),
        // Tag module's field-widget: a field declared `type: tags` renders the
        // `<app-tag-input>` badge/search input (field-widget registry). Gated on
        // the backend advertising a `widget` for the field, so it lights up only
        // where the Tag module is installed.
        provideFieldWidget('tags', TagFieldWidgetComponent),
        // Taxonomy module's field-widget: a field declared `type: taxonomy`
        // renders the category multi-picker (scoped tree + inline create).
        provideFieldWidget('taxonomy', TaxonomyFieldWidgetComponent),
        // The user dialog's Groups field: memberships, the primary group, the administrators' group apart.
        provideFieldWidget('memberships', MembershipsFieldComponent),
        // DataGrid filter-widget registry (the operator-aware sibling of the
        // field-widget registry): a column declaring `filterWidget.kind:
        // 'option-source'` renders the grouped multi-select in the filter row.
        // Reference widget; activates only for columns that opt in via the
        // backend `filterWidget` descriptor (additive, non-breaking).
        provideDataGridFilterWidget('option-source', OptionSourceFilterWidgetComponent),
        // App-side adapter that feeds the bridge from NgXS-cached ApiManifest.
        // Bridge stays storage-agnostic; this is the only place the
        // theme-admin app translates its state shape into bridge shape.
        {
            provide: EDITOR_MANIFEST_PROVIDER,
            useFactory: (): EditorManifestProvider => {
                const store = inject(Store);
                return {
                    getProfile(name: string): EditorProfileManifest | null {
                        const manifest = store.selectSnapshot(AppConfigState.manifest);
                        return manifest?.editor?.profiles?.[name] ?? null;
                    },
                };
            },
        },
        // console@1: the store (the shell's states and every module's), the
        // modules' registry bindings, and their provisions -- from the entries
        // scripts/assemble-console.mjs collected. LAST, because a module's
        // provision extends a library registry provided above (the editor
        // bridge, the PDF viewer), as the hand-written lines did.
        provideConsole(CONSOLE_ENTRIES, { hostStates: [AppConfigState, AuthState, SectionState] }),
    ],
};
