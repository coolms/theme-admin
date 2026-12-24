import { CdkConnectedOverlay, CdkOverlayOrigin, Overlay } from '@angular/cdk/overlay';
import {
    ChangeDetectionStrategy, Component, ElementRef, computed, effect, forwardRef, inject, input, model, output, signal,
    untracked, viewChild,
} from '@angular/core';
import { type ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { FloatingMenus } from '@coolms/core-angular';
import { FLOATING_BELOW_THEN_ABOVE } from '@coolms/ui-angular';
import { firstValueFrom } from 'rxjs';
import {
    type PickedRecipient, type ReadRecipients, type RecipientDto, type RecipientsAnswerDto, type RecipientsQuestion,
    recipientLabel,
} from './recipients';
import { refusalWords } from './server-words';

let fields = 0;

/**
 * The recipients of a message, as chips. The model holds each one as the server wrote it.
 *
 * The server alone reads what is typed or pasted: this field has no idea of its own what an address looks like. It asks
 * on Enter, a comma, a semicolon, a paste and on leaving the box. What was read becomes chips; what was not comes back
 * into the box, each piece with the server's sentence, and the others stay. A comma inside a name that is still being
 * typed is only a comma.
 *
 * `typed` is everything that is no chip yet, a question on its way included, so a host that puts the window away keeps it.
 * An answer to a question asked before the host changed the field is dropped: it belongs to another message.
 */
@Component({
    selector: 'app-recipient-field',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [CdkConnectedOverlay, CdkOverlayOrigin],
    providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => RecipientFieldComponent), multi: true }],
    template: `
        <div class="rcpt-box" cdkOverlayOrigin #anchor="cdkOverlayOrigin" (click)="focus()">
            @for (written of chips(); track written) {
                <span class="rcpt-chip" data-testid="recipient">
                    {{ labelOf(written) }}
                    <button type="button" class="rcpt-chip__remove" [attr.aria-label]="'Remove ' + labelOf(written)"
                            (click)="remove(written); $event.stopPropagation()">×</button>
                </span>
            }
            <input #box type="text" class="rcpt-input" inputmode="email" autocomplete="off" role="combobox"
                   aria-autocomplete="list" [attr.aria-expanded]="listed().length > 0" [attr.aria-controls]="id + '-list'"
                   [attr.aria-activedescendant]="marked() >= 0 ? id + '-' + marked() : null"
                   [attr.aria-invalid]="problems().length > 0 ? 'true' : null"
                   [attr.aria-describedby]="problems().length > 0 ? id + '-problems' : null"
                   [attr.aria-busy]="asking() > 0 ? 'true' : null"
                   [placeholder]="chips().length === 0 ? placeholder() : ''"
                   (input)="onInput()" (keydown)="onKeydown($event)" (paste)="onPaste($event)" (blur)="onBlur()" />
        </div>
        @if (problems().length > 0) {
            <ul class="rcpt-problems" role="alert" [id]="id + '-problems'" data-testid="recipient-problems">
                @for (problem of problems(); track $index) { <li>{{ problem }}</li> }
            </ul>
        }
        <ng-template cdkConnectedOverlay (detach)="open.set(false)"
                     [cdkConnectedOverlayOrigin]="anchor" [cdkConnectedOverlayOpen]="listed().length > 0"
                     [cdkConnectedOverlayPositions]="positions" [cdkConnectedOverlayScrollStrategy]="reposition"
                     [cdkConnectedOverlayPush]="true" [cdkConnectedOverlayWidth]="width()">
            <div class="rcpt-menu" role="listbox" aria-label="Suggestions" [id]="id + '-list'">
                @for (who of listed(); track who.address; let i = $index) {
                    <button type="button" class="rcpt-menu__item" role="option" tabindex="-1" [id]="id + '-' + i"
                            [class.is-marked]="i === marked()" [attr.aria-selected]="i === marked()"
                            (mousedown)="$event.preventDefault()" (click)="pick(who)">{{ label(who) }}</button>
                }
            </div>
        </ng-template>
    `,
    styles: [`
        :host { display: block; min-width: 0; }
        .rcpt-box { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; min-height: 38px; padding: 4px 0; cursor: text; }
        .rcpt-chip {
            display: inline-flex; align-items: center; gap: 4px; max-width: 100%; padding: 1px 6px; overflow-wrap: anywhere;
            border-radius: var(--cms-radius-sm); background: var(--cms-surface-muted); color: var(--cms-text); font-size: .8rem;
        }
        .rcpt-chip__remove {
            padding: 0; border: 0; background: none; color: var(--cms-text-secondary); font-size: .9rem; line-height: 1; cursor: pointer;
        }
        .rcpt-chip__remove:hover { color: var(--cms-danger); }
        .rcpt-input {
            flex: 1; min-width: 80px; border: 0; background: transparent; color: inherit; font-size: .875rem;
            /* ring: on the line the field stands in */ outline: none;
        }
        .rcpt-problems { margin: 0 0 6px; padding: 0; list-style: none; color: var(--cms-danger); font-size: .8rem; overflow-wrap: anywhere; }
        .rcpt-menu {
            box-sizing: border-box; flex: 1 1 auto; max-height: 200px; overflow-y: auto; padding: 2px;
            border: 1px solid var(--cms-border); border-radius: var(--cms-radius); background: var(--cms-surface); box-shadow: var(--cms-shadow-md);
        }
        .rcpt-menu__item {
            display: block; width: 100%; padding: 6px 10px; border: 0; border-radius: 3px; background: none; color: var(--cms-text);
            font-size: .8125rem; text-align: left; cursor: pointer;
        }
        .rcpt-menu__item:hover, .rcpt-menu__item.is-marked { background: var(--cms-border-light); }
    `],
})
export class RecipientFieldComponent implements ControlValueAccessor {
    /** Asks the server to read a text, or someone picked. */
    readonly read = input.required<ReadRecipients>();
    /** Every recipient the server has read so far, for what the chips say; what this field has read is added. */
    readonly known = model<readonly RecipientDto[]>([]);
    /** Who may be meant by what is typed; the host asks for them as `queryChange` says. */
    readonly suggestions = input<readonly PickedRecipient[]>([]);
    readonly placeholder = input('Add people');
    readonly typed = model('');
    readonly queryChange = output<string>();

