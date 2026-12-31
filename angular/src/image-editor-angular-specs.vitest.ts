/**
 * Pulls `@coolms/image-editor-angular`'s specs into the admin suite.
 *
 * The test builder discovers specs under the PROJECT ROOT only, so these would leave
 * the run the moment the package moved -- silently, with the suite still
 * reporting SUCCESS. `npm run lint:specs` keeps this list honest.
 */
import '../../../image-editor-angular/src/components/coolms-image-editor.keyboard.spec';
import '../../../image-editor-angular/src/components/coolms-image-editor.shortcuts.spec';
import '../../../image-editor-angular/src/components/properties-panel/properties-panel.component.spec';
import '../../../image-editor-angular/src/components/editor-tabs/editor-tabs.component.spec';
import '../../../image-editor-angular/src/core/tools.spec';
import '../../../image-editor-angular/src/services/image-editor-http.service.spec';
import '../../../image-editor-angular/src/engine/fabric-engine.dimensions.spec';
import '../../../image-editor-angular/src/host/coolms-image-editor-host.one-read.spec';
import '../../../image-editor-angular/src/engine/fabric-engine.exif.spec';
import '../../../image-editor-angular/src/host/coolms-image-editor-host.save-formats.spec';
import '../../../image-editor-angular/src/host/coolms-image-editor-host.moved-notice.spec';
import '../../../image-editor-angular/src/components/side-panel/side-panel.component.spec';
import '../../../image-editor-angular/src/tools/filter/filter-selected-layer.spec';
import '../../../image-editor-angular/src/host/coolms-image-editor-host.split-save.spec';
import '../../../image-editor-angular/src/host/coolms-image-editor-host.hosted.spec';
