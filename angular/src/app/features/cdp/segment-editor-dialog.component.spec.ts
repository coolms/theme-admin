import { vi } from 'vitest';
import type { Mock } from 'vitest';
import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ErrorHandlerService } from '@coolms/core-angular';
import { NEVER, of, Subject, throwError } from 'rxjs';
import { DefinitionsApiService } from '../definitions/definitions-api.service';
import { CdpService } from './cdp.service';
import { findingsOf, findingsOfRefusal, placeOf } from './rule-findings';
import { SegmentEditorDialogComponent } from './segment-editor-dialog.component';

const at = (rule: string, name: string, position: number | null): string | null => {
    const p = placeOf(rule, { name, position, message: 'm' });
    return p === null ? null : rule.slice(p.start, p.end);
};
const bytesBefore = (rule: string, part: string): number => new TextEncoder().encode(rule.slice(0, rule.indexOf(part))).length;

describe('placeOf -- a finding at its place in the rule', () => {
    it('marks a name, and a quoted value with its quotes', () => {
        const rule = "eventCuont('pagevew') > 1";
        expect(at(rule, 'eventCuont', 0)).toBe('eventCuont');
        expect(at(rule, 'pagevew', 11)).toBe("'pagevew'");
    });

    it('counts the server\'s bytes: letters outside ASCII and an emoji before the place do not move it', () => {
        for (const before of ['\u043c\u0456\u0441\u0442\u043e', 'caf\u00e9', '\u{1F600}']) {
            const rule = `attr('${before}') == 'x' and nope`;
            expect(at(rule, 'nope', bytesBefore(rule, 'nope')), before).toBe('nope');
        }
    });

    it('marks one whole character when there is no name, or the name is not there', () => {
        expect(at('a ) b', '', 2)).toBe(')');
        expect(at('a \u{1F600} b', 'zzz', 2)).toBe('\u{1F600}');
    });

    it('stands at the end for a place past it, and nowhere without a place', () => {
        expect(placeOf('abc', { name: '', position: 99, message: 'm' })).toEqual({ start: 3, end: 3 });
        expect(at('abc', 'abc', null)).toBeNull();
    });
});

describe('findingsOf -- an answer of any shape', () => {
    it('keeps what has a sentence, and a position only when it is one', () => {
        expect(findingsOf([{ name: 'x', position: 3, message: 'No x.' }, { name: 'y' }, null, { position: -1, message: 'Bad.' }]))
            .toEqual([{ name: 'x', position: 3, message: 'No x.' }, { name: '', position: null, message: 'Bad.' }]);
        expect(findingsOf(undefined)).toEqual([]);
    });

    it('reads a refused save by its declared type only', () => {
        const error = { type: '/errors/analytics/segment-rule-refused', findings: [{ name: 'x', position: 0, message: 'No x.' }] };
        expect(findingsOfRefusal(new HttpErrorResponse({ status: 422, error })).length).toBe(1);
        expect(findingsOfRefusal(new HttpErrorResponse({ status: 422, error: { ...error, type: '/errors/other' } }))).toEqual([]);
        expect(findingsOfRefusal(new HttpErrorResponse({ status: 0, error: null }))).toEqual([]);
        expect(findingsOfRefusal(new Error('x'))).toEqual([]);
    });
});

describe('SegmentEditorDialogComponent -- what is wrong in the rule, and where', () => {
    const RULE = "  eventCuont('a') > 1";
    const FOUND = [{ code: 'unknown-function', name: 'eventCuont', position: 2, message: 'There is no function "eventCuont".' }];
    let api: { validateRule: Mock; updateSegment: Mock };
    let closed: Mock;

    function opened() {
        api = { validateRule: vi.fn(), updateSegment: vi.fn() };
        closed = vi.fn();
        TestBed.configureTestingModule({
            imports: [SegmentEditorDialogComponent],
            providers: [
                { provide: CdpService, useValue: api },
                { provide: DefinitionsApiService, useValue: { listDefinitions: () => of({ items: [] }) } },
                { provide: ErrorHandlerService, useValue: { humanize: () => 'Refused.' } },
                { provide: DialogRef, useValue: { close: closed, backdropClick: NEVER, keydownEvents: NEVER } },
                { provide: DIALOG_DATA, useValue: { segment: { key: 'k', name: 'N', rule: RULE, enabled: true, description: null, activationWorkflow: null } } },
            ],
        });
        const f = TestBed.createComponent(SegmentEditorDialogComponent);
        document.body.appendChild(f.nativeElement);
        f.detectChanges();
        return f;
    }
    const list = (f: { nativeElement: HTMLElement }) => f.nativeElement.querySelector('[data-test=rule-findings]');

    it('checks the rule as it stands, spaces included, and shows each finding', () => {
        const f = opened();
        api.validateRule.mockReturnValue(of({ rule: RULE, valid: false, message: FOUND[0].message, findings: FOUND }));
        f.componentInstance.validate();
        f.detectChanges();
        expect(api.validateRule).toHaveBeenCalledExactlyOnceWith(RULE);
        expect(list(f)?.textContent).toContain(FOUND[0].message);
        expect((f.nativeElement as HTMLElement).textContent?.split(FOUND[0].message).length, 'said once').toBe(2);
    });

    it('selects the finding in the field, and an edit of the rule takes the findings away', async () => {
        const f = opened();
        await f.whenStable();
        api.validateRule.mockReturnValue(of({ rule: RULE, valid: false, message: 'm', findings: FOUND }));
        f.componentInstance.validate();
        f.detectChanges();
        list(f)?.querySelector('button')?.click();
        const field = (f.nativeElement as HTMLElement).querySelector<HTMLTextAreaElement>('[data-test=rule]')!;
        expect(field.value.slice(field.selectionStart, field.selectionEnd)).toBe('eventCuont');
        field.value = 'true';
        field.dispatchEvent(new Event('input'));
        f.detectChanges();
        expect(list(f)).toBeNull();
    });

    it('leaves out an answer about a rule edited meanwhile', () => {
        const f = opened();
        const answer = new Subject<unknown>();
        api.validateRule.mockReturnValue(answer);
        f.componentInstance.validate();
        f.componentInstance.rule = 'true';
        answer.next({ rule: RULE, valid: false, message: 'm', findings: FOUND });
        f.detectChanges();
        expect(list(f)).toBeNull();
        expect(f.componentInstance.validating()).toBe(false);
    });

    it('shows a refused save the same way and stays open; any other failure keeps its sentence', () => {
        const f = opened();
        api.updateSegment.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 422, error: { type: '/errors/analytics/segment-rule-refused', findings: FOUND } })));
        f.componentInstance.save();
        f.detectChanges();
        expect(list(f)?.textContent).toContain(FOUND[0].message);
        expect(f.componentInstance.error()).toBeNull();
        api.updateSegment.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
        f.componentInstance.save();
        f.detectChanges();
        expect(list(f)).toBeNull();
        expect(f.componentInstance.error()).toBe('Refused.');
        expect(closed).not.toHaveBeenCalled();
    });
});
