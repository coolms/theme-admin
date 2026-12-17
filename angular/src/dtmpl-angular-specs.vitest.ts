/**
 * Pulls `@coolms/dtmpl-angular`'s specs into the admin suite.
 *
 * The test builder discovers specs under the PROJECT ROOT only, so these would leave
 * the run the moment the package moved -- silently, with the suite still
 * reporting SUCCESS. `npm run lint:specs` keeps this list honest.
 */
import '../../../dtmpl-angular/src/ddoc-document.service.spec';
import '../../../dtmpl-angular/src/docx-in-place.spec';
import '../../../dtmpl-angular/src/docx-read-only.spec';
import '../../../dtmpl-angular/src/dtmpl-editor-dialog.component.spec';
import '../../../dtmpl-angular/src/dtmpl-editor-dialog.hosted.spec';
import '../../../dtmpl-angular/src/provide-dtmpl-editors.spec';
import '../../../dtmpl-angular/src/placed-things.spec';
