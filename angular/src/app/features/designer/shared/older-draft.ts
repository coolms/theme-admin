import { Dialog } from '@angular/cdk/dialog';
import { firstValueFrom } from 'rxjs';
import { ToastService } from '@coolms/ui-angular';
import { errorMessage } from './error-message';
import type { DefinitionCatalogDto } from '../../definitions/definitions.types';
import { DesignerService, type DraftKind } from '../designer.service';
import { OlderDraftDialogComponent, type OlderDraftChoice, type OlderDraftDialogData } from './older-draft-dialog.component';

/** What a refused deploy needs to settle an older draft: where it is, and how the editor reads its draft again. */
export interface OlderDraftContext {
    readonly dialog: Dialog;
    readonly designer: DesignerService;
    readonly toast: ToastService;
    readonly kind: DraftKind;
    readonly key: string;
    /** The definition's catalog row, for the versions the question names. */
    readonly row: DefinitionCatalogDto | null;
    /** Reads the draft again (after a discard it is the deployed body; after a deploy, the same). */
    readonly reload: () => Promise<void>;
    /** Takes in the version a deploy made. */
    readonly deployed: (version: number) => void;
}

/**
 * A deploy refused because the draft is older than the version deployed now: asks what to do, then discards the draft,
 * or keeps it on top of the deployed version and deploys it; Cancel leaves everything as it is.
 */
export async function settleOlderDraft(ctx: OlderDraftContext): Promise<OlderDraftChoice> {
    const data: OlderDraftDialogData = { baseVersion: ctx.row?.draftBaseVersion ?? null, deployedVersion: ctx.row?.latestVersion ?? null };
    const ref = ctx.dialog.open<OlderDraftChoice>(OlderDraftDialogComponent, { data, backdropClass: 'cdk-overlay-dark-backdrop' });
    const choice = (await firstValueFrom(ref.closed)) ?? 'cancel';
    try {
        if (choice === 'discard') {
            await firstValueFrom(ctx.designer.discardDraft(ctx.kind, ctx.key));
            await ctx.reload();
            ctx.toast.success('The draft was discarded. The deployed version is open.');
        } else if (choice === 'rebase') {
            await firstValueFrom(ctx.designer.rebaseDraft(ctx.kind, ctx.key));
            const version = ctx.kind === 'workflows'
                ? (await firstValueFrom(ctx.designer.deployWorkflow(ctx.key))).version
                : (await firstValueFrom(ctx.designer.deploy(ctx.key))).version;
            ctx.deployed(version);
            await ctx.reload();
            ctx.toast.success(`Deployed "${ctx.key}" v${version}.`);
        }
    } catch (err) {
        ctx.toast.error(choice === 'discard' ? `The draft was not discarded: ${errorMessage(err)}` : `Deploy failed: ${errorMessage(err)}`);
    }
    return choice;
}
