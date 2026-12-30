import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    OnInit,
    ViewChild,
    computed,
    inject,
    linkedSignal,
    signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { EMPTY, distinctUntilChanged, filter, fromEvent, map, switchMap } from 'rxjs';

import {
    CmsPageHeaderComponent,
    ConfirmDialogService,
    DateTimeFormatService,
    DayGroup,
    groupByDay,
    PageTitleService,
    PageToolbarComponent,
    ToastService,
    ToolbarAction,
    UserAvatarComponent,
} from '@coolms/ui-angular';
import { avatarUserFor, ChatAvatarUser } from '../messages/chat-avatar.util';
import { ErrorHandlerService } from '@coolms/core-angular';

import { afterOpening, lastActivityOf, type QueueTab } from './agent-queue.util';
import { ConversationStateComponent } from './conversation-state.component';
import { stateOf } from './conversation-state';
import { DynamicChatLiveEventsService } from './dynamic-chat-live-events.service';
import { DynamicChatService } from './dynamic-chat.service';
import { AgentConversationDto, ChatAttachmentDto, ChatMessageDto, QueueAgentDto, RoomNudge } from './dynamic-chat.types';
import { EndedConversations } from './ended-conversations';
import { ReplyDrafts } from './reply-drafts';
import { VisitorQueueService } from './visitor-queue.service';
import { personLabel } from '../identity/person-label';
import { SEND_TITLE, sendsMessage } from '../messages/composer-send';
import { eventLine } from '../messages/event-line.util';
import { callIcon, type CallNotice, callNoticeOf, callWentWrong, callWords } from '../messages/call-notice.util';

/**
 * DynamicChat agent inbox (`/admin/dynamic-chat`, -- closes the
 * two-way DynamicChat loop in the UI.
 *
 * **Two-pane layout** under a `cms-page-header`: the left pane is the
 * visitor queue (every active DynamicChat conversation), the right pane is the
 * selected conversation's thread + a composer.
 *
 * **Flow.** Selecting a conversation JOINs it (`POST .../join` -> the agent
 * becomes a participant + we learn our `agentParticipantId`), then reads the
 * history via the generic Chat cursor read, then subscribes to
 * `chat.room.{id}` for push. Each realtime nudge (body-less) triggers a
 * cursor pull of messages after the local high-water seq. Replies POST to
 * `/chat/messages` and append on the response (idempotent via `clientId`).
 *
 * **Realtime model.** The OPEN thread is live via Centrifugo; the QUEUE is the
 * shared list of {@link VisitorQueueService} (+ a manual Refresh). Realtime is
 * best-effort: every read path also works via poll/cursor, so a dropped socket
 * degrades silently.
 *
 * **Ended conversations** leave the queue and stand under Closed. Opening one
 * there reads it and takes nothing; when its visitor writes again it is back in
 * the queue, and the operator is offered to take it up. One that another
 * operator ends while it is open here stays on the screen, with what was typed.
 *
 * **A narrow page** shows one pane at a time: the list, or the open conversation
 * with the way back to it.
 *
 * **XSS.** Message bodies render through Angular interpolation (`{{ }}`),
 * which HTML-escapes -- never `[innerHTML]`. `white-space: pre-wrap` keeps
 * the visitor's line breaks without allowing markup.
 */
