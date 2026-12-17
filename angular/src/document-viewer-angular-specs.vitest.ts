/**
 * Pulls `@coolms/document-viewer-angular`'s specs into the admin suite.
 *
 * The test builder discovers specs under the PROJECT ROOT only, so these would leave
 * the run the moment the package moved -- silently, with the suite still
 * reporting SUCCESS. `npm run lint:specs` keeps this list honest.
 */
import '../../../document-viewer-angular/src/download-refusal.spec';
import '../../../document-viewer-angular/src/file-download.service.spec';
import '../../../document-viewer-angular/src/host-download.spec';
import '../../../document-viewer-angular/src/media-player.component.spec';
import '../../../document-viewer-angular/src/zoom-pan.directive.spec';
import '../../../document-viewer-angular/src/docx-viewer.ground.spec';
