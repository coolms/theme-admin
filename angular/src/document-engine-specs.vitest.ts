/**
 * The specs that exercise `@coolms/document-engine` in the admin suite: the bridges of the kits whose sources import
 * it (editor-angular, sheet-editor-angular) and the admin's own spec that does (the profile page's paginated flow).
 *
 * The engine keeps its own tests in its repository. This file is what makes a change to the engine also run the
 * suite of the code that uses it: the commit and push gates run the Vitest target for a package that has a
 * `src/<pkg>-specs.vitest.ts`. It is compiled (tsconfig.vitest.json) but left out of the target's default include,
 * which already runs these specs through their own bridges; run it alone with
 * `npm run test:vitest -- --include src/document-engine-specs.vitest.ts`. A kit that starts importing the engine adds
 * its bridge here.
 */
import './editor-angular-specs.vitest';
import './sheet-editor-angular-specs.vitest';
import './app/features/identity/profile-page.component.spec';
