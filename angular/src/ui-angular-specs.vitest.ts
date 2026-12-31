/**
 * Pulls `@coolms/ui-angular`'s specs into the admin suite.
 *
 * The test builder discovers spec files under the PROJECT ROOT only, and its
 * `include` will not climb above it -- an `../../ui-angular/**` glob is
 * accepted and silently matches nothing. So when the kit moved out of
 * src/app/shared the 23 spec files it had then left the run without a word,
 * taking the suite from 656 to 375 while still reporting SUCCESS. (Two of them
 * have since moved on again, into `@coolms/sheet-editor-angular`.) Importing
 * them from a
 * file that IS under the root registers their `describe` blocks when the
 * bundle is evaluated.
 *
 * This list is hand-maintained and would rot in exactly the same silence, so
 * `npm run lint:specs` compares it against the files on disk and fails if they
 * disagree. Add a spec to the package, add it here -- or let the check tell
 * you that you did not.
 */
import '../../../ui-angular/src/context-menu/context-menu.component.spec';
import '../../../ui-angular/src/context-menu/context-menu.service.spec';
import '../../../ui-angular/src/datagrid/any-of.spec';
import '../../../ui-angular/src/datagrid/column-chooser.component.spec';
import '../../../ui-angular/src/datagrid/datagrid-dates-never-cut.spec';
import '../../../ui-angular/src/datagrid/datagrid-declared-rows.spec';
import '../../../ui-angular/src/datagrid/datagrid-empty-state.spec';
import '../../../ui-angular/src/datagrid/datagrid-filter-kept.spec';
import '../../../ui-angular/src/datagrid/datagrid-group-by.spec';
import '../../../ui-angular/src/datagrid/datagrid-header-inset.spec';
import '../../../ui-angular/src/datagrid/datagrid-keyboard-overlay.spec';
import '../../../ui-angular/src/datagrid/datagrid-range-filters.spec';
import '../../../ui-angular/src/datagrid/datagrid-refused-list.spec';
import '../../../ui-angular/src/datagrid/declared-rows-notice.component.spec';
import '../../../ui-angular/src/datagrid/declared-rows.source.spec';
import '../../../ui-angular/src/dynamic-form/dynamic-form-readonly-fields.spec';
import '../../../ui-angular/src/dynamic-form/fields/relation-field.component.spec';
import '../../../ui-angular/src/dynamic-form/fields/select-field.component.spec';
import '../../../ui-angular/src/dynamic-form/fields/select-lists-in-overlay.spec';
import '../../../ui-angular/src/dynamic-form/dynamic-layout-tabs-one-height.spec';
import '../../../ui-angular/src/ui/capability-state.spec';
import '../../../ui-angular/src/ui/cms-page-header.component.spec';
import '../../../ui-angular/src/ui/code-editor/code-editor.versioned-save.spec';
import '../../../ui-angular/src/ui/dialog/destructive-confirm-focus.spec';
import '../../../ui-angular/src/ui/dialog/dialogs-close-on-navigation.spec';
import '../../../ui-angular/src/ui/dialog/editor-dialog-size.spec';
import '../../../ui-angular/src/ui/unsaved-changes.spec';
import '../../../ui-angular/src/ui/dialog/input-dialog.component.spec';
import '../../../ui-angular/src/ui/dialog/native-dialog.service.spec';
import '../../../ui-angular/src/ui/directory-picker/cms-directory-picker.component.spec';
import '../../../ui-angular/src/ui/dual-listbox/cms-dual-listbox.component.spec';
import '../../../ui-angular/src/ui/dropzone/cms-dropzone.directive.spec';
import '../../../ui-angular/src/ui/dtmpl-token-input/cms-dtmpl-token-input.component.spec';
import '../../../ui-angular/src/ui/entity-picker/cms-entity-picker.component.spec';
import '../../../ui-angular/src/ui/esc-coordinator/esc-coordinator.service.spec';
import '../../../ui-angular/src/ui/keyboard-scope/keyboard-scope.service.spec';
import '../../../ui-angular/src/ui/explorer-accordion/space-selection.store.spec';
import '../../../ui-angular/src/ui/files-picker/cms-files-picker.component.spec';
import '../../../ui-angular/src/ui/filter-builder/cms-filter-builder.component.spec';
import '../../../ui-angular/src/ui/filter-menu/cms-filter-menu.component.spec';
import '../../../ui-angular/src/ui/item-interactions/cms-item-interactions.directive.spec';
import '../../../ui-angular/src/ui/layout-actions.service.spec';
import '../../../ui-angular/src/ui/layout-tree-editor/layout-tree-editor.component.spec';
import '../../../ui-angular/src/ui/lazy-select/lazy-select.component.spec';
import '../../../ui-angular/src/ui/multi-option-select/multi-option-select.component.spec';
import '../../../ui-angular/src/ui/overlay/floating-menus.spec';
import '../../../ui-angular/src/ui/overlay/floating-scroll.spec';
import '../../../ui-angular/src/ui/page-toolbar.component.spec';
import '../../../ui-angular/src/ui/pane-splitter/cms-pane-splitter.component.spec';
import '../../../ui-angular/src/ui/pane-toolbar/cms-pane-toolbar.component.spec';
import '../../../ui-angular/src/ui/section-head/cms-section-head.component.spec';
import '../../../ui-angular/src/ui/section-head/section-fit.spec';
import '../../../ui-angular/src/ui/range-picker/prefs-format.spec';
import '../../../ui-angular/src/ui/range-picker/range-pickers-floating.spec';
import '../../../ui-angular/src/ui/settings-shell/cms-settings-shell.component.spec';
import '../../../ui-angular/src/ui/state/error-banner.component.spec';
import '../../../ui-angular/src/ui/state/page-closure.spec';
import '../../../ui-angular/src/ui/state/state.component.spec';
import '../../../ui-angular/src/ui/state/state-fills-its-panel.spec';
import '../../../ui-angular/src/ui/list-box/cms-list-box.component.spec';
import '../../../ui-angular/src/ui/tab-strip.component.spec';
import '../../../ui-angular/src/ui/title-input-host.spec';
import '../../../ui-angular/src/ui/toast-outlet.component.spec';
import '../../../ui-angular/src/ui/toast.service.spec';
import '../../../ui-angular/src/ui/tree-picker/cms-tree-picker.component.spec';
import '../../../ui-angular/src/ui/user-avatar.component.spec';
import '../../../ui-angular/src/notification/centrifugo-client.resubscribe.spec';
import '../../../ui-angular/src/notification/session-ended-on-disconnect.spec';
import '../../../ui-angular/src/ui/wizard/cms-wizard.component.spec';
import '../../../ui-angular/src/util/date-time-format.day-label.spec';
import '../../../ui-angular/src/util/date-time-format.row.spec';
import '../../../ui-angular/src/util/user-calendar-preferences.service.spec';
import '../../../ui-angular/src/vfs/vfs-write-access.service.spec';
import '../../../ui-angular/src/datagrid/datagrid-boolean-flags.spec';
import '../../../ui-angular/src/datagrid/datagrid-row-menu.spec';
import '../../../ui-angular/src/datagrid/column-widths.spec';
import '../../../ui-angular/src/datagrid/datagrid-columns-share-width.spec';
import '../../../ui-angular/src/datagrid/datagrid-measured-frame-drawn.spec';
import '../../../ui-angular/src/datagrid/datagrid-page-rows-before-config.spec';
import '../../../ui-angular/src/ui/bulk-action.spec';
import '../../../ui-angular/src/ui/bulk-capabilities.spec';
import '../../../ui-angular/src/ui/cms-list-page.bulk.spec';
import '../../../ui-angular/src/ui/cms-list-page.elevation.spec';
import '../../../ui-angular/src/ui/row-menu-source.spec';
import '../../../ui-angular/src/ui/selection-cardinality.spec';
import '../../../ui-angular/src/ui/disabled-reason.directive.spec';
import '../../../ui-angular/src/ui/code-editor/code-editor.copy-name.spec';
import '../../../ui-angular/src/ui/explorer-accordion/space-title.spec';
import '../../../ui-angular/src/ui/split-button/cms-split-button.component.spec';
import '../../../ui-angular/src/dynamic-form/dynamic-form-menu-and-dual-listbox.spec';
import '../../../ui-angular/src/ui/editor-bar/cms-editor-bar.component.spec';
import '../../../ui-angular/src/ui/code-editor/code-editor.hosted.spec';
import '../../../ui-angular/src/ui/ordered-builder/ordered-builder.component.spec';
import '../../../ui-angular/src/ui/auto-grow/cms-auto-grow.directive.spec';
import '../../../ui-angular/src/ui/range-picker/datetime-range-picker.period.spec';
import '../../../ui-angular/src/ui/cms-detail-footer.split.spec';
import '../../../ui-angular/src/dynamic-form/dynamic-layout-tab-ends.spec';
import '../../../ui-angular/src/dynamic-record/dynamic-record-list-failure.spec';
import '../../../ui-angular/src/ui/range-picker/range-pickers-words.spec';
import '../../../ui-angular/src/ui/range-picker/datetime-range-picker.choose.spec';
import '../../../ui-angular/src/ui/dialog/confirm-question.spec';
import '../../../ui-angular/src/ui/state/elevation-cover.component.spec';
import '../../../ui-angular/src/ui/editor-host/editor-places.spec';
import '../../../ui-angular/src/ui/file-editor-registry.spec';
