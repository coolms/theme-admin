import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { type DestroyRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ErrorHandlerService } from '@coolms/core-angular';
import { PageTitleService, ToastService } from '@coolms/ui-angular';
import { Store } from '@ngxs/store';
import { of } from 'rxjs';

import { BackupsListPageComponent } from './backups-list.page';
import { BackupService, lackingWords, type BackupBundleDto } from './backup.service';
import { RestorePreviewDialogComponent } from './restore-preview-dialog.component';

const bundle = (name: string, missing?: number): BackupBundleDto => ({
    name, createdAt: '2026-07-10T00:00:00+00:00', formatVersion: 1, tiers: ['content'], contributors: [], records: 3,
    sizeBytes: 10, missing,
});

/** A backup that does not hold everything is never shown as a complete one. */
describe('Backups: an incomplete one says so', () => {
    it('counts in words, and says nothing of a complete one or of a server that does not count', () => {
        expect(lackingWords(1)).toBe('it does not hold 1 content of files');
        expect(lackingWords(25)).toBe('it does not hold 25 contents of files');
        expect(lackingWords(0)).toBeNull();
        expect(lackingWords(undefined)).toBeNull();
    });

    it('a new one is a warning and no success', () => {
        const said: string[][] = [];
        const created = (missing?: number) => (Object.assign(
            Object.create(BackupsListPageComponent.prototype) as object,
            {
                destroyRef: { onDestroy: () => () => undefined, destroyed: false } as unknown as DestroyRef,
                dialog: { open: () => ({ closed: of({ name: 'b1', tiers: [], report: [{ records: 3 }], missing }) }) },
                toast: {
                    success: (message: string) => said.push(['success', message]),
                    warning: (message: string, title: string) => said.push(['warning', message, title]),
                },
                load: () => undefined,
            },
        ) as unknown as BackupsListPageComponent).openCreate();

        created(2);
        created(0);
        created();

        const done = ['success', 'Backup "b1" created: 3 records'];
        expect(said).toEqual([
            [
                'warning',
                '"b1": it does not hold 2 contents of files. Keep the last complete backup.',
                'The backup is incomplete',
            ],
            done,
            done,
        ]);
    });

    it('the list marks it by its name', () => {
        TestBed.configureTestingModule({
            providers: [
                { provide: BackupService, useValue: {} },
                { provide: Store, useValue: { selectSnapshot: () => null } },
                { provide: ToastService, useValue: {} },
                { provide: PageTitleService, useValue: { set: (): void => {} } },
                { provide: Dialog, useValue: {} },
            ],
        });
        const page = TestBed.runInInjectionContext(() => new BackupsListPageComponent());

        page.bundles.set([bundle('b1', 2), bundle('b2', 0), bundle('b3')]);

        expect(page.gridData().items.map(row => [row['id'], row['name']])).toEqual([
            ['b1', 'b1 (incomplete)'], ['b2', 'b2'], ['b3', 'b3'],
        ]);
    });

    it('the restore preview says it above the plan', () => {
        const shown = (missing?: number): string => {
            TestBed.resetTestingModule();
            TestBed.configureTestingModule({
                imports: [RestorePreviewDialogComponent],
                providers: [
                    { provide: DIALOG_DATA, useValue: { name: 'b1' } },
                    { provide: DialogRef, useValue: { close: () => undefined } },
                    { provide: ErrorHandlerService, useValue: { humanize: () => '' } },
                    {
                        provide: BackupService,
                        useValue: {
                            restorePreview: () => of({
                                name: 'b1', formatVersion: 1, createdAt: '', tiers: ['content'], plan: [], missing,
                            }),
                        },
                    },
                ],
            });
            const dialog = TestBed.createComponent(RestorePreviewDialogComponent);
            dialog.detectChanges();

            return (dialog.nativeElement as HTMLElement).querySelector('[role=alert]')?.textContent ?? '';
        };

        expect(shown(2)).toContain('This backup is incomplete: it does not hold 2 contents of files.');
        expect(shown(0)).toBe('');
        expect(shown()).toBe('');
    });
});