    protected readonly id = `rcpt-${++fields}`;
    protected readonly label = recipientLabel;
    protected readonly positions = FLOATING_BELOW_THEN_ABOVE;
    protected readonly reposition = inject(Overlay).scrollStrategies.reposition();
    protected readonly chips = signal<readonly string[]>([]);
    protected readonly problems = signal<readonly string[]>([]);
    protected readonly asking = signal(0);
    protected readonly open = signal(false);
    /** Whom an arrow key moved to, by address: another list may come before Enter. Null until one did. */
    private readonly moved = signal<string | null>(null);
    /**
     * The suggestion Enter takes, shown marked. The first one for a part of a name; none once an "@" was typed, since
     * whoever writes an address means that address, and not a contact whose own address holds it. Someone an arrow key
     * moved to who is not in a newer list marks nobody in their place.
     */
    protected readonly marked = computed(() => {
        const moved = this.moved();
        if (moved !== null) {
            return this.listed().findIndex(who => who.address === moved);
        }

        return this.listed().length === 0 || this.query().includes('@') ? -1 : 0;
    });
    private readonly query = signal('');
    private readonly box = viewChild.required<ElementRef<HTMLInputElement>>('box');
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    protected readonly releaseFloating = inject(FloatingMenus).track(() => this.listed().length > 0, () => this.open.set(false));

    private readonly byWritten = computed(() => new Map(this.known().map(r => [r.written, r])));
    protected readonly listed = computed<readonly PickedRecipient[]>(() => {
        const q = this.query().trim().toLowerCase();
        if (!this.open() || q === '') {
            return [];
        }
        const taken = new Set(this.chips().map(w => this.addressOf(w)));

        return this.suggestions().filter(s => !taken.has(s.address.toLowerCase()) && recipientLabel(s).toLowerCase().includes(q));
    });