@Component({
    selector: 'coolms-admin-dynamic-chat',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [CmsPageHeaderComponent, ConversationStateComponent, PageToolbarComponent, UserAvatarComponent],
    providers: [EndedConversations],
    template: `
        <div class="lc-page">
            <cms-page-header
                title="Visitor Chat"
                icon="chat-left-dots"
                [subtitle]="subtitle()"
                [actions]="headerActions()"
                (actionClick)="onHeaderAction($event)">
            </cms-page-header>

            <!-- Declares nothing itself: the tree says which buttons exist, what
                 they are called and who may see them, and this emits them up to
                 the header. The bar renders nothing, every node being
                 position:header. -->
            <app-page-toolbar
                [treeSlug]="toolbarTree"
                (headerActionsChanged)="headerActions.set($event)"
                (actionClick)="onHeaderAction($event)" />

            <div class="lc-body" [class.lc-body--reading]="selectedConversation() !== null">
                <!-- - Queue pane - -->
                <aside class="lc-queue">
                    <!-- Queue tabs: triage by claim state. New customers land
                         in Unassigned; a manager opens one to CLAIM it (-> Mine); All
                         is the full active set. Counts let a manager see load at a glance. -->
                    <div class="lc-tabs" role="tablist">
                        <button type="button" class="lc-tab" role="tab"
                                [class.lc-tab--active]="tab() === 'unassigned'"
                                [attr.aria-selected]="tab() === 'unassigned'"
                                (click)="tab.set('unassigned')">
                            Unassigned
                            @if (unassignedCount() > 0) { <span class="lc-tab__count">{{ unassignedCount() }}</span> }
                        </button>
                        <button type="button" class="lc-tab" role="tab"
                                [class.lc-tab--active]="tab() === 'mine'"
                                [attr.aria-selected]="tab() === 'mine'"
                                (click)="tab.set('mine')">
                            Mine
                            @if (mineCount() > 0) { <span class="lc-tab__count">{{ mineCount() }}</span> }
                        </button>
                        <button type="button" class="lc-tab" role="tab"
                                [class.lc-tab--active]="tab() === 'all'"
                                [attr.aria-selected]="tab() === 'all'"
                                (click)="tab.set('all')">
                            All
                            @if (conversations().length > 0) { <span class="lc-tab__count">{{ conversations().length }}</span> }
                        </button>
                        <button type="button" class="lc-tab" role="tab"
                                [class.lc-tab--active]="tab() === 'closed'"
                                [attr.aria-selected]="tab() === 'closed'"
                                (click)="showEnded()">
                            Closed
                        </button>
                    </div>

                    <div class="lc-queue-list">
                        @if (loadingList()) {
                            <div class="lc-empty lc-empty--sm">Loading…</div>
                        } @else if (filteredConversations().length === 0) {
                            <div class="lc-empty lc-empty--sm">
                                <i class="bi bi-inbox"></i>
                                <span>{{ emptyQueueLabel() }}</span>
                            </div>
                        } @else {
                            @for (conv of filteredConversations(); track conv.id) {
                                <button
                                    type="button"
                                    class="lc-queue-item"
                                    [attr.data-conversation]="conv.id"
                                    [class.lc-queue-item--active]="conv.id === selectedId()"
                                    (click)="select(conv)">
                                    <div class="lc-queue-item__row">
                                        @if (conv.unread && !isEnded(conv)) {
                                            <span class="lc-unread" role="img" aria-label="Unread" title="You have not read the last message"></span>
                                        }
                                        <span class="lc-queue-item__title">{{ conv.title || 'Visitor' }}</span>
                                        <span class="lc-queue-item__time" [title]="fullTime(lastActivity(conv))">{{ formatTime(lastActivity(conv)) }}</span>
                                    </div>
                                    <div class="lc-queue-item__row lc-queue-item__row--meta">
                                        <app-conversation-state [conversation]="conv" />
                                        @if (conv.contextType === 'lead') {
                                            <span class="lc-chip" title="Linked to a captured lead">
                                                <i class="bi bi-person-lines-fill"></i> Lead
                                            </span>
                                        }
                                        @if (conv.agents?.length) {
                                            <span class="lc-agents" [title]="agentsTitle(conv)">
                                                @for (a of displayedAgents(conv); track a.userId) {
                                                    <app-user-avatar size="sm" [user]="avatarFor(a)" [status]="a.presenceStatus ?? null" />
                                                }
                                                @if (extraAgentCount(conv); as extra) {
                                                    <span class="lc-agents__more">+{{ extra }}</span>
                                                }
                                            </span>
                                        }
                                    </div>
                                </button>
                            }
                            @if (tab() === 'closed' && ended.more()) {
                                <button type="button" class="cms-btn cms-btn-ghost cms-btn-sm lc-more" (click)="ended.next()">Show more</button>
                            }
                        }
                    </div>
                </aside>

                <!-- - Thread pane - -->
                <section class="lc-thread-pane">
                    @if (selectedConversation(); as conv) {
                        <header class="lc-thread-head">
                            <button type="button" class="lc-back cms-btn cms-btn-ghost" data-test="back-to-list"
                                    aria-label="Conversations" title="Conversations" (click)="back(conv.id)">
                                <i class="bi bi-chevron-left" aria-hidden="true"></i>
                            </button>
                            <div class="lc-thread-head__main">
                                <span class="lc-thread-head__title">{{ conv.title || 'Visitor' }}</span>
                                <app-conversation-state [conversation]="conv" />
                            </div>
                            <div class="lc-thread-head__actions">
                                @if (joining()) {
                                    <span class="lc-thread-head__hint">Joining…</span>
                                } @else if (claimedHere()) {
                                    <!-- Release un-claims (leaves) so the conversation drops back
                                         to Unassigned for another manager to pick up. -->
                                    <button type="button" class="cms-btn cms-btn-ghost cms-btn-sm"
                                            [disabled]="releasing()"
                                            (click)="release(conv)"
                                            title="Un-claim: return this conversation to the unassigned queue">
                                        <i class="bi bi-box-arrow-left"></i>
                                        <span>{{ releasing() ? 'Releasing…' : 'Release' }}</span>
                                    </button>
                                    <button type="button" class="cms-btn cms-btn-ghost cms-btn-sm" data-test="end-conversation"
                                            [disabled]="ending()"
                                            (click)="end(conv)"
                                            title="Close this conversation. It opens again if the visitor writes">
                                        <i class="bi bi-check2-circle"></i>
                                        <span>{{ ending() ? 'Ending…' : 'End conversation' }}</span>
                                    </button>
                                }
                            </div>
                        </header>

                        <div class="lc-thread" #thread>
                            @if (loadingThread()) {
                                <div class="lc-empty">Loading conversation…</div>
                            } @else if (messages().length === 0) {
                                <div class="lc-empty">No messages yet</div>
                            } @else {
                                @for (g of dayGroups(); track g.key) {
                                    <div class="lc-daysep">{{ g.label }}</div>
                                    @for (msg of g.items; track msg.id) {
                                    @if (msg.type === 'system' || msg.type === 'event') {
                                        @if (callOf(msg); as call) {
                                            <div class="lc-system"><i class="bi {{ iconOf(call) }} lc-call-icon" [class.lc-call-icon--wrong]="wentWrong(call)" aria-hidden="true"></i> {{ callLineOf(call, msg.createdAt) }}</div>
                                        } @else {
                                            <div class="lc-system">{{ eventLineOf(msg) }}</div>
                                        }
                                    } @else {
                                        <div class="lc-msg"
                                             [class.lc-msg--mine]="isOurs(msg)"
                                             [class.lc-msg--them]="!isOurs(msg)">
                                            @if (msg.body) {
                                                <div class="lc-bubble">{{ msg.body }}</div>
                                            }
                                            @if (msg.attachments?.length) {
                                                <div class="lc-atts">
                                                    @for (att of msg.attachments; track att.vfsNodeId) {
                                                        @if (att.kind === 'image' && imageUrlFor(att.vfsNodeId); as url) {
                                                            <button type="button" class="lc-att-img"
                                                                    (click)="downloadFile(att)"
                                                                    [title]="att.filename">
                                                                <img [src]="url" [alt]="att.filename">
                                                            </button>
                                                        } @else {
                                                            <button type="button" class="lc-att-file"
                                                                    (click)="downloadFile(att)"
                                                                    [title]="'Download ' + att.filename">
                                                                <i class="bi"
                                                                   [class.bi-file-earmark-image]="att.kind === 'image'"
                                                                   [class.bi-paperclip]="att.kind !== 'image'"></i>
                                                                <span class="lc-att-file__name">{{ att.filename }}</span>
                                                                <span class="lc-att-file__size">{{ formatSize(att.sizeBytes) }}</span>
                                                            </button>
                                                        }
                                                    }
                                                </div>
                                            }
                                            <div class="lc-msg__time">{{ formatBubbleTime(msg.createdAt) }}</div>
                                        </div>
                                    }
                                    }
                                }
                            }
                        </div>

                        @if (isEnded(conv)) {
                            <p class="lc-ended" role="status">This conversation has ended. It opens again if the visitor writes.</p>
                        } @else if (readAsEnded()) {
                            <p class="lc-ended" role="status">
                                The visitor wrote again.
                                <button type="button" class="cms-btn cms-btn-primary cms-btn-sm" (click)="open(conv)">Open the conversation</button>
                            </p>
                        } @else {
                            <form class="lc-composer"
                                  [class.lc-composer--drag]="dragOver()"
                                  (submit)="$event.preventDefault(); send()"
                                  (dragover)="onDragOver($event)"
                                  (dragleave)="onDragLeave($event)"
                                  (drop)="onDrop($event)">
                                @if (pendingAttachments().length || uploading()) {
                                    <div class="lc-pending">
                                        @for (att of pendingAttachments(); track att.vfsNodeId) {
                                            <span class="lc-pending__chip" [title]="att.filename">
                                                <i class="bi"
                                                   [class.bi-file-earmark-image]="att.kind === 'image'"
                                                   [class.bi-paperclip]="att.kind !== 'image'"></i>
                                                <span class="lc-pending__name">{{ att.filename }}</span>
                                                <button type="button" class="lc-pending__x"
                                                        (click)="removePending(att)" title="Remove">
                                                    <i class="bi bi-x"></i>
                                                </button>
                                            </span>
                                        }
                                        @if (uploading()) {
                                            <span class="lc-pending__chip lc-pending__chip--busy">
                                                <i class="bi bi-arrow-repeat"></i> Uploading…
                                            </span>
                                        }
                                    </div>
                                }
                                <div class="lc-composer__row">
                                    <button type="button" class="lc-composer__attach"
                                            (click)="fileInput.click()"
                                            [disabled]="conv.status !== 'active' || joining()"
                                            title="Attach a file">
                                        <i class="bi bi-paperclip"></i>
                                    </button>
                                    <input #fileInput type="file" multiple hidden (change)="onFilesSelected($event)">
                                    <textarea
                                        class="lc-composer__input cms-field"
                                        rows="1"
                                        placeholder="Type a reply, or drop a file"
                                        [value]="draft()"
                                        [disabled]="conv.status !== 'active' || joining()"
                                        (input)="draft.set($any($event.target).value)"
                                        (keydown)="onComposerKeydown($event)">
                                    </textarea>
                                    <button
                                        type="submit"
                                        class="cms-btn cms-btn-primary lc-composer__send"
                                        [title]="sendTitle"
                                        [disabled]="!canSend()">
                                        <i class="bi bi-send"></i>
                                        <span>Send</span>
                                    </button>
                                </div>
                            </form>
                        }
                        @if (unsent() && (isEnded(conv) || readAsEnded())) {
                            <div class="lc-unsent">
                                @if (draft().trim() !== '') {
                                    <label>
                                        Your reply was not sent
                                        <textarea class="cms-field" rows="3" readonly [value]="draft()"></textarea>
                                    </label>
                                }
                                @if (pendingAttachments().length) {
                                    <span>Files not sent: {{ unsentFiles() }}</span>
                                }
                            </div>
                        }
                    } @else {
                        <div class="lc-empty lc-empty--placeholder">
                            <i class="bi bi-chat-left-dots"></i>
                            <span>Select a conversation to read its history and reply.</span>
                        </div>
                    }
                </section>
            </div>
        </div>
    `,
    styles: [`
        :host { display: flex; flex-direction: column; flex: 1; min-height: 0; }

        .lc-page { display: flex; flex-direction: column; flex: 1; min-height: 0; }
        .lc-body { display: flex; flex: 1; min-height: 0; container: visitorchat / inline-size; }

        /* - Queue - */
        .lc-queue {
            width: 320px;
            flex-shrink: 0;
            border-right: 1px solid var(--cms-border);
            background: var(--cms-surface);
            display: flex;
            flex-direction: column;
            min-height: 0;
        }

        /* Queue triage tabs */
        .lc-tabs {
            display: flex;
            flex-wrap: wrap;
            flex-shrink: 0;
            border-bottom: 1px solid var(--cms-border);
            background: var(--cms-surface);
        }
        .lc-tab {
            flex: 1 1 auto;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 4px;
            padding: 9px 4px;
            border: 0;
            border-bottom: 2px solid transparent;
            background: transparent;
            cursor: pointer;
            font: inherit;
            font-size: .8125rem;
            font-weight: 600;
            color: var(--cms-text-secondary);
        }
        .lc-tab:hover { color: var(--cms-text); background: var(--cms-bg); }
        .lc-tab--active {
            color: var(--cms-accent-text);
            border-bottom-color: var(--cms-selected);
        }
        .lc-tab__count {
            min-width: 18px;
            padding: 0 5px;
            border-radius: 999px;
            font-size: .6875rem;
            line-height: 1.4;
            background: var(--cms-border-light);
            color: var(--cms-text-secondary);
        }
        .lc-tab--active .lc-tab__count { background: var(--cms-selected); color: var(--cms-selected-fg); }

        .lc-queue-list {
            flex: 1;
            min-height: 0;
            overflow-y: auto;
            display: flex;
            flex-direction: column;
        }
        .lc-queue-item {
            display: flex;
            flex-direction: column;
            gap: 6px;
            width: 100%;
            text-align: left;
            padding: 10px 14px;
            border: 0;
            border-bottom: 1px solid var(--cms-border-light);
            border-left: 3px solid transparent;
            background: transparent;
            cursor: pointer;
            font: inherit;
            color: var(--cms-text);
        }
        .lc-queue-item:hover { background: var(--cms-bg); }
        .lc-queue-item--active {
            background: var(--cms-selected-light);
            border-left-color: var(--cms-selected);
        }
        .lc-queue-item__row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
        }
        .lc-queue-item__row--meta { gap: 6px; justify-content: flex-start; }
        .lc-unread {
            flex-shrink: 0;
            width: 8px;
            height: 8px;
            border-radius: 50%;
            background: var(--cms-accent-text);
        }
        .lc-more { margin: 10px auto; }
        .lc-ended {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            justify-content: center;
            gap: 10px;
            margin: 0;
            padding: 14px 16px;
            border-top: 1px solid var(--cms-border);
            background: var(--cms-surface);
            color: var(--cms-text-secondary);
            font-size: .875rem;
        }
        .lc-unsent {
            display: flex;
            flex-direction: column;
            gap: 6px;
            padding: 0 16px 14px;
            background: var(--cms-surface);
            color: var(--cms-text-secondary);
            font-size: .8125rem;
        }
        .lc-unsent textarea { display: block; width: 100%; box-sizing: border-box; margin-top: 4px; font: inherit; color: var(--cms-text); }
        .lc-queue-item__title {
            flex: 1;
            min-width: 0;
            font-weight: 600;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        .lc-queue-item__time {
            flex-shrink: 0;
            font-size: .75rem;
            color: var(--cms-text-muted);
        }

        /* - Lead chip - */
        .lc-chip {
            font-size: .6875rem;
            font-weight: 600;
            color: var(--cms-info-text);
            background: var(--cms-info-light);
            padding: 1px 7px;
            border-radius: 999px;
            display: inline-flex;
            align-items: center;
            gap: 4px;
        }

        /* Handling-agent avatar stack on a queue row. */
        .lc-agents {
            display: inline-flex;
            align-items: center;
            margin-left: auto;
        }
        .lc-agents app-user-avatar:not(:first-child) {
            margin-left: -6px;
        }
        .lc-agents__more {
            margin-left: 3px;
            font-size: .625rem;
            font-weight: 600;
            color: var(--cms-text-secondary, #525a66);
        }

        /* - Thread pane - */
        .lc-thread-pane {
            flex: 1;
            min-width: 0;
            display: flex;
            flex-direction: column;
            background: var(--cms-bg);
        }
        .lc-thread-head {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            justify-content: space-between;
            gap: 8px 12px;
            padding: 10px 18px;
            min-height: 48px;
            border-bottom: 1px solid var(--cms-border);
            background: var(--cms-surface);
            flex-shrink: 0;
        }
        .lc-thread-head__main { display: flex; flex: 1 1 180px; align-items: center; gap: 10px; min-width: 0; }
        .lc-back { display: none; flex-shrink: 0; min-height: var(--cms-touch-target-min); margin-left: -8px; }
        .lc-thread-head__actions { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
        .lc-thread-head__title {
            font-weight: 600;
            font-size: 1rem;
            color: var(--cms-text);
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        .lc-thread-head__hint { font-size: .8125rem; color: var(--cms-text-muted); }

        .lc-thread {
            flex: 1;
            min-height: 0;
            overflow-y: auto;
            padding: 16px 18px;
            display: flex;
            flex-direction: column;
            gap: 8px;
        }

        .lc-msg {
            display: flex;
            flex-direction: column;
            max-width: 72%;
        }
        .lc-msg--them { align-self: flex-start; align-items: flex-start; }
        .lc-msg--mine { align-self: flex-end;   align-items: flex-end; }
        .lc-bubble {
            padding: 8px 12px;
            border-radius: var(--cms-radius-lg);
            font-size: .9375rem;
            line-height: 1.4;
            white-space: pre-wrap;
            word-break: break-word;
        }
        .lc-msg--them .lc-bubble {
            background: var(--cms-surface);
            color: var(--cms-text);
            border: 1px solid var(--cms-border);
            border-bottom-left-radius: var(--cms-radius-sm);
        }
        .lc-msg--mine .lc-bubble {
            background: var(--cms-accent);
            color: var(--cms-accent-fg);
            border-bottom-right-radius: var(--cms-radius-sm);
        }
        .lc-msg__time {
            font-size: .6875rem;
            color: var(--cms-text-muted);
            margin-top: 2px;
            padding: 0 4px;
        }
        .lc-call-icon--wrong { color: var(--cms-danger-text, #991b1b); }
        .lc-system {
            align-self: center;
            font-size: .75rem;
            color: var(--cms-text-secondary);
            background: var(--cms-border-light);
            padding: 3px 10px;
            border-radius: 999px;
            white-space: pre-wrap;
            word-break: break-word;
            max-width: 80%;
            text-align: center;
        }
        /* Per-day separator chip — one date pill above each day's run, so
         * the bubbles only carry the time. Mirrors the Messages thread. */
        .lc-daysep {
            align-self: center;
            margin: 6px 0 2px;
            padding: 2px 11px;
            font-size: .7rem;
            font-weight: 600;
            color: var(--cms-text-secondary);
            background: var(--cms-surface);
            border: 1px solid var(--cms-border);
            border-radius: 999px;
        }

        /* - Message attachments - */
        .lc-atts {
            display: flex;
            flex-wrap: wrap;
            gap: 6px;
            margin-top: 4px;
        }
        .lc-att-img {
            padding: 0;
            border: 1px solid var(--cms-border);
            border-radius: var(--cms-radius);
            overflow: hidden;
            cursor: pointer;
            background: var(--cms-surface);
            line-height: 0;
        }
        .lc-att-img img {
            display: block;
            max-width: 220px;
            max-height: 220px;
            object-fit: cover;
        }
        .lc-att-file {
            display: inline-flex;
            align-items: center;
            gap: 8px;
            max-width: 260px;
            padding: 7px 10px;
            border: 1px solid var(--cms-border);
            border-radius: var(--cms-radius);
            background: var(--cms-surface);
            color: var(--cms-text);
            cursor: pointer;
            font: inherit;
            text-align: left;
        }
        .lc-att-file:hover { background: var(--cms-bg); }
        .lc-att-file .bi { font-size: 1.1rem; color: var(--cms-text-secondary); flex-shrink: 0; }
        .lc-att-file__name {
            font-size: .8125rem;
            font-weight: 500;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        .lc-att-file__size { font-size: .6875rem; color: var(--cms-text-muted); flex-shrink: 0; }
        .lc-msg--mine .lc-att-file { /* keep file chips readable on the accent side */
            background: var(--cms-surface);
            color: var(--cms-text);
        }

        /* - Composer - */
        .lc-composer {
            display: flex;
            flex-direction: column;
            gap: 8px;
            padding: 12px 18px;
            border-top: 1px solid var(--cms-border);
            background: var(--cms-surface);
            flex-shrink: 0;
        }
        .lc-composer--drag {
            outline: 2px dashed var(--cms-accent);
            outline-offset: -6px;
            background: var(--cms-accent-light);
        }
        .lc-composer__row { display: flex; align-items: flex-end; gap: 10px; }
        .lc-composer__attach {
            flex-shrink: 0;
            width: 38px;
            height: 38px;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            border: 1px solid var(--cms-border);
            border-radius: var(--cms-radius);
            background: var(--cms-surface);
            color: var(--cms-text-secondary);
            cursor: pointer;
            font-size: 1.05rem;
        }
        .lc-composer__attach:hover:not(:disabled) { background: var(--cms-bg); color: var(--cms-text); }
        .lc-composer__attach:disabled { opacity: .5; cursor: not-allowed; }

        /* - Pending (staged) attachments - */
        .lc-pending { display: flex; flex-wrap: wrap; gap: 6px; }
        .lc-pending__chip {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            max-width: 220px;
            padding: 3px 4px 3px 8px;
            border: 1px solid var(--cms-border);
            border-radius: 999px;
            background: var(--cms-bg);
            font-size: .75rem;
            color: var(--cms-text);
        }
        .lc-pending__chip--busy { color: var(--cms-text-muted); padding-right: 10px; }
        .lc-pending__name {
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        .lc-pending__x {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 18px;
            height: 18px;
            border: 0;
            border-radius: 999px;
            background: transparent;
            color: var(--cms-text-muted);
            cursor: pointer;
            flex-shrink: 0;
        }
        .lc-pending__x:hover { background: var(--cms-border-light); color: var(--cms-text); }

        .lc-composer__input {
            flex: 1;
            resize: none;
            field-sizing: content;
            max-height: 140px;
            min-height: 38px;
            padding: 8px 12px;
            border: 1px solid var(--cms-border);
            border-radius: var(--cms-radius);
            font: inherit;
            line-height: 1.4;
            color: var(--cms-text);
            background: var(--cms-surface);
        }
        @supports not (field-sizing: content) { .lc-composer__input { height: 4.5em; } }
        .lc-composer__input:disabled { background: var(--cms-bg); cursor: not-allowed; }
        .lc-composer__send { flex-shrink: 0; }

        /* - Empty states - */
        .lc-empty {
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 10px;
            flex: 1;
            color: var(--cms-text-muted);
            font-size: .9375rem;
            padding: 24px;
            text-align: center;
        }
        .lc-empty .bi { font-size: 1.75rem; opacity: .7; }
        .lc-empty--sm { flex: none; padding: 28px 14px; }
        .lc-empty--placeholder { margin: auto; }

        /* Too narrow for two panes: the list; the conversation once one is open. */
        @container visitorchat (max-width: 599.98px) {
            .lc-queue { width: 100%; border-right: 0; }
            .lc-tab { font-size: .75rem; }
            .lc-thread-pane { display: none; }
            .lc-body--reading > .lc-queue { display: none; }
            .lc-body--reading > .lc-thread-pane { display: flex; }
            .lc-back { display: inline-flex; }
        }
    `],
})
export class DynamicChatPageComponent implements OnInit {
    @ViewChild('thread') private readonly threadEl?: ElementRef<HTMLElement>;

