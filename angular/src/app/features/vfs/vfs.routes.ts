import { type Routes } from '@angular/router';
import { VfsManagerComponent } from './vfs-manager.component';
import { ComponentRegistry } from '@coolms/core-angular';
import { openFileRoute } from '../edit/open-file.route';
import { FILES_PATH } from './files-address';
ComponentRegistry.register('vfs-manager', VfsManagerComponent);

/** File System and every folder in it are one route, so the page stays drawn while the folder changes. */
export const VFS_ROUTES: Routes = [
    openFileRoute(FILES_PATH),
    { matcher: segments => ({ consumed: segments }), component: VfsManagerComponent },
];
