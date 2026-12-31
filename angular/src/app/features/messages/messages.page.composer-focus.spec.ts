import { vi } from 'vitest';
import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { Store } from '@ngxs/store';
import { NEVER, of } from 'rxjs';
import { AppConfigState, AuthState, NaviGraphService, type NaviGraphNode } from '@coolms/core-angular';
import { EDITOR_MANIFEST_PROVIDER, provideCoolmsEditor } from '@coolms/editor-angular';
import { ContextMenuService, DateTimeFormatService, ToastService } from '@coolms/ui-angular';

import { RtcCallService } from '../rtc/rtc-call.service';
import { MessagesLiveEventsService } from './messages-live-events.service';
import { ChatAddressFake } from './chat-address.fake';
import { MessagesPageComponent } from './messages.page';
import { MessagesQuickPanelComponent } from './messages-quick-panel.component';
import { MessagesService } from './messages.service';
import { ChatFormatBar } from './chat-format-bar.service';
import type { ChatConversationDto, ChatMessageDto } from './messages.types';

const person = (userId: string, displayName: string) => ({ participantId: 'p-' + userId, userId, displayName, kind: 'human', role: 'member' });
const conversation = (id: string, kind: string, title: string | null, updatedAt: string, viewerUnread = 0): ChatConversationDto => ({
    id, kind, title, status: 'open', lastSeq: 3, updatedAt, lastMessageAt: null, lastMessagePreview: null, viewerUnread,
    participants: [{ ...person('u1', 'Me'), presenceStatus: 'online' }, person('u-' + id, 'Person ' + id)],
}) as unknown as ChatConversationDto;
/** A direct conversation whose other person's account was deleted, as the server declares it. */
const gone = {
    ...conversation('x1', 'direct', null, '2026-11-20T06:00:00+00:00'),
    viewerParticipantId: 'p-u1',
    participants: [{ ...person('u1', 'Me'), inUse: true, accountState: 'active' },
        { participantId: 'p-gone', userId: null, displayName: null, kind: 'human', role: 'member', inUse: false, accountState: 'deleted' }],
} as unknown as ChatConversationDto;
const ROWS: ChatConversationDto[] = [
    conversation('d1', 'direct', null, '2026-11-20T10:00:00+00:00', 2),
    conversation('g1', 'group', 'Design team', '2026-11-20T09:00:00+00:00'),
    conversation('d2', 'direct', null, '2026-11-20T08:00:00+00:00'),
    conversation('n1', 'self_notes', null, '2026-11-20T07:00:00+00:00'),
    gone,
];

const node = (path: string, sortOrder: number, meta: Record<string, unknown>): NaviGraphNode => ({
    id: 'n' + path, path, title: String(meta['label'] ?? ''), parentId: null, sortOrder, isActive: true, isVisible: true, children: [], meta,
}) as unknown as NaviGraphNode;
/** What the page posted, as postMessage's arguments. */
const posted: unknown[][] = [];

/** navi.toolbar.chat.list as the server serves it. */
const TREE: NaviGraphNode[] = [
    node('/title', 10, { label: 'Chat', action: 'title' }),
    node('/new-conversation', 20, { icon: 'pencil-square', label: 'New chat', action: 'new-conversation', position: 'header', primary: true }),
    node('/filter-all', 30, { label: 'All', action: 'filter', value: 'all', default: true }),
    node('/filter-direct', 40, { label: 'Direct', action: 'filter', value: 'direct' }),
    node('/filter-groups', 50, { label: 'Groups', action: 'filter', value: 'group' }),
    node('/filter-unread', 60, { label: 'Unread', action: 'filter', value: 'unread', showWhen: { field: '_anyUnread', op: 'eq', value: true } }),
];

/** The `eq` conditions the tree uses, as the graph service reads them. */
const holds = (when: unknown, ctx: Record<string, unknown>): boolean => {
    if (when === undefined || when === null) return true;
    const w = when as { field: string; value: unknown };
    return ctx[w.field] === w.value;
};

/**
 * The composer is the bottom part of the conversation, its one line above it the input's edge: stronger while its text
 * has the focus, and no ring; the search field beside it draws the ring. A conversation that can be read and not
 * continued shows a line in its place, and no call.
 */
