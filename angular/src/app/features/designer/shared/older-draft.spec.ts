import { HttpErrorResponse } from '@angular/common/http';
import { Dialog } from '@angular/cdk/dialog';
import { of, throwError } from 'rxjs';
import { ToastService } from '@coolms/ui-angular';
import { DesignerService, isOlderDraftRefusal } from '../designer.service';
import { settleOlderDraft, type OlderDraftContext } from './older-draft';
import type { OlderDraftChoice } from './older-draft-dialog.component';

/**
 * A deploy refused for an older draft asks, then discards the draft or keeps it on top of the deployed version and
 * deploys it; Cancel changes nothing (the product owner, 2026-12-01).
 */
describe('settleOlderDraft -- a deploy refused for an older draft', () => {
    let designer: { discardDraft: jasmine.Spy; rebaseDraft: jasmine.Spy; deploy: jasmine.Spy; deployWorkflow: jasmine.Spy };
    let toast: { success: jasmine.Spy; error: jasmine.Spy };
    let reload: jasmine.Spy;
    let deployed: jasmine.Spy;
    let asked: unknown;
    let sent: string[];

    function ctx(choice: OlderDraftChoice | undefined, kind: 'workflows' | 'decisions' = 'decisions'): OlderDraftContext {
        sent = [];
        const call = <T>(name: string, answer: T) => () => { sent.push(name); return of(answer); };
        designer = {
            discardDraft: jasmine.createSpy('discardDraft').and.callFake(call('discard', undefined)),
            rebaseDraft: jasmine.createSpy('rebaseDraft').and.callFake(call('rebase', undefined)),
            deploy: jasmine.createSpy('deploy').and.callFake(call('deploy', { version: 4 })),
            deployWorkflow: jasmine.createSpy('deployWorkflow').and.callFake(call('deployWorkflow', { version: 7 })),
        };
        toast = { success: jasmine.createSpy('success'), error: jasmine.createSpy('error') };
        reload = jasmine.createSpy('reload').and.resolveTo(undefined);
        deployed = jasmine.createSpy('deployed');
        const dialog = { open: (_c: unknown, config: { data: unknown }) => { asked = config.data; return { closed: of(choice) }; } };
        return {
            dialog: dialog as unknown as Dialog, designer: designer as unknown as DesignerService, toast: toast as unknown as ToastService,
            kind, key: 'demo.discount_tier', row: { draftState: 'older_draft', draftBaseVersion: 2, latestVersion: 3 }, reload, deployed,
        };
    }

    it('names the version the draft came from and the one deployed', async () => {
        await settleOlderDraft(ctx('cancel'));
        expect(asked).toEqual({ baseVersion: 2, deployedVersion: 3 });
    });

    it('Discard: drops the draft and reads it again (now the deployed body); nothing is deployed', async () => {
        await settleOlderDraft(ctx('discard'));
        expect(designer.discardDraft).toHaveBeenCalledWith('decisions', 'demo.discount_tier');
        expect(reload).toHaveBeenCalled();
        expect(designer.deploy).not.toHaveBeenCalled();
    });

    it('Keep my draft: bases it on the deployed version, then deploys it, and reads the draft again', async () => {
        await settleOlderDraft(ctx('rebase', 'workflows'));
        expect(designer.rebaseDraft).toHaveBeenCalledWith('workflows', 'demo.discount_tier');
        expect(designer.deployWorkflow).toHaveBeenCalledWith('demo.discount_tier');
        expect(deployed).toHaveBeenCalledWith(7);
        expect(reload).toHaveBeenCalled();
        expect(sent).withContext('based on the deployed version first, then deployed').toEqual(['rebase', 'deployWorkflow']);
    });

    it('Cancel, or the question dismissed: nothing is sent', async () => {
        for (const choice of ['cancel', undefined] as const) {
            await settleOlderDraft(ctx(choice));
            expect(designer.discardDraft).not.toHaveBeenCalled();
            expect(designer.rebaseDraft).not.toHaveBeenCalled();
            expect(designer.deploy).not.toHaveBeenCalled();
        }
    });

    it('a refused discard says so and reads nothing again', async () => {
        const c = ctx('discard');
        designer.discardDraft.and.returnValue(throwError(() => new HttpErrorResponse({ status: 403 })));
        await settleOlderDraft(c);
        expect(toast.error).toHaveBeenCalledWith(jasmine.stringContaining('The draft was not discarded'));
        expect(reload).not.toHaveBeenCalled();
    });

    it('tells the older-draft refusal from any other conflict', () => {
        expect(isOlderDraftRefusal(new HttpErrorResponse({ status: 409, error: { type: '/errors/definitions/older-draft' } }))).toBeTrue();
        expect(isOlderDraftRefusal(new HttpErrorResponse({ status: 409, error: { type: '/errors/definitions/draft-conflict' } }))).toBeFalse();
        expect(isOlderDraftRefusal(new HttpErrorResponse({ status: 422, error: { type: '/errors/definitions/older-draft' } }))).toBeFalse();
    });
});
