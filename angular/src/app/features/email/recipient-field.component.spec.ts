import { HttpErrorResponse } from '@angular/common/http';
import { Component, signal, viewChild } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { Subject } from 'rxjs';
import { RecipientFieldComponent } from './recipient-field.component';
import { type PickedRecipient, type RecipientDto, type RecipientsAnswerDto, type RecipientsQuestion } from './recipients';

@Component({
    standalone: true,
    imports: [FormsModule, RecipientFieldComponent],
    template: `<app-recipient-field [(ngModel)]="to" [(typed)]="typed" [(known)]="known" [read]="read" [suggestions]="people()" />`,
})
class HostComponent {
    to: string[] = [];
    readonly typed = signal('');
    readonly known = signal<readonly RecipientDto[]>([]);
    readonly people = signal<readonly PickedRecipient[]>([]);
    readonly field = viewChild.required(RecipientFieldComponent);
    readonly asked: RecipientsQuestion[] = [];
    readonly answers: Subject<RecipientsAnswerDto>[] = [];
    readonly read = (question: RecipientsQuestion): Subject<RecipientsAnswerDto> => {
        this.asked.push(question);
        const answer = new Subject<RecipientsAnswerDto>();
        this.answers.push(answer);

        return answer;
    };
}

const ann: RecipientDto = { name: null, address: 'ann@example.test', written: 'ann@example.test' };
const lin: RecipientDto = { name: 'Lin Park', address: 'lin@example.test', written: 'Lin Park <lin@example.test>' };
const doe: RecipientDto = { name: 'Doe, John', address: 'doe@example.test', written: '"Doe, John" <doe@example.test>' };
const all = (...recipients: RecipientDto[]): RecipientsAnswerDto => ({ recipients, refused: [] });
const no = (text: string, unfinished = false): RecipientsAnswerDto['refused'][number] => ({ text, detail: `Not read: ${text}`, unfinished });

/**
 * The recipient field to Dmitry's word: a bare address, a name with an address, several at once, also pasted, all read
 * by the server alone; each one read is a chip with its name and a Remove button; a wrong piece is named alone and the
 * others stay. And Enter never takes a contact in place of an address that was typed.
 */
