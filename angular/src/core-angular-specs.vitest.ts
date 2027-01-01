/**
 * Pulls @coolms/core-angular's specs into the admin suite, run by Vitest (the `test-vitest` target).
 *
 * The test builder discovers spec files under the PROJECT ROOT only, and
 * its `include` option will not climb above it -- so when core moved to
 * packages/core-angular its 3 specs left the run SILENTLY, taking the
 * suite from 656 to 623 while still reporting SUCCESS. Importing them from
 * a file that IS under the root registers their `describe` blocks the
 * moment the bundle is evaluated.
 *
 * Delete this once the package builds and tests itself (ng-packagr + its own
 * devDependencies). Until then, this file is what keeps them honest -- if you
 * add a spec to the package, add it here.
 */
import '../../../core-angular/src/auth/elevated-windows.spec';
import '../../../core-angular/src/interceptors/section.interceptor.spec';
import '../../../core-angular/src/loader/cms-loader.component.spec';
import '../../../core-angular/src/editor-bars/cms-toolbar-row.component.spec';
import '../../../core-angular/src/editor-bars/cms-side-panel.component.spec';
import '../../../core-angular/src/editor-bars/cms-editor-statusbar.component.spec';
import '../../../core-angular/src/auth/auth-refresh.coordinator.spec';
import '../../../core-angular/src/auth/auth.interceptor.spec';
import '../../../core-angular/src/auth/elevation-refusal.spec';
import '../../../core-angular/src/auth/elevation.interceptor.spec';
import '../../../core-angular/src/auth/elevation.service.spec';
import '../../../core-angular/src/errors/error-handler.service.spec';
import '../../../core-angular/src/errors/problem-words.spec';
import '../../../core-angular/src/services/user-preferences.service.spec';
import '../../../core-angular/src/contracts/console/console-v1.spec';
import '../../../core-angular/src/contracts/console/console-module-installed.spec';
import '../../../core-angular/src/navi-graph/conditions.contract.spec';
import '../../../core-angular/src/navi-graph/navi-graph.service.spec';
import '../../../core-angular/src/navi-graph/conditions.contract.spec';
import '../../../core-angular/src/theme/theme.service.spec';
import '../../../core-angular/src/auth/auth.guard.spec';
import '../../../core-angular/src/auth/return-after-sign-in.spec';
import '../../../core-angular/src/bootstrap/console-access.service.spec';
import '../../../core-angular/src/auth/login/login.component.spec';
import '../../../core-angular/src/api/realtime-token.client.spec';
import '../../../core-angular/src/api/identity-api.client.spec';
import '../../../core-angular/src/api/identity-api.client.settings.spec';
import '../../../core-angular/src/auth/audience-refusal.spec';
import '../../../core-angular/src/auth/password-change.spec';
import '../../../core-angular/src/context-menu/context-menu.component.spec';
import '../../../core-angular/src/context-menu/context-menu.service.spec';
import '../../../core-angular/src/esc-coordinator/esc-coordinator.service.spec';
import '../../../core-angular/src/keyboard-scope/keyboard-scope.service.spec';
import '../../../core-angular/src/availability/capability-state.spec';
import '../../../core-angular/src/availability/selection-cardinality.spec';
