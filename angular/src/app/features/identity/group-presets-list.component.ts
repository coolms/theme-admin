import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, ViewChild, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Dialog } from '@angular/cdk/dialog';
import { Store } from '@ngxs/store';
import { catchError, filter, forkJoin, of, switchMap } from 'rxjs';
import { AppConfigState, ErrorHandlerService, isElevationRefusal } from '@coolms/core-angular';
import {
    CmsListPageComponent,
    ConfirmDialogService,
    DataGridComponent,
    type DataGridData,
    ElevationRequiredComponent,
    PageTitleService,
    RELOAD_PAGE,
    ToastService,
} from '@coolms/ui-angular';
import { IdentityApiService } from './identity-api.service';
import { GroupPresetDialogComponent, type GroupPresetDialogData } from './group-preset-dialog.component';
import type { GroupPresetDto, InvitationSpaceDto } from './identity.types';

/** What the grid asks for: from the start or on, sorted and filtered as its header says. */
interface LoadEvent {
    readonly offset:        number;
    readonly sort:          string | null;
    readonly reset:         boolean;
    readonly columnFilters: readonly string[];
}

/**
 * Group presets: named starting points for an invitation (Identity -> Groups -> Presets). The grid and its columns come
 * from `identity:group_presets`, the bar and the row menu from `navi.toolbar.identity.group_presets` (create; edit and
 * delete for one selected preset, delete as danger). An invitation keeps the groups it was sent with, never the preset,
 * so deleting a preset changes no invitation. Writes are elevated acts the interceptor prompts for.
 */
@Component({
    selector: 'app-group-presets-list',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [CmsListPageComponent, DataGridComponent, ElevationRequiredComponent],
    template: `
        <cms-list-page #listPage
            title="Group presets"
            icon="collection"
            toolbarTreeSlug="navi.toolbar.identity.group_presets"
            [toolbarContext]="toolbarContext()"
            [footerCount]="footerLabel()"
            (actionClick)="onToolbarAction($event)">
            <!-- Presets are read in an elevated session only: refused for want of it, the Elevate state stands in place
                 of the list, and the page loads again after it. -->
            @if (elevationRequired()) {
                <cms-elevation-required data-test="group-presets-elevation-required" (elevated)="loadAgain()" />
            }
            <coolms-datagrid [rowMenu]="listPage"
                [hidden]="elevationRequired()"
                gridId="identity:group_presets"
                entityAlias="groupPreset"
                [configBaseUrl]="configBaseUrl()"
                [externalData]="gridData()"
                (rowActionTriggered)="onRowAction($event)"
                (rowSelected)="onRowSelected($event)"
                (loadMore)="onLoadMore($event)">
            </coolms-datagrid>
        </cms-list-page>
    `,
    styles: [':host { display: flex; flex-direction: column; flex: 1; min-height: 0; }'],
})
export class GroupPresetsListComponent implements OnInit {
    @ViewChild(DataGridComponent) private readonly grid?: DataGridComponent;
    private readonly identityApi = inject(IdentityApiService);
    private readonly store       = inject(Store);
    private readonly dialog      = inject(Dialog);
    private readonly confirmSvc  = inject(ConfirmDialogService);
    private readonly toast       = inject(ToastService);
    private readonly errors      = inject(ErrorHandlerService);
    private readonly titleSvc    = inject(PageTitleService);
    private readonly destroyRef  = inject(DestroyRef);
    private readonly reloadPage  = inject(RELOAD_PAGE, { optional: true });
    private lastLoad: LoadEvent | null = null;
    private loadEpoch = 0;

    readonly configBaseUrl = computed(() => this.store.selectSnapshot(AppConfigState.manifest)?.dataGrid?.configBase ?? '');

    readonly presets     = signal<GroupPresetDto[]>([]);
    /** Each offered group's label by id, for the groups column. */
    readonly labels      = signal<ReadonlyMap<string, string>>(new Map());
    readonly loaded      = signal(false);
    /** The list was refused for want of elevation: the Elevate state stands in place of it. */
    readonly elevationRequired = signal(false);
    readonly selectedRow = signal<Record<string, unknown> | null>(null);