    private readonly api        = inject(DynamicChatService);
    private readonly live       = inject(DynamicChatLiveEventsService);
    private readonly queue      = inject(VisitorQueueService);
    private readonly confirm    = inject(ConfirmDialogService);
    /** The conversations that have ended, for the Closed tab. */
    protected readonly ended    = inject(EndedConversations);
    private readonly toast      = inject(ToastService);
    private readonly errors     = inject(ErrorHandlerService);
    private readonly titleSvc   = inject(PageTitleService);
    private readonly route      = inject(ActivatedRoute);
    private readonly router     = inject(Router);
    private readonly dtf        = inject(DateTimeFormatService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

    /**
     * The conversation a `?c=<id>` link names (the panel of the top bar), to be opened once: by the first answer of the
     * list, or not at all where that answer does not hold it or another one was opened first.
     */
    private pendingPreselect: string | null = null;

    // - Queue state -
    readonly conversations = this.queue.conversations;
    readonly loadingQueue  = computed(() => !this.queue.settled());

    /** Queue triage tab: Unassigned (no agent) / Mine (I claimed it) / All, and the ones that have ended. */
    readonly tab = signal<QueueTab>('all');
    readonly loadingList = computed(() => (this.tab() === 'closed' ? !this.ended.settled() : this.loadingQueue()));

    // - Thread state -
    readonly selectedId         = signal<string | null>(null);
    readonly agentParticipantId = signal<string | null>(null);
    /** The visitor among the senders of the open conversation; null where the server does not say. */
    private readonly visitorParticipantId = signal<string | null>(null);
    readonly messages           = signal<ReadonlyArray<ChatMessageDto>>([]);
    /** Thread bucketed into per-day groups for the WhatsApp-style date separators. */
    readonly dayGroups = computed<DayGroup<ChatMessageDto>[]>(
        () => groupByDay(this.messages(), m => m.createdAt, this.dtf),
    );
    readonly loadingThread      = signal(false);
    readonly joining            = signal(false);
    readonly releasing          = signal(false);
    readonly ending             = signal(false);
    /** The open conversation was opened from Closed: read, and taken by nobody. */
    readonly readAsEnded        = signal(false);
    readonly sending            = signal(false);
    readonly draft              = signal('');
    /** The unsent replies of the other conversations. */
    private readonly replies    = new ReplyDrafts();

    // - Attachment state -
    /** Files uploaded but not yet sent (staged in the composer). */
    readonly pendingAttachments = signal<ReadonlyArray<ChatAttachmentDto>>([]);
    /** Count of in-flight uploads (composer is busy while > 0). */
    readonly uploadingCount     = signal(0);
    readonly uploading          = computed(() => this.uploadingCount() > 0);
    readonly dragOver           = signal(false);
    /** Object URLs for already-fetched image attachments, keyed by node id. */
    readonly imageUrls          = signal<ReadonlyMap<string, string>>(new Map());
    /** Node ids whose image fetch is in flight (avoid duplicate requests). */
    private readonly imageLoading = new Set<string>();
    /** All object URLs we minted, revoked on destroy to avoid leaks. */
    private readonly createdUrls  = new Set<string>();

    /**
     * The open conversation. One that leaves the list while it is open was ended by another operator: it stays on the
     * screen as it was known last, closed.
     */
    readonly selectedConversation = linkedSignal<
        { readonly id: string | null; readonly all: readonly AgentConversationDto[] }, AgentConversationDto | null
    >({
        source: () => ({ id: this.selectedId(), all: [...this.conversations(), ...this.ended.rows()] }),
        computation: ({ id, all }, before) => {
            const known = all.find(c => c.id === id);
            if (known !== undefined) {
                return known;
            }
            const last = before?.value ?? null;
            return last !== null && last.id === id ? { ...last, status: 'closed', agentStatus: 'closed' } : null;
        },
    }).asReadonly();

    /** Something was written or attached for the open conversation and not sent. */
    protected readonly unsent = computed(() => this.draft().trim() !== '' || this.pendingAttachments().length > 0);
    protected readonly unsentFiles = computed(() => this.pendingAttachments().map(file => file.filename).join(', '));

    // - Queue triage -
    /** Unassigned = no joined agent; Mine = I claimed it; All = everything. */
    readonly filteredConversations = computed(() => {
        const all = this.conversations();
        switch (this.tab()) {
            case 'unassigned': return all.filter(c => !(c.agents?.length));
            case 'mine':       return all.filter(c => c.assignedToMe === true);
            case 'closed':     return this.ended.rows();
            default:           return all;
        }
    });
    readonly unassignedCount = computed(() => this.conversations().filter(c => !(c.agents?.length)).length);
    readonly mineCount       = computed(() => this.conversations().filter(c => c.assignedToMe === true).length);
    readonly emptyQueueLabel = computed(() => {
        if (this.tab() === 'closed' ? this.ended.failed() : this.queue.failed()) {
            return 'The conversations could not be loaded';
        }
        switch (this.tab()) {
            case 'unassigned': return 'No unassigned conversations';
            case 'mine':       return 'You have not claimed any conversations';
            case 'closed':     return 'No closed conversations';
            default:           return 'No open conversations';
        }
    });

    /**
     * TRUE when the OPEN conversation is claimed by me -- so the Release control
     * shows. `agentParticipantId` is set the moment we join (immediate, this
     * session); `assignedToMe` is the backend truth that survives the next poll.
     */
    readonly claimedHere = computed(() => {
        const conv = this.selectedConversation();
        return conv !== null && !this.isEnded(conv) && !this.readAsEnded()
            && (this.agentParticipantId() !== null || conv.assignedToMe === true);
    });

    readonly subtitle = computed(() => {
        if (this.loadingQueue()) return 'Loading the visitor queue…';
        if (this.queue.failed()) return 'The conversations could not be loaded';
        const n = this.conversations().length;
        return n === 0
            ? 'No open visitor conversations'
            : `${n} open conversation${n === 1 ? '' : 's'}`;
    });

    /** @see AgentToolbarContributor -- the server owns which buttons exist. */
    readonly toolbarTree = 'navi.toolbar.dynamic_chat.agent';

    /**
     * Filled from the toolbar tree, not built here.
     *
     * Nothing about a button -- its label, its icon, whether an admin-only one
     * appears at all -- is a decision this component should be making. The tree
     * is filtered by permission server-side, so an agent who is not an admin
     * never receives the Settings node, rather than receiving it and having it
     * hidden.
     */
    readonly headerActions = signal<ToolbarAction[]>([]);

    readonly canSend = computed(() => {
        const conv = this.selectedConversation();
        return conv !== null
            && conv.status === 'active'
            && !this.joining()
            && !this.sending()
            && !this.uploading()
            && this.unsent();
    });

    constructor() {
        // The queue: the shared list, asked for anew as the page opens. Each answer may bring the conversation of a
        // deep link, and one that ended or opened again belongs on the other side of the Closed tab.
        this.queue.refresh();
        this.queue.watch()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(answered => {
                this.tryApplyPreselect(answered);
                if (this.tab() === 'closed') this.ended.again();
            });

        fromEvent(document, 'visibilitychange')
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => this.readOpen());

        // `?c=<id>` from the panel of the top bar: opened at once where the list at hand holds it; a list from before the
        // link is asked for anew, and its answer decides.
        this.route.queryParamMap
            .pipe(
                map(p => p.get('c')),
                distinctUntilChanged(),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe(cid => {
                this.pendingPreselect = cid;
                this.tryApplyPreselect(false);
                if (this.pendingPreselect !== null && this.queue.settled()) this.queue.refresh();
            });

        // The open conversation, live: its channel is for those who take part in it, so it is asked for once this person
        // has joined, and not at all for an ended one that is only read.
        toObservable(computed(() => (this.agentParticipantId() === null ? null : this.selectedId())))
            .pipe(
                switchMap(id => (id === null ? EMPTY : this.live.watchRoom(id))),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe({
                next: nudge => (nudge === 'live' ? this.readOn() : this.onRoomNudge(nudge)),
                error: () => { /* realtime degrades silently — cursor read covers it */ },
            });

        // Release every image object URL we created when the page is torn down.
        this.destroyRef.onDestroy(() => {
            for (const url of this.createdUrls) {
                URL.revokeObjectURL(url);
            }
            this.createdUrls.clear();
        });
    }

    ngOnInit(): void {
        this.titleSvc.set('Visitor Chat');
    }

    onHeaderAction(id: string): void {
        if (id === 'refresh') {
            this.queue.refresh();
            if (this.tab() === 'closed') this.ended.again();
        } else if (id === 'settings') {
            // The module's own settings (the module scope), its first open.
            void this.router.navigate(['/dynamic-chat', 'settings']);
        }
    }

    /** Opens the conversation of a link where the list holds it; `answered`: this list is newer than the link. */
    private tryApplyPreselect(answered: boolean): void {
        const cid = this.pendingPreselect;
        if (cid === null) {
            return;
        }
        const conv = this.conversations().find(c => c.id === cid);
        if (conv !== undefined && this.selectedId() !== cid) {
            this.open(conv);
        } else if (conv !== undefined || answered) {
            this.useUpLink();
        }
    }

    /**
     * The link has done its work and leaves the address too: opening takes a conversation, so neither a later answer nor
     * a page loaded again may do it by itself. The navigation waits for the one that brought the link to end.
     */
    private useUpLink(): void {
        if (this.pendingPreselect === null) {
            return;
        }
        this.pendingPreselect = null;
        setTimeout(() => void this.router.navigate([], {
            relativeTo: this.route, queryParams: { c: null }, queryParamsHandling: 'merge', replaceUrl: true,
        }));
    }

    /**
     * A conversation the join's answer says is the person's: Mine shows it (it left Unassigned), marked as theirs
     * before the next poll says so, selected and scrolled into view in the list. Any other answer changes nothing.
     */
    private showTaken(id: string, answer: AgentConversationDto): void {
        const next = afterOpening(this.conversations(), this.tab(), id, answer);
        if (!next.taken) {
            return;
        }
        this.queue.replace(next.entries);
        this.tab.set(next.tab);
        setTimeout(() => this.rowOf(id)?.scrollIntoView({ block: 'nearest' }));
    }

    private rowOf(id: string): HTMLElement | null {
        return this.host.nativeElement.querySelector<HTMLElement>(`[data-conversation="${CSS.escape(id)}"]`);
    }

    /** Open a conversation: join (-> participant + agentParticipantId), then load history. */
    select(conv: AgentConversationDto): void {
        // Already on the screen. One read under Closed whose visitor has written since is opened by its row too.
        if (this.selectedId() === conv.id && (!this.readAsEnded() || this.isEnded(conv))) {
            return;
        }
        this.open(conv);
    }

    protected isEnded(conv: AgentConversationDto): boolean {
        return stateOf(conv) === 'closed';
    }

    /** Opens a conversation from the list, or again the one read under Closed whose visitor has written since. */
    protected open(conv: AgentConversationDto): void {
        this.useUpLink();
        this.putAside();
        this.selectedId.set(conv.id);
        this.readAsEnded.set(this.isEnded(conv));
        this.agentParticipantId.set(null);
        this.visitorParticipantId.set(conv.visitorParticipantId ?? null);
        this.messages.set([]);
        const reply = this.replies.of(conv.id);
        this.draft.set(reply.text);
        this.pendingAttachments.set(reply.files);
        this.loadingThread.set(true);
        if (this.isEnded(conv)) {
            this.joining.set(false);
            this.loadThread(conv.id);
            return;
        }
        this.joining.set(true);

        this.api.join(conv.id)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: res => {
                    this.joining.set(false);
                    if (this.selectedId() !== conv.id) {
                        return; // user switched away mid-join
                    }
                    this.agentParticipantId.set(res.agentParticipantId ?? null);
                    this.showTaken(conv.id, res);
                    this.loadThread(conv.id);
                },
                error: err => {
                    this.joining.set(false);
                    this.loadingThread.set(false);
                    this.toast.error(this.errors.humanize(err));
                },
            });
    }

