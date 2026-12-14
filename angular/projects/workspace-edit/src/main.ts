import { bootstrapApplication } from '@angular/platform-browser';
import { provideHttpClient } from '@angular/common/http';
import { AppComponent } from './app/app.component';
import { browserThemeEnvironment, followWorkspaceTheme } from './app/theme/theme-follower';

// Light or dark as Workspace is, before the first paint and from then on.
followWorkspaceTheme(browserThemeEnvironment());

bootstrapApplication(AppComponent, { providers: [provideHttpClient()] }).catch((err: unknown) => console.error(err));