describe('RecipientFieldComponent', () => {
    let fixture: ComponentFixture<HostComponent>;
    let host: HostComponent;

    beforeEach(async () => {
        fixture = TestBed.createComponent(HostComponent);
        host = fixture.componentInstance;
        document.body.appendChild(fixture.nativeElement as HTMLElement);
        await settle();
        box().focus();
    });
    afterEach(() => (fixture.nativeElement as HTMLElement).remove());

    const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
    const box = (): HTMLInputElement => el().querySelector<HTMLInputElement>('input')!;
    const chips = (): string[] => [...el().querySelectorAll('[data-testid="recipient"]')]
        .map(c => (c.textContent ?? '').replace('×', '').trim());
    const problems = (): string[] => [...el().querySelectorAll('[data-testid="recipient-problems"] li')].map(p => p.textContent!.trim());
    const options = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.rcpt-menu [role="option"]')];

    async function settle(): Promise<void> {
        for (let i = 0; i < 3; i++) {
            fixture.detectChanges();
            await new Promise(resolve => setTimeout(resolve, 0));
        }
        fixture.detectChanges();
    }
    async function type(text: string): Promise<void> {
        box().value = text;
        box().dispatchEvent(new Event('input'));
        await settle();
    }
    async function key(name: string): Promise<KeyboardEvent> {
        const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
        box().dispatchEvent(event);
        await settle();

        return event;
    }
    async function paste(text: string): Promise<void> {
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', text);
        box().dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
        await settle();
    }
    async function answer(what: RecipientsAnswerDto, which = host.answers.length - 1): Promise<void> {
        host.answers[which].next(what);
        host.answers[which].complete();
        await settle();
    }

    it('asks the server for what was typed, and shows who it is; the host holds it as the server wrote it', async () => {
        await type('Lin Park <lin@example.test>');
        await key('Enter');
        expect(host.asked).toEqual([{ text: 'Lin Park <lin@example.test>' }]);
        expect(chips(), 'nothing before the answer').toEqual([]);

        await answer(all(lin));
        expect(chips()).toEqual(['Lin Park <lin@example.test>']);
        expect(box().value).toBe('');
        expect(host.to).toEqual(['Lin Park <lin@example.test>']);
        expect(host.typed()).toBe('');
    });

    it('sends a paste to the server whole, line breaks included, and takes all of it in its order', async () => {
        const text = 'ann@example.test\nLin Park <lin@example.test>;\r\n"Doe, John" <doe@example.test>';
        await paste(text);
        expect(host.asked).toEqual([{ text }]);

        await answer(all(ann, lin, doe));
        expect(chips()).toEqual(['ann@example.test', 'Lin Park <lin@example.test>', 'Doe, John <doe@example.test>']);
        expect(host.to, 'the comma of the name is kept').toEqual([ann.written, lin.written, '"Doe, John" <doe@example.test>']);
    });

    it('names only the piece that is wrong and keeps the others', async () => {
        await paste('ann@example.test, lin at example, "Doe, John" <doe@example.test>');
        await answer({ recipients: [ann, doe], refused: [no('lin at example')] });
        expect(chips()).toEqual(['ann@example.test', 'Doe, John <doe@example.test>']);
        expect(problems()).toEqual(['Not read: lin at example']);
        expect(box().value, 'to be corrected').toBe('lin at example');
        expect(box().getAttribute('aria-invalid')).toBe('true');

        await type('lin@example.test');
        expect(problems(), 'gone with the next letter').toEqual([]);
    });

    it('types the comma of a name that is still being written, and says nothing', async () => {
        await type('"Doe');
        expect((await key(',')).defaultPrevented).toBe(true);
        await type(' John" <doe@example.test>');
        await answer({ recipients: [], refused: [no('"Doe', true)] });
        expect(box().value).toBe('"Doe, John" <doe@example.test>');
        expect(problems()).toEqual([]);

        await key('Enter');
        expect(host.asked[1]).toEqual({ text: '"Doe, John" <doe@example.test>' });
    });

    it('takes a comma and a semicolon as the end of a recipient', async () => {
        for (const [end, who] of [[',', ann], [';', lin]] as const) {
            await type(who.written);
            await key(end);
            await answer(all(who));
        }
        expect(chips()).toEqual(['ann@example.test', 'Lin Park <lin@example.test>']);
        expect(box().value).toBe('');
    });

    it('Enter on a typed address means that address, also with a contact whose address holds it', async () => {
        host.people.set([{ name: 'Joann', address: 'joann@example.test' }]);
        for (const typed of ['ann@exa', 'ann@example.test']) {
            await type(typed);
            expect(options().map(o => o.getAttribute('aria-selected')), typed).toEqual(['false']);
        }
        await key('Enter');
        expect(host.asked).toEqual([{ text: 'ann@example.test' }]);
    });

    it('Enter on a part of a name takes the marked contact, and an arrow key goes into the list in every case', async () => {
        host.people.set([{ name: 'Ann Lee', address: 'lee@example.test' }, { name: 'Joann', address: 'joann@example.test' }]);
        await type('ann');
        expect(options().map(o => o.getAttribute('aria-selected'))).toEqual(['true', 'false']);
        await key('Enter');
        expect(host.asked).toEqual([{ picked: [{ name: 'Ann Lee', address: 'lee@example.test' }] }]);
        await answer(all({ name: 'Ann Lee', address: 'lee@example.test', written: 'Ann Lee <lee@example.test>' }));

        await type('ann@example.test');
        await key('ArrowDown');
        await key('Enter');
        expect(host.asked[1]).toEqual({ picked: [{ name: 'Joann', address: 'joann@example.test' }] });
    });

    it('whom an arrow key moved to stays marked in a newer list, and nobody else in their place', async () => {
        const [bo, ann1, ann2] = ['bo', 'one', 'two'].map(n => ({ name: `Ann ${n}`, address: `${n}@example.test` }));
        host.people.set([ann1, ann2]);
        await type('ann');
        await key('ArrowDown');
        host.people.set([bo, ann1, ann2]);
        await settle();
        expect(options().map(o => o.getAttribute('aria-selected'))).toEqual(['false', 'false', 'true']);

        host.people.set([bo, ann1]);
        await settle();
        expect(options().map(o => o.getAttribute('aria-selected'))).toEqual(['false', 'false']);
        await key('Enter');
        expect(host.asked, 'what is typed, not another person').toEqual([{ text: 'ann' }]);
    });

    it('a contact picked with the mouse is asked for by name and address', async () => {
        host.people.set([{ name: 'Doe, John', address: 'doe@example.test' }]);
        await type('doe');
        options()[0].click();
        await settle();
        expect(host.asked).toEqual([{ picked: [{ name: 'Doe, John', address: 'doe@example.test' }] }]);
        await answer(all(doe));
        expect(chips()).toEqual(['Doe, John <doe@example.test>']);
    });

    it('settle has what is left read, waits for the answers, and says whether anything is no recipient', async () => {
        await type('ann@example.test');
        expect(host.field().settled()).toBe(false);
        let read: boolean | null = null;
        void host.field().settle().then(value => (read = value));
        await settle();
        expect(read, 'not before the answer').toBeNull();
        await answer(all(ann));
        expect(read).toBe(true);

        await type('ann at example');
        void host.field().settle().then(value => (read = value));
        await settle();
        await answer({ recipients: [], refused: [no('ann at example')] });
        expect(read).toBe(false);
        expect(host.typed()).toBe('ann at example');
    });

    it('an answer never reaches another message: the text on its way is given back to the host', async () => {
        await type('ann@example.test');
        await key('Enter');
        expect(host.typed(), 'kept by the host while it is asked about').toBe('ann@example.test');

        host.to = [lin.written];
        host.typed.set('');
        await settle();
        await answer(all(ann));
        expect(host.to).toEqual([lin.written]);
        expect(chips()).toEqual([lin.written]);
        expect(box().value).toBe('');

        host.to = [];
        host.typed.set('ann@example.test');
        await settle();
        expect(box().value, 'back in its own message').toBe('ann@example.test');
    });

    it('what could not be asked stands in the box again and says so', async () => {
        await type('ann@example.test');
        await key('Enter');
        host.answers[0].error(new HttpErrorResponse({ status: 0 }));
        await settle();
        expect(box().value).toBe('ann@example.test');
        expect(problems().length).toBe(1);
        expect(problems()[0]).not.toBe('');

        // As it stands, without a letter changed: Enter asks again, and so does whoever waits for the field.
        await key('Enter');
        expect(host.asked.length, 'Enter asks again').toBe(2);
        host.answers[1].error(new HttpErrorResponse({ status: 500 }));
        await settle();
        let read: boolean | null = null;
        void host.field().settle().then(value => (read = value));
        await settle();
        expect(host.asked.length, 'Send and Close ask again').toBe(3);
        await answer(all(ann));
        expect(read).toBe(true);
        expect(chips()).toEqual(['ann@example.test']);
    });

    it('what the server refused is not asked about again until it changes', async () => {
        await type('ann at example');
        await key('Enter');
        await answer({ recipients: [], refused: [no('ann at example')] });
        await key('Enter');
        expect(host.asked.length).toBe(1);
        expect(problems()).toEqual(['Not read: ann at example']);

        await type('ann@example.test');
        await key('Enter');
        expect(host.asked.length).toBe(2);
    });

    it('a contact whose question is not answered stands in the box as an address, never as a name cut at its comma', async () => {
        host.people.set([{ name: 'Doe, John', address: 'doe@example.test' }]);
        await type('doe');
        options()[0].click();
        await settle();
        expect(host.typed(), 'what a window put away meanwhile keeps').toBe('doe@example.test');
        host.answers[0].error(new HttpErrorResponse({ status: 0 }));
        await settle();
        expect(box().value).toBe('doe@example.test');
    });

    it('an address that comes twice in one answer is one chip', async () => {
        await paste('Lin Park <lin@example.test>, LIN@example.test, ann@example.test, ann@example.test');
        await answer(all(lin, { name: null, address: 'LIN@example.test', written: 'LIN@example.test' }, ann, ann));
        expect(chips()).toEqual(['Lin Park <lin@example.test>', 'ann@example.test']);
        expect(host.to).toEqual([lin.written, ann.written]);
    });

    it('the same address is one chip, and Remove takes it out by its name', async () => {
        await type('lin@example.test');
        await key('Enter');
        await answer(all(lin));
        await type('LIN@example.test');
        await key('Enter');
        await answer(all({ name: null, address: 'LIN@example.test', written: 'LIN@example.test' }));
        expect(chips()).toEqual(['Lin Park <lin@example.test>']);

        const remove = el().querySelector<HTMLButtonElement>('[data-testid="recipient"] button')!;
        expect(remove.getAttribute('aria-label')).toBe('Remove Lin Park <lin@example.test>');
        remove.click();
        await settle();
        expect(host.to).toEqual([]);
    });

    it('a part of a name pasted is looked for, not refused', async () => {
        await paste('Lin');
        await answer({ recipients: [], refused: [no('Lin')] });
        expect(box().value).toBe('Lin');
        expect(problems()).toEqual([]);
    });
});