    readonly footerLabel = computed(() => {
        if (!this.loaded()) return '';
        const n = this.presets().length;
        return `${n} preset${n === 1 ? '' : 's'}`;
    });

    readonly toolbarContext = computed((): Record<string, unknown> => ({ _selected: this.selectedRow() !== null }));

    readonly gridData = computed((): DataGridData => {
        const labels = this.labels();
        return {
            items: this.presets().map(p => ({
                ...p,
                // Groups as the invitation names them; one the invitation no longer offers keeps its id.
                groups: p.groupIds.map(id => labels.get(id) ?? id).join(', '),
            })),
            totalItems: this.presets().length,
            page:       1,
            limit:      this.presets().length,
            totalPages: 1,
            hasMore:    false,
        };
    });

    ngOnInit(): void {
        this.titleSvc.set('Group presets');
    }

    /** Presets are few: one read loads all that the header asks for, with the labels of the groups an invitation offers. */
    onLoadMore(event: LoadEvent): void {
        if (!event.reset && this.loaded()) return;
        this.lastLoad = event;
        const epoch = ++this.loadEpoch;
        forkJoin({
            presets: this.identityApi.getGroupPresets({ filters: event.columnFilters, sort: event.sort ?? undefined }),
            spaces:  this.identityApi.getInvitationSpaces().pipe(catchError(() => of([] as InvitationSpaceDto[]))),
        }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: ({ presets, spaces }) => {
                // An answer to an earlier question does not stand in for the last one.
                if (epoch !== this.loadEpoch) return;
                this.labels.set(new Map(spaces.flatMap(s => s.modules.map(m => [m.groupId, `${s.label}: ${m.label}`] as const))));
                this.presets.set(presets);
                this.loaded.set(true);
                this.elevationRequired.set(false);
            },
            error: err => {
                if (epoch !== this.loadEpoch) return;
                if (isElevationRefusal(err)) this.elevationRequired.set(true);
                else this.toast.error(this.errors.humanize(err));
            },
        });
    }

    /** After the session was elevated from the Elevate state: the page made anew, or else the list read again. */
    loadAgain(): void {
        if (this.reloadPage) {
            this.reloadPage();
        } else if (this.lastLoad) {
            this.elevationRequired.set(false);
            this.onLoadMore({ ...this.lastLoad, reset: true, offset: 0 });
        }
    }

    onRowSelected(row: Record<string, unknown> | null): void {
        this.selectedRow.set(row);
    }

    onRowAction(event: { action: string; row: Record<string, unknown> }): void {
        const p = this.presets().find(x => x.id === (event.row['id'] as string));
        if (p) this.act(event.action, p);
    }

    onToolbarAction(id: string): void {
        if (id === 'reload') { this.reload(); return; }
        if (id === 'create') { this.edit(null); return; }
        const p = this.selected();
        if (p) this.act(id, p);
    }

    private selected(): GroupPresetDto | null {
        const row = this.selectedRow();
        return row ? this.presets().find(x => x.id === (row['id'] as string)) ?? null : null;
    }

    private act(action: string, p: GroupPresetDto): void {
        if (action === 'edit')   this.edit(p);
        if (action === 'delete') this.remove(p);
    }

    private edit(preset: GroupPresetDto | null): void {
        const data: GroupPresetDialogData = { preset };
        this.dialog.open(GroupPresetDialogComponent, { data })
            .closed.pipe(filter(Boolean), takeUntilDestroyed(this.destroyRef))
            .subscribe(() => this.reload());
    }

    private remove(p: GroupPresetDto): void {
        this.confirmSvc.open({
            title:        `Delete the preset ${p.name}?`,
            message:      'Invitations already sent keep their groups; only this starting point goes.',
            confirmLabel: 'Delete',
            danger:       true,
        }).pipe(
            filter(Boolean),
            switchMap(() => this.identityApi.deleteGroupPreset(p.id)),
            takeUntilDestroyed(this.destroyRef),
        ).subscribe({
            next:  () => { this.toast.success(`Preset ${p.name} deleted`); this.reload(); },
            error: err => this.toast.error(this.errors.humanize(err)),
        });
    }

    private reload(): void {
        this.selectedRow.set(null);
        this.loaded.set(false);
        this.grid?.reload();
    }
}