    private onChange: (value: string[]) => void = () => undefined;
    private onTouched: () => void = () => undefined;
    /** Questions are answered one after another, so chips stand in the order they were typed. */
    private queue: Promise<void> = Promise.resolve();
    /** The texts asked about and not answered yet, in order. */
    private onItsWay: string[] = [];
    /** Which message this field belongs to: raised whenever the host puts other recipients or another text in. */
    private turn = 0;
    /** Something in the box was asked about and never answered: it may be asked about again as it stands. */
    private unanswered = false;
    private said = '';

    constructor() {
        effect(() => {
            const typed = this.typed();
            untracked(() => {
                if (typed !== this.said) {
                    this.startAnew();
                    this.said = typed;
                    this.setBox(typed);
                }
            });
        });
    }

    writeValue(value: readonly string[] | null): void {
        this.startAnew();
        this.chips.set([...(value ?? [])]);
        // What was on its way is text again: the answer to it is dropped.
        this.said = this.typed();
        this.setBox(this.said);
    }
    registerOnChange(fn: (value: string[]) => void): void { this.onChange = fn; }
    registerOnTouched(fn: () => void): void { this.onTouched = fn; }

    focus(): void {
        this.box().nativeElement.focus();
    }

    /** Whether everything typed is a chip. */
    settled(): boolean {
        return this.onItsWay.length === 0 && this.boxText().trim() === '';
    }

    /** Has what is left in the box read, and waits for every answer: true when nothing is left that is no recipient. */
    async settle(): Promise<boolean> {
        this.askTyped();
        await this.queue;

        return this.settled();
    }

    protected labelOf(written: string): string {
        const who = this.byWritten().get(written);

        return who === undefined ? written : recipientLabel(who);
    }

    protected width(): number {
        return this.host.nativeElement.offsetWidth;
    }

    protected onInput(): void {
        this.problems.set([]);
        this.lookUp();
        this.say();
    }

