/**
 * Pulls the editors page's specs (projects/workspace-edit) into the admin's test target, which reads specs from
 * src/ alone. One import per spec file; a new spec of the page is added here.
 */
import '../projects/workspace-edit/src/app/session/browser-session.spec';
import '../projects/workspace-edit/src/app/bar/frame-messages.spec';
import '../projects/workspace-edit/src/app/bar/editor-trail.spec';
import '../projects/workspace-edit/src/app/theme/theme-follower.spec';
import '../projects/workspace-edit/src/app/session/page-api.spec';
import '../projects/workspace-edit/src/app/session/page-http-backend.spec';
import '../projects/workspace-edit/src/app/session/editors-config.spec';
import '../projects/workspace-edit/src/app/session/page-providers.spec';
import '../projects/workspace-edit/src/app/editors/shell-host.spec';
import '../projects/workspace-edit/src/app/editors/page-kit-editors.spec';
import '../projects/workspace-edit/src/app/open/file-facts.spec';
import '../projects/workspace-edit/src/app/open/open-page.spec';
import '../projects/workspace-edit/src/app/editors/text-editor.component.spec';
import '../projects/workspace-edit/src/app/editors/text-io.spec';
import '../projects/workspace-edit/src/app/editors/page-editor-profiles.spec';
import '../projects/workspace-edit/src/app/editors/page-pictures.spec';
import '../projects/workspace-edit/src/app/app.component.spec';