describe('MessagesPageComponent -- the composer\'s focus', () => {
    let fixture: ComponentFixture<MessagesPageComponent>;
    const el = (): HTMLElement => fixture.nativeElement as HTMLElement;

    beforeEach(() => {
        TestBed.configureTestingModule({
            imports: [MessagesPageComponent],
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                {
                    provide: MessagesService,
                    useValue: new Proxy({
                        listConversations: () => of(ROWS),
                        listChannels: () => of([]),
                        fetchOnline: () => of({}),
                        postMessage: (...args: unknown[]) => { posted.push(args); return NEVER; },
                    } as Record<string, unknown>, { get: (known, name) => known[String(name)] ?? (() => NEVER) }),
                },
                { provide: MessagesLiveEventsService, useValue: { watchRoom: () => NEVER, watchUser: () => NEVER, isConnected: signal(false) } },
                {
                    provide: Store,
                    useValue: {
                        selectSnapshot: (sel: unknown) => (sel === AuthState.currentUser ? { id: 'u1' }
                            : sel === AppConfigState.manifest ? { navi: { graphBySlug: '/api/v1/navi/trees/{slug}/graph' } } : null),
                    },
                },
                {
                    provide: NaviGraphService,
                    useValue: {
                        loadTree: () => of(TREE),
                        isVisible: (n: NaviGraphNode, ctx: Record<string, unknown>) => holds(n.meta['showWhen'], ctx),
                        matchesShowWhen: (when: unknown, ctx: Record<string, unknown>) => holds(when, ctx),
                    },
                },
                { provide: ContextMenuService, useValue: { openFrom: vi.fn(), menu: () => null, close: (): void => {} } },
                { provide: ToastService, useValue: { error: (): void => {} } },
                ...new ChatAddressFake().providers,
                { provide: DateTimeFormatService, useValue: new Proxy({}, { get: () => () => '' }) },
                provideCoolmsEditor(),
                { provide: EDITOR_MANIFEST_PROVIDER, useValue: { getProfile: () => ({ contributors: [], allowedWidgets: [] }) } },
                { provide: RtcCallService, useValue: { activeCall: signal(null), place: (): void => {}, downloadRecording: (): void => {} } },
            ],
        });
    });
    afterEach(() => {
        (fixture?.nativeElement as HTMLElement | undefined)?.remove();
        fixture?.destroy();
    });

    const outline = (e: Element): string => getComputedStyle(e).outlineStyle;
    const edge = (e: Element): string => getComputedStyle(e).borderTopColor;

    /** What a token resolves to here. */
    function resolved(token: string): string {
        const probe = document.createElement('span');
        probe.style.color = `var(${token})`;
        document.body.appendChild(probe);
        const colour = getComputedStyle(probe).color;
        probe.remove();
        return colour;
    }
    const settled = (): Promise<void> => new Promise<void>(resolve => setTimeout(resolve, 250));

    /** The field: no ring, its own edge at rest and the stronger one with the focus, at one width and size. */
    async function plainField(field: HTMLTextAreaElement): Promise<void> {
        expect(edge(field), 'at rest').toBe(resolved('--cms-border-input'));
        const size = [field.offsetWidth, field.offsetHeight];
        field.focus();
        expect(document.activeElement).toBe(field);
        await settled();
        expect(edge(field)).toBe(resolved('--cms-border-input-focus'));
        expect(outline(field)).toBe('none');
        expect(getComputedStyle(field).boxShadow).toBe('none');
        expect([field.offsetWidth, field.offsetHeight]).toEqual(size);
    }

    async function show(id = 'd1'): Promise<void> {
        fixture = TestBed.createComponent(MessagesPageComponent);
        document.body.appendChild(el());
        fixture.detectChanges();
        fixture.componentInstance.selectedId.set(id);
        if (id !== 'd1') {
            fixture.detectChanges();
            return;
        }
        fixture.detectChanges();
        for (let i = 0; i < 60 && !el().querySelector('.msg__composer-shell [contenteditable="true"]'); i++) {
            await new Promise<void>(resolve => setTimeout(resolve, 25));
            fixture.detectChanges();
        }
    }

    it('with the bar closed, Enter sends what is written in a conversation opened after the page was drawn; Shift+Enter does not', async () => {
        posted.length = 0;
        await show();
        const text = el().querySelector<HTMLElement>('.msg__composer-shell [contenteditable="true"]')!;
        text.focus();
        const press = (held: KeyboardEventInit): void => {
            fixture.componentInstance.composerHtml.set('<p>Hello</p>');
            text.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ...held, bubbles: true, cancelable: true }));
        };
        press({ shiftKey: true });
        expect(posted.length, 'Shift+Enter').toBe(0);
        press({ isComposing: true });
        expect(posted.length, 'an input method composing').toBe(0);
        press({});
        expect(posted.length, 'Enter').toBe(1);
        expect(posted[0].slice(0, 2)).toEqual(['d1', '<p>Hello</p>']);
        expect(el().querySelector('.msg__send')?.getAttribute('title')).toBe('Send (Enter)');
    });

    it('Shift+Enter is one new line in the text, and twice an empty one between', async () => {
        await show();
        const text = el().querySelector<HTMLElement>('.msg__composer-shell [contenteditable="true"]')!;
        const enter = (): boolean => text.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', shiftKey: true, bubbles: true, cancelable: true }));
        text.focus();
        document.execCommand('insertText', false, 'one');
        await settled();
        enter();
        document.execCommand('insertText', false, 'two');
        await settled();
        enter();
        enter();
        document.execCommand('insertText', false, 'three');
        await settled();
        expect(fixture.componentInstance.composerHtml()).toBe('<p>one<br>two<br><br>three</p>');
    });

    describe.each([['open', true], ['closed', false]] as const)('Enter by where the cursor stands, with the bar %s', (_bar, open) => {
        const list = (name: string): object => ({
            id: `block:${name}`, group: 'block', priority: 1, icon: 'bi bi-list', label: name, actionType: 'tiptap.toggleNode',
            actionParams: { name }, extensions: [name, 'listItem'], stateKeys: [name],
        });
        const code = { ...list('codeBlock'), extensions: ['codeBlock'] };
        let text: HTMLElement;

        beforeEach(async () => {
            posted.length = 0;
            TestBed.overrideProvider(EDITOR_MANIFEST_PROVIDER, { useValue: {
                getProfile: () => ({ contributors: [list('bulletList'), list('orderedList'), code], allowedWidgets: [] }),
            } });
            await show();
            TestBed.inject(ChatFormatBar).open.set(open);
            fixture.detectChanges();
            text = el().querySelector<HTMLElement>('.msg__composer-shell [contenteditable="true"]')!;
            text.focus();
        });
        // One sign at a time: the editor reads what was typed after each, as it does from a keyboard.
        const type = async (words: string): Promise<void> => {
            for (const sign of words) {
                document.execCommand('insertText', false, sign);
                await new Promise(resolve => setTimeout(resolve));
            }
            await settled();
        };
        const enter = async (held: KeyboardEventInit = {}): Promise<void> => {
            text.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', ...held, bubbles: true, cancelable: true }));
            await settled();
        };
        const written = (): string => fixture.componentInstance.composerHtml();

        it('sends outside a list, and Send says so', async () => {
            await type('Hello');
            await enter();
            expect(posted.map(one => one.slice(0, 2))).toEqual([['d1', '<p>Hello</p>']]);
            expect(el().querySelector('.msg__send')?.getAttribute('title')).toBe('Send (Enter)');
        });

        it.each([['- ', 'ul'], ['1. ', 'ol']])('a line that begins with "%s" is a list; Enter begins its next item, and at an empty one ends it', async (signs, tag) => {
            await type(`${signs}one`);
            await enter();
            await type('two');
            const bare = (): string => written().replace(/<(ul|ol)[^>]*>/g, '<$1>');
            expect(bare()).toBe(`<${tag}><li><p>one</p></li><li><p>two</p></li></${tag}>`);
            await enter();
            await enter();
            expect(bare()).toBe(`<${tag}><li><p>one</p></li><li><p>two</p></li></${tag}><p></p>`);
            expect(posted.length, 'nothing was sent').toBe(0);
            await enter();
            expect(posted.length, 'out of the list Enter sends again').toBe(1);
        });

        // No message holds a block of code today; the rule stands for the day the field offers one.
        it('begins a new line in a block of code, and Ctrl+Enter sends from one', async () => {
            await type('``` one');
            await enter();
            await type('two');
            expect(text.querySelector('pre code')?.textContent).toBe('one\ntwo');
            expect(posted.length, 'nothing was sent').toBe(0);
            await enter({ ctrlKey: true });
            expect(posted.length).toBe(1);
        });

        it('Shift+Enter breaks the line, in an item too, and Ctrl+Enter sends from one', async () => {
            await type('- one');
            await enter({ shiftKey: true });
            await type('more');
            expect(written()).toMatch(/^<ul[^>]*><li><p>one<br>more<\/p><\/li><\/ul>$/);
            expect(posted.length).toBe(0);
            await enter({ ctrlKey: true });
            expect(posted.length).toBe(1);
        });

        it('Cmd+Enter sends', async () => {
            await type('Hello');
            await enter({ metaKey: true });
            expect(posted.length).toBe(1);
        });
    });

    it('Aa shows the editor\'s toolbar and hides it again, and keeps the choice in the person\'s settings', async () => {
        await show();
        const http = TestBed.inject(HttpTestingController);
        const toolbar = (): HTMLElement => el().querySelector<HTMLElement>('.msg__composer .cms-editor__toolbar')!;
        const aa = el().querySelector<HTMLButtonElement>('[data-test=chat-format-bar]')!;
        expect(getComputedStyle(toolbar()).display, 'closed at first').toBe('none');
        expect(aa.getAttribute('aria-pressed')).toBe('false');

        for (const read of http.match(r => r.method === 'GET' && r.url === '/api/v1/auth/me/settings/chat')) read.flush({});
        await new Promise(resolve => setTimeout(resolve));

        aa.click();
        fixture.detectChanges();
        expect(getComputedStyle(toolbar()).display, 'open').not.toBe('none');
        expect(aa.getAttribute('aria-pressed')).toBe('true');
        await new Promise(resolve => setTimeout(resolve));
        const saved = http.expectOne(r => r.method === 'PATCH' && r.url === '/api/v1/auth/me/settings/chat');
        expect(saved.request.body).toEqual({ formatBar: true });
        saved.flush({});

        aa.click();
        fixture.detectChanges();
        expect(getComputedStyle(toolbar()).display, 'closed again').toBe('none');
        await new Promise(resolve => setTimeout(resolve));
        expect(http.expectOne(r => r.method === 'PATCH').request.body).toEqual({ formatBar: false });
    });

    it('Send is an arrow inside the field, at its end, pressable only with something written', async () => {
        await show();
        const field = el().querySelector<HTMLElement>('.msg__field')!;
        const send = field.querySelector<HTMLButtonElement>('.msg__send')!;
        expect(send, 'inside the field').not.toBeNull();
        expect(send.textContent?.trim(), 'an arrow, no word').toBe('');
        expect(send.getAttribute('aria-label')).toBe('Send');
        expect(send.disabled, 'nothing written').toBe(true);
        fixture.componentInstance.composerHtml.set('<p>Hello</p>');
        fixture.detectChanges();
        expect(send.disabled, 'something written').toBe(false);
        const box = field.getBoundingClientRect();
        const arrow = send.getBoundingClientRect();
        expect(arrow.right <= box.right && arrow.bottom <= box.bottom && arrow.left > box.left + box.width / 2, 'at the field\'s end').toBe(true);
    });

    it('the Settings action opens the chat\'s own settings', async () => {
        await show();
        const to = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        fixture.componentInstance.onHeaderAction('settings');
        expect(to).toHaveBeenCalledExactlyOnceWith(['/chat', 'settings']);
    });

    it('typing in the composer draws its line above stronger and no ring; a button in it, and the search field, draw theirs', async () => {
        await show();
        const composer = el().querySelector<HTMLElement>('.msg__composer')!;
        const shell = composer.querySelector<HTMLElement>('.msg__composer-shell')!;
        const text = shell.querySelector<HTMLElement>('[contenteditable="true"]')!;
        const atRest = edge(composer);
        expect(atRest, 'the line above it, at rest').toBe(resolved('--cms-border'));

        text.focus();
        expect(shell.contains(document.activeElement), 'the text has the focus').toBe(true);
        for (let e: HTMLElement | null = text; e !== null && composer.contains(e); e = e.parentElement) {
            expect(outline(e), e.className).toBe('none');
        }
        expect(getComputedStyle(composer).boxShadow).toBe('none');
        const width = getComputedStyle(composer).borderTopWidth;
        await settled();
        expect(edge(composer), 'the stronger line').toBe(resolved('--cms-border-input-focus'));
        expect(edge(composer)).not.toBe(atRest);
        expect(width).toBe('1px');

        const button = shell.querySelector<HTMLButtonElement>('.msg__tool')!;
        button.focus();
        expect(document.activeElement).toBe(button);
        await settled();
        expect(edge(composer), 'a button\'s focus leaves the line at rest').toBe(atRest);

        const box = el().querySelector<HTMLElement>('.msg__search')!;
        box.querySelector('input')!.focus();
        expect(box.contains(document.activeElement)).toBe(true);
        expect(outline(box), 'the search field').toBe('solid');
    });

    it('the composer is the bottom of the conversation: no frame or padding around it, one line above, Send in the accent', async () => {
        await show();
        const composer = el().querySelector<HTMLElement>('.msg__composer')!;
        const shell = composer.querySelector<HTMLElement>('.msg__composer-shell')!;
        const panel = composer.parentElement!;
        const box = getComputedStyle(shell);
        expect([box.borderTopWidth, box.borderLeftWidth, box.borderBottomWidth, box.borderRadius], 'no frame').toEqual(['0px', '0px', '0px', '0px']);
        const around = getComputedStyle(composer);
        expect([around.paddingTop, around.paddingLeft, around.paddingRight, around.paddingBottom], 'no padding around it').toEqual(['0px', '0px', '0px', '0px']);
        expect([around.borderTopWidth, around.borderLeftWidth, around.borderBottomWidth], 'one line above it').toEqual(['1px', '0px', '0px']);
        expect(composer.getBoundingClientRect().width, 'the conversation\'s full width').toBe(panel.getBoundingClientRect().width);
        fixture.componentInstance.composerHtml.set('<p>Hello</p>');
        fixture.detectChanges();
        const send = el().querySelector<HTMLButtonElement>('.msg__send')!;
        expect(send.disabled).toBe(false);
        const probe = document.createElement('span');
        probe.style.backgroundColor = 'var(--cms-accent)';
        document.body.appendChild(probe);
        const accent = getComputedStyle(probe).backgroundColor;
        probe.remove();
        expect(getComputedStyle(send).backgroundColor, 'Send in the accent').toBe(accent);
    });

    it('a conversation with a deleted person: the declared line in place of the input, and no call', async () => {
        await show('x1');
        expect(el().querySelector('[data-test="chat-closed"]')?.textContent?.trim())
            .toBe("This person's account no longer exists. The conversation can be read, not continued.");
        expect(el().querySelector('.msg__composer'), 'no input').toBeNull();
        expect(el().querySelector('[data-test="chat-call-audio"]'), 'no audio call').toBeNull();
        expect(el().querySelector('[data-test="chat-call-video"]'), 'no video call').toBeNull();

        fixture.componentInstance.selectedId.set('d1');
        fixture.detectChanges();
        expect(el().querySelector('[data-test="chat-closed"]'), 'a conversation that goes on').toBeNull();
        expect(el().querySelector('[data-test="chat-call-audio"]'), 'its call').not.toBeNull();
    });

    it('a thread\'s reply: the same', async () => {
        await show();
        fixture.componentInstance.openThreadRoot.set({
            id: 'm1', conversationId: 'd1', seq: 1, type: 'text', body: 'Hello', bodyFormat: 'plain', senderParticipantId: 'p-u-d1',
            clientId: null, createdAt: '2026-11-20T10:00:00+00:00',
        } as unknown as ChatMessageDto);
        fixture.detectChanges();
        await plainField(el().querySelector<HTMLTextAreaElement>('.msg__tp-input')!);
    });

    it('the quick panel\'s field: the same', async () => {
        const panel = TestBed.createComponent(MessagesQuickPanelComponent);
        document.body.appendChild(panel.nativeElement as HTMLElement);
        panel.detectChanges();
        panel.componentInstance.openId.set('d1');
        panel.detectChanges();
        await plainField((panel.nativeElement as HTMLElement).querySelector<HTMLTextAreaElement>('.mqp__input')!);
        (panel.nativeElement as HTMLElement).remove();
        panel.destroy();
    });
});
