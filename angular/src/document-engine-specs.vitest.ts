/**
 * The specs that exercise `@coolms/document-engine` in the admin suite: the bridges of the kits whose sources import
 * it (editor-angular, sheet-editor-angular) and the admin's own spec that does (the profile page's paginated flow).
 *
 * The engine keeps its own tests in its repository. This file is what makes a change to the engine also run the
 * suite of the code that uses it: the commit and push gates run a package's specs through `src/<pkg>-specs.vitest.ts`
 * when it has one. A kit that starts importing the engine adds its bridge here.
 */
import './editor-angular-specs.vitest';
import './sheet-editor-angular-specs.vitest';
import './app/features/identity/profile-page.component.spec';
