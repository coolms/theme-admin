import { Component, computed, inject, signal, OnInit, ChangeDetectionStrategy } from '@angular/core';

import { FormsModule } from '@angular/forms';
import { DialogRef } from '@angular/cdk/dialog';
import { StateComponent } from '@coolms/ui-angular';
import { FormService } from '../forms/form.service';
import type { FormDefinitionDto } from '../forms/form.types';

/**
 * CDK dialog that lists the available forms (`GET /forms`) and returns the
 * chosen form id to the caller (the OpenFormPickerHandler), which inserts a
 * `formWidget` node. Filterable by id; shows the storage-source badge so an
 * author can tell a shipped form from a DB/file override.
 */
@Component({
    selector: 'app-form-picker',
    standalone: true,
    imports: [FormsModule, StateComponent],
    template: `
        <div class="fp">
            <header class="fp__head">
                <h3>Insert form</h3>
                <button type="button" class="fp__x" (click)="cancel()" aria-label="Close">×</button>
            </header>

            <input class="fp__search" type="text" placeholder="Filter forms…"
                   [(ngModel)]="query" autocomplete="off" autofocus />

            @if (loading()) {
                <cms-state kind="loading" placement="page" title="Loading forms" />
            } @else if (error(); as message) {
                <cms-state kind="error" placement="page" [title]="message" />
            } @else if (filtered().length === 0) {
                <cms-state kind="empty" placement="page" title="No forms match." iconName="search" />
            } @else {
                <ul class="fp__list">
                    @for (f of filtered(); track f.id) {
                        <li>
                            <button type="button" class="fp__item" (click)="pick(f)">
                                <span class="fp__id">{{ f.id }}</span>
                                @if (f.source) { <span class="fp__src">{{ f.source }}</span> }
                            </button>
                        </li>
                    }
                </ul>
            }

            <footer class="fp__foot">
                <button type="button" class="cms-btn" (click)="cancel()">Cancel</button>
            </footer>
        </div>
    `,
    changeDetection: ChangeDetectionStrategy.Eager,
    styles: [`
        .fp { width: 460px; max-width: 92vw; background:var(--cms-surface); border-radius:var(--cms-radius-md, 8px);
              box-shadow: var(--cms-shadow-lg, 0 8px 24px rgba(0,0,0,.12)); overflow:hidden; display:flex; flex-direction:column; }
        .fp__head { display:flex; align-items:center; justify-content:space-between;
                    padding:12px 16px; border-bottom:1px solid var(--cms-border); }
        .fp__head h3 { margin:0; font-size:15px; color:var(--cms-text); }
        .fp__x { border:none; background:none; font-size:22px; line-height:1; cursor:pointer; color:var(--cms-text-secondary); }
        .fp__search { margin:12px 16px 6px; padding:7px 10px; border:1px solid var(--cms-border); border-radius:var(--cms-radius, 6px); font-size:13px; }
        .fp__list { list-style:none; margin:0; padding:4px 8px; max-height:46vh; overflow:auto; }
        .fp__item { display:flex; align-items:center; gap:10px; width:100%; text-align:left;
                    border:none; background:none; padding:8px 10px; border-radius:var(--cms-radius, 6px); cursor:pointer; font-size:13px; }
        .fp__item:hover { background:var(--cms-surface-hover); }
        .fp__id { color:var(--cms-text); font-weight:600; }
        .fp__src { font-size:10px; text-transform:uppercase; letter-spacing:.4px; color:var(--cms-text-secondary);
                   background:var(--cms-surface-muted); border-radius:20px; padding:2px 8px; }
        .fp__foot { padding:10px 16px; border-top:1px solid var(--cms-border); text-align:right; }
    `],
})
export class FormPickerComponent implements OnInit {
    private readonly forms = inject(FormService);
    private readonly ref   = inject<DialogRef<string | null>>(DialogRef);

    readonly loading = signal(true);
    readonly error   = signal<string | null>(null);
    readonly all     = signal<FormDefinitionDto[]>([]);
    // A signal, not a plain field: the computed below reads it, and a computed re-runs only when
    // a signal it read changes -- as a plain field it kept its first value (2026-09-28 sweep).
    readonly query = signal('');

    readonly filtered = computed(() => {
        const q = this.query().trim().toLowerCase();
        const list = [...this.all()].sort((a, b) => a.id.localeCompare(b.id));
        return q === '' ? list : list.filter(f => f.id.toLowerCase().includes(q));
    });

    ngOnInit(): void {
        this.forms.listForms().subscribe({
            next: list => { this.all.set(list); this.loading.set(false); },
            error: () => { this.error.set('Could not load forms.'); this.loading.set(false); },
        });
    }

    pick(f: FormDefinitionDto): void { this.ref.close(f.id); }
    cancel(): void { this.ref.close(null); }
}