    /**
     * Un-claim (release) a conversation: leave it server-side so it returns to
     * the Unassigned queue, then close the open thread + refresh the queue
     *. Idempotent on the backend, so a double-click is harmless.
     */
    release(conv: AgentConversationDto): void {
        if (this.releasing()) {
            return;
        }
        this.releasing.set(true);
        this.api.release(conv.id)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: () => {
                    this.releasing.set(false);
                    this.toast.success('Conversation released to the queue.');
                    // We're no longer the agent here -- drop the open thread if it's this one.
                    this.leave(conv.id);
                    this.queue.refresh();
                },
                error: err => {
                    this.releasing.set(false);
                    this.toast.error(this.errors.humanize(err));
                },
            });
    }

    /** End a conversation: asked first, then it leaves the list and stands under Closed. */
    end(conv: AgentConversationDto): void {
        if (this.ending()) {
            return;
        }
        this.confirm.open({
            title: 'End this conversation?',
            message: 'It moves to Closed. If the visitor writes again, it opens again with its messages.'
                + (this.selectedId() === conv.id && this.unsent() ? ' The reply you have not sent will be lost.' : ''),
            confirmLabel: 'End conversation',
        })
            .pipe(
                filter(yes => yes),
                switchMap(() => {
                    this.ending.set(true);
                    return this.api.end(conv.id);
                }),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe({
                next: () => {
                    this.ending.set(false);
                    this.toast.success('Conversation ended.');
                    this.leave(conv.id);
                    this.replies.forget(conv.id);
                    this.queue.replace(this.conversations().filter(c => c.id !== conv.id));
                    this.queue.refresh();
                },
                error: err => {
                    this.ending.set(false);
                    this.toast.error(this.errors.humanize(err));
                },
            });
    }

    /** The Closed tab: its list is asked for when it is looked at. */
    showEnded(): void {
        this.tab.set('closed');
        this.ended.again();
    }

    /** From the conversation to the list, where the page shows one of them: it stays the person's. */
    protected back(id: string): void {
        this.leave(id);
        setTimeout(() => this.rowOf(id)?.focus());
    }

    /** The unsent reply of the open conversation waits there until it is opened again. */
    private putAside(): void {
        const id = this.selectedId();
        if (id !== null) {
            this.replies.keep(id, { text: this.draft(), files: this.pendingAttachments() });
        }
    }

    /** The conversation goes from the screen, its unsent reply put aside. */
    private leave(id: string): void {
        if (this.selectedId() !== id) {
            return;
        }
        this.putAside();
        this.selectedId.set(null);
        this.agentParticipantId.set(null);
        this.messages.set([]);
        this.draft.set('');
        this.pendingAttachments.set([]);
    }

    /** The messages on the screen are read: told once for each new one, and not while the window is out of sight. */
    private readOpen(): void {
        const id = this.selectedId();
        if (id !== null && this.agentParticipantId() !== null && document.visibilityState !== 'hidden' && this.maxSeq() > 0) {
            this.queue.read(id, this.maxSeq());
        }
    }

    /** The history: of a conversation this person has taken, or of an ended one, which any operator may read. */
    private loadThread(conversationId: string): void {
        this.api.listMessages(conversationId, 0)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: msgs => {
                    if (this.selectedId() !== conversationId) {
                        return; // stale — user moved on
                    }
                    this.loadingThread.set(false);
                    this.appendMessages(msgs);
                },
                error: err => {
                    this.loadingThread.set(false);
                    this.toast.error(this.errors.humanize(err));
                },
            });
    }

    /** A body-less nudge arrived -- pull anything past our local high-water seq. */
    private onRoomNudge(nudge: RoomNudge): void {
        const id = this.selectedId();
        if (id === null || nudge.conversationId !== id || this.agentParticipantId() === null) {
            return;
        }
        if (nudge.seq <= this.maxSeq()) {
            return; // already have it (e.g. our own just-posted message)
        }
        this.readOn();
    }

    /** Reads what was written in the open conversation after the last message shown. */
    private readOn(): void {
        const id = this.selectedId();
        if (id === null) {
            return;
        }
        this.api.listMessages(id, this.maxSeq())
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: msgs => {
                    if (this.selectedId() === id) {
                        this.appendMessages(msgs);
                    }
                },
                error: () => { /* best-effort catch-up */ },
            });
    }

    send(): void {
        const id = this.selectedId();
        const body = this.draft().trim();
        const attachments = this.pendingAttachments();
        // An attachment-only message is valid (the backend allows it); a fully
        // empty send (no body, no attachments) is not.
        if (id === null || (body === '' && attachments.length === 0)
            || this.sending() || this.joining() || this.uploading()) {
            return;
        }
        this.sending.set(true);
        const clientId = crypto.randomUUID();

        this.api.postMessage(id, body, clientId, attachments)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: msg => {
                    this.sending.set(false);
                    if (this.selectedId() !== id) {
                        this.replies.forget(id);
                        return;
                    }
                    this.draft.set('');
                    this.pendingAttachments.set([]);
                    this.appendMessages([msg]);
                    this.hydrateImageAttachments([msg]);
                },
                error: err => {
                    this.sending.set(false);
                    this.toast.error(this.errors.humanize(err));
                },
            });
    }

    protected readonly sendTitle = SEND_TITLE;

    /** Ctrl or Cmd with Enter sends; Enter is a new line. */
    onComposerKeydown(event: KeyboardEvent): void {
        if (sendsMessage(event)) {
            event.preventDefault();
            this.send();
        }
    }

    /** An operator wrote it, this one or another. Where the server does not say who the visitor is, only one's own is known. */
    isOurs(msg: ChatMessageDto): boolean {
        const visitor = this.visitorParticipantId();
        if (visitor !== null) {
            return msg.senderParticipantId !== null && msg.senderParticipantId !== visitor;
        }
        const me = this.agentParticipantId();
        return me !== null && msg.senderParticipantId === me;
    }

    /** A row's time as every list of the console writes it: in the person's language, time zone, clock and date format. */
    formatTime(iso: string | null): string {
        return this.dtf.row(iso);
    }

    /** The whole date and time, shown over a row's short one. */
    fullTime(iso: string | null): string {
        return this.dtf.dateTime(iso);
    }

    /** The row's time: the last message's, as team Chat's list shows. */
    lastActivity(conv: AgentConversationDto): string | null {
        return lastActivityOf(conv);
    }

    /** A call's notice on an event message; null without one the page can draw, and the server's text stays. */
    callOf(msg: object): CallNotice | null {
        return callNoticeOf((msg as Record<string, unknown>)['notice']);
    }

    /** A call's words and the time it happened: "Call ended · 3 min 5 s · 10:05". */
    callLineOf(call: CallNotice, createdAt: string | null | undefined): string {
        return eventLine(callWords(call), this.dtf.time(createdAt));
    }

    iconOf(call: CallNotice): string {
        return callIcon(call);
    }

    /** Red only for a call that went wrong; an ended call keeps the text's colour. */
    wentWrong(call: CallNotice): boolean {
        return callWentWrong(call);
    }

    /** A conversation event's centred line: its words and the time it happened ("📞 Call cancelled · 10:12"). */
    eventLineOf(m: { readonly body?: string | null; readonly createdAt?: string | null }): string {
        return eventLine(m.body, this.dtf.time(m.createdAt));
    }

    /** Per-bubble thread timestamp = TIME only -- the date lives on the per-day separator chip. */
    formatBubbleTime(iso: string | null): string {
        return this.dtf.time(iso);
    }

    /** At most this many handling-agent avatars render in a queue row; the rest collapse to "+N". */
    private static readonly MAX_QUEUE_AGENTS = 3;

    /** The handling agents shown as avatars in a queue row (capped, ). */
    displayedAgents(conv: AgentConversationDto): readonly QueueAgentDto[] {
        return (conv.agents ?? []).slice(0, DynamicChatPageComponent.MAX_QUEUE_AGENTS);
    }

    /** How many handling agents are hidden behind the "+N" overflow (0 = none). */
    extraAgentCount(conv: AgentConversationDto): number {
        return Math.max(0, (conv.agents?.length ?? 0) - DynamicChatPageComponent.MAX_QUEUE_AGENTS);
    }

    /** Build the avatar descriptor for a handling agent (photo if any, else colored initials). */
    avatarFor(agent: QueueAgentDto): ChatAvatarUser {
        return avatarUserFor(agent.displayName, agent.userId, agent.avatarUrl);
    }

    /** Tooltip listing the agents handling a conversation, e.g. "Handled by Sarah, Mike". */
    agentsTitle(conv: AgentConversationDto): string {
        const names = (conv.agents ?? []).map(a => personLabel(a.displayName));
        return names.length ? `Handled by ${names.join(', ')}` : '';
    }

    formatSize(bytes: number): string {
        if (bytes < 1024) {
            return `${bytes} B`;
        }
        const kb = bytes / 1024;
        return kb < 1024 ? `${kb.toFixed(kb < 10 ? 1 : 0)} KB` : `${(kb / 1024).toFixed(1)} MB`;
    }

    // - Attachment uploads (composer) -

    /** A file picked from the hidden `<input type=file>` -- upload + stage it. */
    onFilesSelected(event: Event): void {
        const input = event.target as HTMLInputElement;
        if (input.files) {
            this.uploadFiles(input.files);
        }
        input.value = ''; // allow re-picking the same file
    }

    onDragOver(event: DragEvent): void {
        event.preventDefault();
        if (this.canAttach()) {
            this.dragOver.set(true);
        }
    }

    onDragLeave(event: DragEvent): void {
        event.preventDefault();
        this.dragOver.set(false);
    }

    onDrop(event: DragEvent): void {
        event.preventDefault();
        this.dragOver.set(false);
        if (this.canAttach() && event.dataTransfer?.files?.length) {
            this.uploadFiles(event.dataTransfer.files);
        }
    }

    removePending(att: ChatAttachmentDto): void {
        this.pendingAttachments.set(this.pendingAttachments().filter(a => a.vfsNodeId !== att.vfsNodeId));
    }

    /** Whether attaching is currently permitted (active, joined conversation). */
    private canAttach(): boolean {
        const conv = this.selectedConversation();
        return conv !== null && conv.status === 'active' && !this.joining();
    }

    /** Upload each file independently; stage the descriptors as they return. */
    private uploadFiles(files: FileList | readonly File[]): void {
        const id = this.selectedId();
        if (id === null || !this.canAttach()) {
            return;
        }
        for (const file of Array.from(files)) {
            this.uploadingCount.update(n => n + 1);
            this.api.uploadAttachment(file)
                .pipe(takeUntilDestroyed(this.destroyRef))
                .subscribe({
                    next: att => {
                        this.uploadingCount.update(n => Math.max(0, n - 1));
                        if (this.selectedId() === id) {
                            this.pendingAttachments.set([...this.pendingAttachments(), att]);
                        } else {
                            this.replies.attach(id, att);
                        }
                    },
                    error: err => {
                        this.uploadingCount.update(n => Math.max(0, n - 1));
                        this.toast.error(this.errors.humanize(err));
                    },
                });
        }
    }

    // - Attachment rendering (thread) -

    /** The object URL for an image attachment, or null while it loads. */
    imageUrlFor(nodeId: string): string | null {
        return this.imageUrls().get(nodeId) ?? null;
    }

    /** Fetch the bytes of every not-yet-loaded image attachment in these messages. */
    private hydrateImageAttachments(msgs: ReadonlyArray<ChatMessageDto>): void {
        for (const msg of msgs) {
            for (const att of msg.attachments ?? []) {
                if (att.kind !== 'image'
                    || this.imageUrls().has(att.vfsNodeId)
                    || this.imageLoading.has(att.vfsNodeId)) {
                    continue;
                }
                this.imageLoading.add(att.vfsNodeId);
                this.api.downloadAttachment(att.vfsNodeId)
                    .pipe(takeUntilDestroyed(this.destroyRef))
                    .subscribe({
                        next: blob => {
                            this.imageLoading.delete(att.vfsNodeId);
                            const url = URL.createObjectURL(blob);
                            this.createdUrls.add(url);
                            this.imageUrls.set(new Map(this.imageUrls()).set(att.vfsNodeId, url));
                        },
                        error: () => {
                            this.imageLoading.delete(att.vfsNodeId);
                            // Leave it unresolved -- the chip fallback renders instead.
                        },
                    });
            }
        }
    }

    /** Download any attachment (file chip or image) via the authenticated GET. */
    downloadFile(att: ChatAttachmentDto): void {
        this.api.downloadAttachment(att.vfsNodeId)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: blob => {
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = att.filename;
                    a.click();
                    setTimeout(() => URL.revokeObjectURL(url), 0);
                },
                error: err => this.toast.error(this.errors.humanize(err)),
            });
    }

    private maxSeq(): number {
        return this.messages().reduce((max, m) => (m.seq > max ? m.seq : max), 0);
    }

    /** Merge fresh messages, dedupe by seq, keep seq order, then scroll. */
    private appendMessages(incoming: ReadonlyArray<ChatMessageDto>): void {
        if (incoming.length === 0) {
            return;
        }
        const seen = new Set(this.messages().map(m => m.seq));
        const fresh = incoming.filter(m => !seen.has(m.seq));
        if (fresh.length === 0) {
            return;
        }
        this.messages.set([...this.messages(), ...fresh].sort((a, b) => a.seq - b.seq));
        this.readOpen();
        this.hydrateImageAttachments(fresh);
        this.scrollToBottomSoon();
    }

    private scrollToBottomSoon(): void {
        setTimeout(() => {
            const el = this.threadEl?.nativeElement;
            if (el) {
                el.scrollTop = el.scrollHeight;
            }
        }, 0);
    }
}