    protected onKeydown(event: KeyboardEvent): void {
        if (event.isComposing) {
            return;
        }
        const shown = this.listed();
        if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && shown.length > 0) {
            event.preventDefault();
            const step = event.key === 'ArrowDown' ? 1 : -1;
            const from = this.marked() < 0 && step < 0 ? 0 : this.marked();
            this.moved.set(shown[(from + step + shown.length) % shown.length].address);
        } else if (event.key === 'Escape' && shown.length > 0) {
            // This Esc closes the suggestions and goes no further: the window around the field stays.
            event.preventDefault();
            this.open.set(false);
        } else if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
            event.preventDefault();
            const who = shown[this.marked()];
            if (who === undefined) {
                this.askTyped();
            } else {
                this.pick(who);
            }
        } else if (event.key === ',' || event.key === ';') {
            if (this.caretAtEnd() && this.boxText().trim() !== '') {
                event.preventDefault();
                this.ask({ text: this.boxText() }, { text: this.boxText(), separator: event.key });
            }
        } else if (event.key === 'Backspace' && this.boxText() === '' && this.chips().length > 0) {
            this.remove(this.chips()[this.chips().length - 1]);
        }
    }

    /** Read from the clipboard itself: a one-line box drops the line breaks of what is pasted into it. */
    protected onPaste(event: ClipboardEvent): void {
        const pasted = event.clipboardData?.getData('text/plain') ?? '';
        if (pasted === '') {
            return;
        }
        event.preventDefault();
        const box = this.box().nativeElement;
        const start = box.selectionStart ?? box.value.length;
        const text = box.value.slice(0, start) + pasted + box.value.slice(box.selectionEnd ?? start);
        this.ask({ text }, { text, pasted: true });
    }

    protected onBlur(): void {
        this.open.set(false);
        this.askTyped();
        this.onTouched();
    }

    protected pick(who: PickedRecipient): void {
        // Unanswered, the bare address stands in the box: a name with a comma in it would be read as two.
        this.ask({ picked: [{ name: who.name, address: who.address }] }, { text: who.address });
        this.focus();
    }

    protected remove(written: string): void {
        this.setChips(this.chips().filter(w => w !== written));
    }

    private askTyped(): void {
        const text = this.boxText();
        // A text just refused is not asked about again until it changes; one the server never answered is.
        if (text.trim() !== '' && (this.unanswered || this.problems().length === 0)) {
            this.ask({ text }, { text });
        }
    }

    private ask(question: RecipientsQuestion, asked: { text: string; separator?: string; pasted?: boolean }): void {
        const turn = this.turn;
        this.onItsWay.push(asked.text);
        this.setBox('');
        this.problems.set([]);
        this.unanswered = false;
        this.lookUp();
        this.say();
        this.asking.update(n => n + 1);
        this.queue = this.queue.then(async () => {
            let answer: RecipientsAnswerDto | null = null;
            let failure = '';
            try {
                // Asked by the host that drew the field: one put away meanwhile asks nothing.
                answer = turn === this.turn ? await firstValueFrom(this.read()(question)) : null;
            } catch (e: unknown) {
                failure = refusalWords(e);
            }
            this.asking.update(n => n - 1);
            if (turn !== this.turn) {
                return;
            }
            this.onItsWay.shift();
            if (answer === null) {
                this.putBack([asked.text], [failure]);
                this.unanswered = true;
            } else {
                this.take(answer, asked);
            }
            this.say();
        });
    }

    private take(answer: RecipientsAnswerDto, asked: { separator?: string; pasted?: boolean }): void {
        const have = new Set(this.chips().map(w => this.addressOf(w)));
        const fresh = answer.recipients.filter(r => {
            const address = r.address.toLowerCase();

            return !have.has(address) && have.add(address);
        });
        if (answer.recipients.length > 0) {
            this.known.update(all => [...all, ...answer.recipients]);
        }
        if (fresh.length > 0) {
            this.setChips([...this.chips(), ...fresh.map(r => r.written)]);
        }
        const refused = [...answer.refused];
        const last = refused[refused.length - 1];
        // The comma belongs to a name still being typed: it is typed, and nothing is wrong yet.
        const open = asked.separator !== undefined && last?.unfinished === true ? refused.pop() : undefined;
        // A single word pasted, a name to look for: as good as typed.
        const word = asked.pasted === true && answer.recipients.length === 0 && refused.length === 1;
        if (open !== undefined || refused.length > 0) {
            this.putBack(refused.map(r => r.text), word ? [] : refused.map(r => r.detail), open === undefined ? '' : open.text + asked.separator);
        }
    }

    /** Puts what is no recipient back into the box, before what was typed meanwhile. */
    private putBack(pieces: readonly string[], problems: readonly string[], open = ''): void {
        const since = this.boxText();
        const text = [...pieces, ...(open === '' ? [] : [open])].join(', ');
        this.setBox(open !== '' || since === '' ? text + since : `${text}, ${since}`);
        this.problems.set(problems);
        this.lookUp();
    }

    private startAnew(): void {
        this.turn++;
        this.onItsWay = [];
        this.unanswered = false;
        this.problems.set([]);
    }

    private setChips(chips: readonly string[]): void {
        this.chips.set(chips);
        this.onChange([...chips]);
    }

    /** Tells the host what is no chip yet. */
    private say(): void {
        this.said = [...this.onItsWay, this.boxText()].filter(t => t.trim() !== '').join(', ');
        this.typed.set(this.said);
    }

    private lookUp(): void {
        this.query.set(this.boxText());
        this.moved.set(null);
        this.open.set(document.activeElement === this.box().nativeElement);
        this.queryChange.emit(this.boxText());
    }

    private addressOf(written: string): string {
        return (this.byWritten().get(written)?.address ?? written).toLowerCase();
    }

    private caretAtEnd(): boolean {
        const box = this.box().nativeElement;

        return box.selectionStart === box.value.length;
    }

    private boxText(): string {
        return this.box().nativeElement.value;
    }

    private setBox(text: string): void {
        this.box().nativeElement.value = text;
    }
}
