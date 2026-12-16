/**
 * Pulls `@coolms/pdf-angular`'s specs into the admin suite.
 *
 * The test builder discovers specs under the PROJECT ROOT only, so these would leave
 * the run the moment the package moved -- silently, with the suite still
 * reporting SUCCESS. `npm run lint:specs` keeps this list honest.
 */
import '../../../pdf-angular/src/pdf-find-clear.spec';
import '../../../pdf-angular/src/pdf-focus.spec';
import '../../../pdf-angular/src/pdf-safety.spec';
import '../../../pdf-angular/src/pdf-failure.spec';
