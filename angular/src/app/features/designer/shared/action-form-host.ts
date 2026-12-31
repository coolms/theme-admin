import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Dialog } from '@angular/cdk/dialog';
import { firstValueFrom } from 'rxjs';
import { CmsFilePickerDialogComponent, VfsTreeService, type FilePickerDialogData } from '@coolms/ui-angular';
import type { ActionHost, ActionSetting, ChosenValue, MapFields } from '@coolms/designer/bpmn-lite';
import { DesignerService } from '../designer.service';
import { errorMessage } from './error-message';
import { FolderDialogComponent, type FolderDialogData } from './folder-dialog.component';

/**
 * Answers what the form of a declared action asks: a file or a folder is chosen with the admin's own pickers, and the
 * fields of a map are read from the address the action names. A file is kept by its id, so it may be moved or renamed;
 * a folder by its path.
 */
@Injectable({ providedIn: 'root' })
export class ActionFormHost implements ActionHost {
    private readonly dialog = inject(Dialog);
    private readonly tree = inject(VfsTreeService);
    private readonly http = inject(HttpClient);
    private readonly designer = inject(DesignerService);

    async choose(setting: ActionSetting, current: string): Promise<ChosenValue | null> {
        return setting.kind === 'folder' ? this.chooseFolder(setting, current) : this.chooseFile(setting);
    }

    async describe(setting: ActionSetting, value: string): Promise<string | null> {
        if (setting.kind === 'folder') return value;
        try {
            const place = await firstValueFrom(this.designer.filePlace(value));
            return typeof place?.entry?.name === 'string' ? place.entry.name : null;
        } catch {
            return null;
        }
    }

    async fieldsAt(address: string): Promise<MapFields> {
        if (!isOwnApi(address)) return { fields: [], note: NOT_READ };
        try {
            const answer = await firstValueFrom(this.http.get<FieldGroups>(address));
            const fields = new Map<string, string>();
            for (const group of answer?.groups ?? []) {
                for (const { name, label } of group.fields ?? []) {
                    if (typeof name === 'string' && name !== '' && !fields.has(name)) fields.set(name, label || name);
                }
            }
            return fields.size === 0
                ? { fields: [], note: 'It has no fields to fill. A field can be added by its name.' }
                : { fields: [...fields].map(([name, label]) => ({ name, label })) };
        } catch (error) {
            return { fields: [], note: `${errorMessage(error)} ${BY_NAME}` };
        }
    }

    private async chooseFile(setting: ActionSetting): Promise<ChosenValue | null> {
        const endings = (setting.extensions ?? []).map((ending) => ending.toLowerCase());
        const picked = await firstValueFrom(this.dialog.open<string[] | undefined, FilePickerDialogData>(CmsFilePickerDialogComponent, {
            data: {
                title: `Choose: ${setting.label}`,
                ...(endings.length > 0
                    ? { selectableWhen: (node) => endings.some((ending) => node.name.toLowerCase().endsWith(`.${ending}`)) }
                    : {}),
            },
        }).closed);
        const path = picked?.[0];
        if (path === undefined) return null;
        const node = await firstValueFrom(this.tree.resolvePath(path));
        return node === null ? null : { value: node.id, label: node.name };
    }

    private async chooseFolder(setting: ActionSetting, current: string): Promise<ChosenValue | null> {
        const path = await firstValueFrom(this.dialog.open<string | undefined, FolderDialogData>(FolderDialogComponent, {
            data: { title: `Choose: ${setting.label}`, value: folderBeforeAValue(current) },
        }).closed);
        return path ? { value: path, label: path } : null;
    }
}

/** The part of a folder's path that can be opened: in `/offers/{var:customer}` what stands before the process value. */
function folderBeforeAValue(path: string): string {
    return path.replace(/\/?[^/{]*\{.*$/, '');
}

/**
 * The address comes with the action, so only this server's own API is asked: a path under `/api/` that means just what it
 * says, with nothing in it (`..`, a backslash, another host) that the browser would read as another address.
 */
function isOwnApi(address: string): boolean {
    if (!address.startsWith('/api/') || !URL.canParse(address, location.origin)) return false;
    const { origin, pathname, search } = new URL(address, location.origin);
    return origin === location.origin && pathname + search === address;
}

const BY_NAME = 'Fields can be added by name.';
const NOT_READ = `The fields could not be read. ${BY_NAME}`;

/** The answer of an address that lists fields: groups of them, each with the name the action knows it by. */
interface FieldGroups {
    readonly groups?: ReadonlyArray<{ readonly fields?: ReadonlyArray<{ readonly name?: unknown; readonly label?: string }> }>;
}
