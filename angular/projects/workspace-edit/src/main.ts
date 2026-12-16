import { bootstrapApplication } from '@angular/platform-browser';
import { AppComponent } from './app/app.component';
import { providePage } from './app/session/page-providers';
import { browserThemeEnvironment, followWorkspaceTheme } from './app/theme/theme-follower';

// Light or dark as Workspace is, before the first paint and from then on.
followWorkspaceTheme(browserThemeEnvironment());

bootstrapApplication(AppComponent, { providers: providePage(window.fetch.bind(window), location.origin) }).catch((err: unknown) => console.error(err));
