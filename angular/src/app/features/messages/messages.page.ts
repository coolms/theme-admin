import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    HostListener,
    OnDestroy,
    OnInit,
    Injector,
    ViewEncapsulation,
    afterNextRender,
    computed,
    effect,
    inject,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { Location, NgTemplateOutlet } from '@angular/common';
import { CdkConnectedOverlay, CdkOverlayOrigin, type ConnectedPosition, Overlay } from '@angular/cdk/overlay';
import { ActivatedRoute, Router } from '@angular/router';
import { Store } from '@ngxs/store';
import { EMPTY, Subject, catchError, debounceTime, distinctUntilChanged, filter, firstValueFrom, fromEvent, interval, map, merge, share, switchMap } from 'rxjs';
import { CoolmsEditorComponent } from '@coolms/editor-angular';
import { AppConfigState, AuthState, CmsLoaderComponent, FloatingMenus, NaviGraphService, refusalWords, SOMETHING_WENT_WRONG, type NaviGraphNode } from '@coolms/core-angular';
import { CmsFilterMenuComponent, CmsPageHeaderComponent, CmsPaneSplitterComponent, ContextMenuService, type ContextMenuItem, DateTimeFormatService, DateTimePipe, DayGroup, FLOATING_BELOW_THEN_ABOVE, FLOATING_BELOW_THEN_ABOVE_END, groupByDay, PageToolbarComponent, ToastService, ToolbarAction, UserAvatarComponent, UserSearchSelectComponent, formatFilesPickerSize, CmsFilesPickerService, VfsTreeService, type FilesPickerChoice } from '@coolms/ui-angular';
import { VfsSecureImgDirective } from '../vfs/vfs-secure-img.directive';
import { avatarUserFor, ChatAvatarUser } from './chat-avatar.util';
import { ChatPresenceLiveService } from './chat-presence-live.service';
import { firstInboxPage, InboxPage, nextInboxPage, refreshWindow } from './inbox-paging.util';
import { listFilterInForce, listFiltersOf } from '../tree-list-filters';
import { CONVERSATION_FILTER_VALUES, conversationsShown } from './conversation-filter.util';
import { byLastMessage, conversationAvatar, conversationLabel, presenceDot, rowPreview as rowPreviewOf, rowWhen, unreadFor } from './conversation-row.util';
import { advanceReadOverride, mayMarkRead } from './mark-read.util';
import { mentionsUser } from './mentions.util';
import { advancePeerCursor, peerReadCursors, readByEveryoneSeq } from './read-receipts.util';
import { channelTriggerAt, linkifyChannelRefs, matchChannels } from './channel-refs.util';
import { linkedMessageHtml, messageRuns } from './message-links.util';
import { chatCommands, CONVERSATION_PARAM } from './chat-address';
import { ChatLastOpenedService } from './chat-last-opened.service';
import { MentionDirectoryUser, MessagesService } from './messages.service';
import { ChatRoomNudge, MessagesLiveEventsService, type ChatInboxNudge, type ChatInboxTyping } from './messages-live-events.service';
import { ChatAttachmentDto, ChatChannelDto, ChatConversationDto, ChatMessageDto, type ChatMessageQuoteDto, ConversationParticipantDto, MentionCandidate, MentionRef, ReactionRef } from './messages.types';

/** The problem type of a send whose quoted words are no longer in the quoted message: nothing was sent. */
const QUOTE_NOT_IN_MESSAGE = '/errors/chat/quote-not-in-message';
import { RtcCallService } from '../rtc/rtc-call.service';
import { RtcMediaKind } from '../rtc/rtc.types';
import { personLabel } from '../identity/person-label';
import { eventLine } from './event-line.util';
import { callIcon, type CallNotice, callNoticeOf, callWentWrong, callWords } from './call-notice.util';
import { type ClosedBecause, closedBecause, closedWords } from './conversation-closed.util';
import { HttpErrorResponse } from '@angular/common/http';
import { ConversationDrafts, type DraftQuote, type FailedSend, hasWrittenText, TextDrafts } from './conversation-drafts';
import { CHAT_FILE_MAX_BYTES, CHAT_FILES_MAX, filesNotRefused, filesRefusedWords, refusedFilesOf, type ChosenFile } from './chat-files';
import { FilesPickerSource } from '../vfs/files-picker-source';
import { rangeOfText } from './quote-range';
import { failureWords } from '../../shared/failure-words';
import { composerAction, SEND_TITLE, sendTitle, sendsMessage } from './composer-send';
import { ChatFormatBar } from './chat-format-bar.service';
import { compactTime, messageLayoutOf, startsRun as startsRunOf } from './message-layout.util';
import {
    type PlaySource, createSender, createTyping, draftKey, heardTyping, isImageFile, messageSent, nextLapse, sentTyping, shouldSendTyping, stoppedTyping, typingLine, typingNow, type TypingSender, type TypingState,
    quotedFragment, quoteView, selectionMessage,
} from '@coolms/ui-client';
import { PastedFilesDirective } from './pasted-files.directive';
import { MediaPlayerComponent } from '@coolms/document-viewer-angular';

/** The header node id that opens the public channels list (the Chat tree's /browse-channels). */
const BROWSE_CHANNELS = 'browse-channels';
/** The header node id that opens the chat's own settings, in the module's scope. */
const SETTINGS = 'settings';

/**
 * Internal chat (`/admin/chat`, shell - rich composer
 * - attachments - realtime - emoji - self-set status -
 * connection-derived online dot) -- the user<->user chat
 * surface over the generic Chat engine. Two panes:
 *  - LEFT: the current user's conversations + a "New message" user picker that
 *    opens (or reuses) a 1:1 DM via `POST /chat/conversations {withUserId}`.
 *  - RIGHT: the selected thread + a rich-text composer.
 *
 * Realtime: subscribing to the selected conversation's
 * `chat.room.{id}` Centrifugo channel ({@link MessagesLiveEventsService}) makes
 * new messages appear instantly -- on a body-less `message.posted` nudge we
 * cursor-refetch anything past our local `lastSeq`. A slow (20s) reconcile poll
 * is kept as a safety net for when realtime is unavailable (e.g. the Messenger
 * worker is down); both feed the same dedupe-by-id merge.
 *
 * The composer is the `chat`-profile `<coolms-editor>` (bold/italic/strike/
 * link/code) and posts `bodyFormat:html` -- the backend sanitises the HTML to
 * the profile's allow-list on write, so nothing unsafe ever persists.
 * Messages render html via Angular's auto-sanitised `[innerHTML]` (plain bodies
 * still escape through `{{ }}`). The keys follow the chat input's rule ({@link composerAction}),
 * caught before the editor's keys: the bar closed, Enter sends; the bar open (Aa), Ctrl or Cmd with Enter sends.
 *
 * Attachments: a 📎 button uploads each picked file to the user's private
 * chat-uploads store (`POST /chat/attachments`, multipart) -> pending chips ->
 * `doSend()` threads the descriptors into the message (an attachment-only message
 * with an empty body is allowed). On a message, image attachments render inline
 * via the auth-aware `[vfsSecureSrc]` directive (Bearer -> blob -> object URL);
 * other files render a download chip that fetches the blob and triggers a
 * browser download. Emoji + realtime are follow-up slices.
 *
 * "My" messages are matched by `senderParticipantId === my participant id`
 * (resolved from the conversation's `participants` by my user id).
 *
 * `ViewEncapsulation.None` (mirrors RichTextFieldComponent + the editor itself):
 * required so the `.msg__composer` height overrides reach the editor's
 * imperatively-mounted `.cms-editor__mount`, and so the page's rules reach the
 * `[innerHTML]`-injected nodes (neither carries `_ngcontent`). Every
 * rule is anchored to the `.msg`/`app-messages-page` prefix to stay scoped.
 */
@Component({
    selector: 'app-messages-page',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    encapsulation: ViewEncapsulation.None,
    imports: [UserSearchSelectComponent, MediaPlayerComponent, CoolmsEditorComponent, VfsSecureImgDirective, UserAvatarComponent, DateTimePipe, NgTemplateOutlet, CmsPageHeaderComponent, CmsFilterMenuComponent, PageToolbarComponent, CmsPaneSplitterComponent, CmsLoaderComponent, CdkConnectedOverlay, CdkOverlayOrigin, PastedFilesDirective],
    template: `
        <!-- The page header: the tree's title; the status control, then the tree's header nodes -- its primary (New
             chat) filled, the others (Browse channels) under More. -->
        <cms-page-header icon="chat-dots" [title]="pageTitle()" [actions]="headerActions()" (actionClick)="onHeaderAction($event)">
            <div class="msg__status" header-actions>
                <button type="button" class="msg__status-btn" (click)="toggleStatusMenu()"
                        cdkOverlayOrigin #statusAnchor="cdkOverlayOrigin"
                        [title]="'Your status: ' + statusLabel(myStatus())">
                    <span class="msg__status-dot" [style.background]="statusColor(myStatus())"></span>
                    <span class="msg__status-label">{{ statusLabel(myStatus()) }}</span>
                    <i class="bi bi-chevron-down msg__status-caret"></i>
                </button>
                <!-- The status menu floats in the overlay layer, hung from the button's end: below it, above it where
                     there is no room below. -->
                <ng-template cdkConnectedOverlay (detach)="showStatusMenu.set(false)"
                             [cdkConnectedOverlayOrigin]="statusAnchor"
                             [cdkConnectedOverlayOpen]="showStatusMenu()"
                             [cdkConnectedOverlayPositions]="statusPositions"
                             [cdkConnectedOverlayScrollStrategy]="reposition"
                             [cdkConnectedOverlayPush]="true">
                    <div class="msg__status-menu" role="menu" aria-label="Set your status">
                        @for (s of MANUAL_STATUSES; track s.value) {
                            <button type="button" class="msg__status-item"
                                    [class.msg__status-item--on]="myStatus() === s.value"
                                    (click)="pickStatus(s.value)">
                                <span class="msg__status-dot" [style.background]="s.color"></span>
                                {{ s.label }}
                            </button>
                        }
                        <div class="msg__status-sep"></div>
                        <label class="msg__status-away" title="Automatically switch to Away after this long with no activity">
                            <span>Away after</span>
                            <select class="msg__status-away-sel"
                                    (change)="setAwayAfter(+$any($event.target).value)">
                                @for (m of AWAY_OPTIONS; track m) {
                                    <option [value]="m" [selected]="m === awayAfterMin()">{{ m }} min</option>
                                }
                            </select>
                        </label>
                    </div>
                </ng-template>
            </div>
        </cms-page-header>
        <!-- Declares nothing: feeds the header the tree's title and header nodes; the bar itself is not drawn. -->
        <app-page-toolbar class="msg__header-feed" [treeSlug]="listTree" [context]="listContext()"
                          (headerActionsChanged)="headerActions.set($event)" (titleChanged)="treeTitle.set($event)"
                          (actionClick)="onHeaderAction($event)" />
        <!-- On a phone one pane at a time: the list; the conversation once one is open; its thread once one is open. -->
        <div class="msg" [class.msg--one]="phone()" [class.msg--reading]="selectedId() !== null"
             [class.msg--side]="openThreadRoot() !== null">
            <aside class="msg__list">
                <!-- The list's header row: its name, and its filter at the end. A phone has none: the page's title says the
                     filter, and its icon is beside the search. -->
                @if (!phone()) {
                    <div class="msg__list-head">
                        <h2 class="msg__list-label" title="Conversations">Conversations</h2>
                        @if (listShown()) {
                            <cms-filter-menu data-test="chat-filter" label="Show"
                                             [options]="listFilters().options" [value]="listFilter() ?? listFilters().initial ?? ''"
                                             [defaultValue]="listFilters().initial"
                                             (valueChange)="chooseFilter($event)" />
                        }
                    </div>
                }

                @if (showNew()) {
                    <div class="msg__picker">
                        <button type="button" class="msg__selfnotes"
                                [disabled]="starting()" (click)="startSelfNotes()">
                            <i class="bi bi-journal-text"></i><span>Message yourself</span>
                        </button>
                        <div class="msg__newmode">
                            <button type="button" class="msg__newmode-btn"
                                    [class.msg__newmode-btn--on]="newMode() === 'people'"
                                    (click)="newMode.set('people')">People</button>
                            <button type="button" class="msg__newmode-btn"
                                    [class.msg__newmode-btn--on]="newMode() === 'channel'"
                                    (click)="newMode.set('channel')">Channel</button>
                        </div>

                        @if (newMode() === 'channel') {
                            <input #chanInput type="text" class="msg__group-title cms-field"
                                   placeholder="Channel name"
                                   [value]="channelName()"
                                   (input)="channelName.set(chanInput.value)"
                                   (keyup.enter)="startChannel()" />
                            <p class="msg__newhint"><i class="bi bi-hash"></i> A public channel anyone can find and join.</p>
                            <button type="button" class="msg__start"
                                    [disabled]="starting() || !channelName().trim()" (click)="startChannel()">
                                Create channel
                            </button>
                        } @else {
                        <app-user-search-select
                                [apiUrl]="usersApiUrl()"
                                entityLabel="user"
                                placeholder="Add people…"
                                extraFilter="isSystem eq false"
                                (valueChange)="onUserPicked($event)" />

                        @if (groupMembers().length > 0) {
                            <div class="msg__chips">
                                @for (m of groupMembers(); track m.id) {
                                    <span class="msg__chip">
                                        <span class="msg__chip-label">{{ m.label }}</span>
                                        <button type="button" class="msg__chip-x"
                                                (click)="removeMember(m.id)" title="Remove">×</button>
                                    </span>
                                }
                            </div>

                            @if (groupMembers().length > 1) {
                                <input #titleInput type="text" class="msg__group-title cms-field"
                                       placeholder="Group name (optional)"
                                       [value]="groupTitle()"
                                       (input)="groupTitle.set(titleInput.value)" />
                            }

                            <button type="button" class="msg__start"
                                    [disabled]="starting()" (click)="startConversation()">
                                {{ groupMembers().length > 1 ? 'Create group' : 'Start chat' }}
                            </button>
                        }
                        }
                    </div>
                }

                @if (showChannels()) {
                    <div class="msg__channels">
                        <div class="msg__channels-head">
                            <span><i class="bi bi-hash"></i> Public channels</span>
                            <button type="button" class="msg__channels-refresh"
                                    (click)="loadChannels()" title="Refresh"><i class="bi bi-arrow-clockwise"></i></button>
                        </div>
                        @if (loadingChannels()) {
                            <div class="msg__loading"><cms-loader label="Loading channels" /></div>
                        } @else if (channels().length === 0) {
                            <p class="msg__hint">No public channels yet. Create one with New chat → Channel.</p>
                        } @else {
                            <ul class="msg__channels-list">
                                @for (ch of channels(); track ch.id) {
                                    <li class="msg__channel">
                                        <span class="msg__channel-name"># {{ ch.title || 'Untitled' }}</span>
                                        @if (ch.joined) {
                                            <button type="button" class="msg__channel-open"
                                                    (click)="openChannel(ch)">Open</button>
                                        } @else {
                                            <button type="button" class="msg__channel-join"
                                                    (click)="joinChannel(ch)">Join</button>
                                        }
                                    </li>
                                }
                            </ul>
                        }
                    </div>
                } @else if (loadingList()) {
                    <div class="msg__loading"><cms-loader label="Loading conversations" /></div>
                } @else if (conversations().length === 0) {
                    <p class="msg__hint">No conversations yet. Start one with New chat.</p>
                } @else {
                    <div class="msg__search-row">
                        <div class="msg__search cms-field-box">
                            <i class="bi bi-search msg__search-icon"></i>
                            <input type="text" class="msg__search-input" placeholder="Search conversations…"
                                   [value]="convQuery()" (input)="convQuery.set($any($event.target).value)" />
                            @if (convQuery()) {
                                <button type="button" class="msg__search-clear" (click)="convQuery.set('')" title="Clear">×</button>
                            }
                        </div>
                        @if (phone()) {
                            <cms-filter-menu data-test="chat-filter" label="Show" [iconOnly]="true"
                                             [options]="listFilters().options" [value]="listFilter() ?? listFilters().initial ?? ''"
                                             [defaultValue]="listFilters().initial"
                                             (valueChange)="chooseFilter($event)" />
                        }
                    </div>
                    @if (filteredConversations().length === 0) {
                        @if (convQuery().trim() !== '') {
                            <p class="msg__hint">No conversations match "{{ convQuery() }}".</p>
                        } @else {
                            <p class="msg__hint" data-test="chat-filter-empty">No conversations under {{ listFilterLabel() }}.</p>
                        }
                    } @else {
                    <ul #convRows class="msg__rows">
                        @for (c of filteredConversations(); track c.id) {
                            <li>
                                <button type="button"
                                        class="msg__row"
                                        [class.msg__row--active]="c.id === selectedId() || c.id === lastOpenedId()"
                                        [attr.aria-current]="c.id === lastOpenedId() ? 'true' : null"
                                        [class.msg__row--readonly]="c.viewerState === 'excluded'"
                                        [class.msg__row--muted]="c.viewerMuted"
                                        [class.msg__row--unread]="!c.viewerMuted && unreadCount(c) > 0"
                                        [attr.data-conversation]="c.id"
                                        (click)="select(c.id)"
                                        (contextmenu)="onRowContextMenu($event, c)">
                                    <app-user-avatar size="sm" [user]="rowAvatar(c)" [status]="rowStatus(c)" />
                                    <span class="msg__row-body">
                                        <span class="msg__row-top">
                                            <span class="msg__row-name">{{ counterpartName(c) }}</span>
                                            @if (c.viewerMuted) {
                                                <i class="bi bi-bell-slash msg__row-mute" title="Muted"></i>
                                            }
                                            @if (c.lastMessageAt) {
                                                <span class="msg__row-time">{{ relativeTime(c.lastMessageAt) }}</span>
                                            }
                                        </span>
                                        <span class="msg__row-bottom">
                                            @if (callOf(c, 'lastMessageNotice'); as call) {
                                                <span class="msg__row-preview"><i class="bi {{ iconOf(call) }} msg__call-icon" [class.msg__call-icon--wrong]="wentWrong(call)" aria-hidden="true"></i> {{ callWordsOf(call) }}</span>
                                            } @else if (rowTyping(c); as typingLine) {
                                                <span class="msg__row-preview msg__row-preview--typing" data-test="row-typing">{{ typingLine }}</span>
                                            } @else {
                                                <span class="msg__row-preview">{{ rowPreview(c) }}</span>
                                            }
                                            @if (unreadCount(c) > 0) {
                                                <span class="msg__badge" [title]="unreadCount(c) + ' unread'">{{ unreadCount(c) }}</span>
                                            }
                                        </span>
                                    </span>
                                </button>
                            </li>
                        }
                    </ul>
                    }
                    @if (hasMoreConversations()) {
                        <!-- Inbox paging. Rendered OUTSIDE the match/no-match
                             branch on purpose: the search is client-side over the rows
                             loaded so far, so "no conversations match" is exactly the
                             moment the user needs to reach the rest. -->
                        <button type="button" class="msg__more"
                                (click)="loadMoreConversations()"
                                [disabled]="loadingMoreConversations()">
                            @if (loadingMoreConversations()) {
                                Loading…
                            } @else if (convQuery()) {
                                Load more to search further
                            } @else {
                                Load more
                            }
                        </button>
                    }
                }
            </aside>

            <cms-pane-splitter storageKey="cms.msg.listW" [minWidth]="220" [maxWidth]="480" />

            <section class="msg__thread">
                @if (errorShown(); as words) {
                    <p class="msg__err" (click)="error.set(null)">{{ words }}</p>
                }

                @if (!selectedId()) {
                    <div class="msg__empty">Select a conversation, or start a new one.</div>
                } @else {
                    <header class="msg__thread-head">
                        <!-- On a phone the conversation fills the screen; the header's first action returns to the list,
                             named for where it goes. -->
                        @if (phone()) {
                            <button type="button" class="msg__phone-back cms-btn cms-btn-ghost" data-test="chat-phone-back"
                                    aria-label="Conversations" title="Conversations" (click)="backToList()">
                                <i class="bi bi-chevron-left" aria-hidden="true"></i>
                                <span class="msg__phone-back-label">Conversations</span>
                            </button>
                        }
                        <app-user-avatar size="sm" [user]="rowAvatar(selected())" [status]="rowStatus(selected())" />
                        <span class="msg__thread-name">{{ counterpartName(selected()) }}</span>
                        @if (!isGroup() && rowStatus(selected()); as st) {
                            <span class="msg__thread-presence" [style.color]="statusColor(st)">{{ presenceLabel(st) }}</span>
                        }
                        <!-- No margin-left:auto needed: .msg__thread-name is flex:1 1 auto
                             and already absorbs the header's slack. The inline style that
                             used to sit here computed to 0 for exactly that reason. -->
                        @if (closed() === null) {
                            <button type="button" class="msg__call-btn" data-test="chat-call-audio"
                                    (click)="startCall('audio')" [disabled]="callActive()" title="Start audio call">
                                <i class="bi bi-telephone"></i>
                            </button>
                            <button type="button" class="msg__call-btn" data-test="chat-call-video"
                                    (click)="startCall('video')" [disabled]="callActive()" title="Start video call">
                                <i class="bi bi-camera-video"></i>
                            </button>
                        }
                        @if (isGroup()) {
                            <button type="button" class="msg__members-btn"
                                    [class.msg__members-btn--on]="showMembers()"
                                    (click)="toggleMembers()" title="Members">
                                <i class="bi bi-people"></i>
                                <span>{{ members().length }}</span>
                            </button>
                        }
                    </header>

                    @if (isGroup() && showMembers()) {
                        <div class="msg__members">
                            <ul class="msg__members-list">
                                @for (p of members(); track p.participantId) {
                                    <li class="msg__member">
                                        <app-user-avatar size="sm" [user]="memberAvatar(p)" />
                                        <span class="msg__member-name">{{ p.displayName || 'Unknown' }}</span>
                                        @if (p.role === 'owner') {
                                            <span class="msg__member-role">Owner</span>
                                        }
                                        @if (iAmOwner() && p.role !== 'owner' && p.userId) {
                                            <button type="button" class="msg__member-x" title="Remove"
                                                    (click)="removeGroupMember(p.userId)">×</button>
                                        }
                                    </li>
                                }
                            </ul>
                            @if (iAmOwner()) {
                                <div class="msg__members-add">
                                    <app-user-search-select
                                            [apiUrl]="usersApiUrl()"
                                            entityLabel="user"
                                            placeholder="Add people…"
                                            extraFilter="isSystem eq false"
                                            (valueChange)="onMemberPicked($event)" />
                                    <label class="msg__members-share" title="Let people you add read messages sent before they joined">
                                        <input type="checkbox"
                                               [checked]="shareHistoryOnAdd()"
                                               (change)="shareHistoryOnAdd.set($any($event.target).checked)" />
                                        <span>Share chat history</span>
                                    </label>
                                </div>
                            } @else {
                                <button type="button" class="msg__leave" (click)="leaveGroup()">Leave group</button>
                            }
                        </div>
                    }

                    @if (pinnedMessages().length) {
                        <div class="msg__pins">
                            <button type="button" class="msg__pins-head" (click)="pinnedOpen.set(!pinnedOpen())">
                                <i class="bi bi-pin-angle-fill"></i>
                                <span>{{ pinnedMessages().length }} pinned</span>
                                <i class="bi" [class.bi-chevron-down]="!pinnedOpen()" [class.bi-chevron-up]="pinnedOpen()"></i>
                            </button>
                            @if (pinnedOpen()) {
                                <ul class="msg__pins-list">
                                    @for (p of pinnedMessages(); track p.id) {
                                        <li class="msg__pin">
                                            <button type="button" class="msg__pin-jump" (click)="scrollToMessage(p.id)" title="Jump to message">
                                                <span class="msg__pin-snippet">{{ pinSnippet(p) }}</span>
                                            </button>
                                            @if (canPin()) {
                                                <button type="button" class="msg__pin-x" title="Unpin" (click)="togglePin(p)">×</button>
                                            }
                                        </li>
                                    }
                                </ul>
                            }
                        </div>
                    }

                    <div class="msg__scroll" [class.msg__scroll--rows]="rowsView()" #threadScroll (scroll)="onThreadScroll()">
                        @if (loadingOlder()) {
                            <p class="msg__hint msg__hint--older">Loading earlier messages…</p>
                        }
                        @if (loadingThread()) {
                            <div class="msg__loading"><cms-loader label="Loading messages" /></div>
                        }
                        @for (g of dayGroups(); track g.key) {
                            <div class="msg__daysep">{{ g.label }}</div>
                            @for (m of g.items; track m.id; let i = $index) {
                                <ng-container [ngTemplateOutlet]="msgBubble" [ngTemplateOutletContext]="{ $implicit: m, inThread: false, prev: i > 0 ? g.items[i - 1] : null }" />
                            }
                        }
                        @for (f of failedHere(); track f.clientId) {
                            <div class="msg__failed" data-test="chat-send-failed">
                                <p class="msg__failed-text">{{ failedText(f) }}</p>
                                <p class="msg__failed-why" role="alert">{{ f.words }}</p>
                                <div class="msg__failed-actions">
                                    @if (f.retryable !== false) {
                                        <button type="button" class="cms-btn cms-btn-sm" data-test="chat-send-retry"
                                                [disabled]="sending()" (click)="retrySend(f)">Retry</button>
                                    }
                                    <button type="button" class="cms-btn cms-btn-sm cms-btn-ghost" data-test="chat-send-dismiss"
                                            (click)="dismissSend(f)">Dismiss</button>
                                </div>
                            </div>
                        }
                    </div>

                    @if (pending().length || uploading() || chosenFiles().length || filesNote()) {
                        <div class="msg__pending" data-test="chat-pending">
                            @if (pendingImages().length || chosenImages().length) {
                                <div class="msg__thumbs" data-test="chat-pending-images">
                                    @for (p of pendingImages(); track p.vfsNodeId) {
                                        <span class="msg__thumb" [attr.title]="p.filename">
                                            <img [vfsSecureSrc]="downloadUrl(p)" [alt]="p.filename" />
                                            <button type="button" class="msg__thumb-x" [attr.aria-label]="'Remove ' + p.filename"
                                                    (click)="removePending(p)"><i class="bi bi-x"></i></button>
                                        </span>
                                    }
                                    @for (c of chosenImages(); track c.path) {
                                        <span class="msg__thumb" data-test="chat-chosen-image" [attr.title]="c.name">
                                            <img [vfsSecureSrc]="previewUrl(c)" [alt]="c.name" />
                                            <button type="button" class="msg__thumb-x" [attr.aria-label]="'Remove ' + c.name"
                                                    (click)="removeChosen(c)"><i class="bi bi-x"></i></button>
                                        </span>
                                    }
                                </div>
                            }
                            @for (p of pendingFiles(); track p.vfsNodeId) {
                                <span class="msg__file" data-test="chat-pending-file">
                                    <i class="bi bi-paperclip" aria-hidden="true"></i>
                                    <span class="msg__file-name">{{ p.filename }}</span>
                                    <span class="msg__file-size">{{ sizeText(p.sizeBytes) }}</span>
                                    <button type="button" class="msg__chip-x" [attr.aria-label]="'Remove ' + p.filename"
                                            (click)="removePending(p)">×</button>
                                </span>
                            }
                            @for (c of chosenOthers(); track c.path) {
                                <span class="msg__file" data-test="chat-chosen-file">
                                    <i class="bi bi-paperclip" aria-hidden="true"></i>
                                    <span class="msg__file-name">{{ c.name }}</span>
                                    @if (c.sizeBytes !== null) {
                                        <span class="msg__file-size">{{ sizeText(c.sizeBytes) }}</span>
                                    }
                                    <button type="button" class="msg__chip-x" [attr.aria-label]="'Remove ' + c.name"
                                            (click)="removeChosen(c)">×</button>
                                </span>
                            }
                            @if (filesNote(); as note) {
                                <p class="msg__files-note" role="status" data-test="chat-files-note">{{ note }}</p>
                            }
                            @if (uploading()) {
                                <span class="msg__chip msg__chip--loading">Uploading…</span>
                            }
                        </div>
                    }

                    @if (typingText(); as line) {
                        <div class="msg__typing" data-test="chat-typing">
                            <span class="msg__typing-dots"><i></i><i></i><i></i></span>
                            {{ line }}
                        </div>
                    }

                    @if (isExcluded()) {
                        <div class="msg__readonly">
                            <i class="bi bi-eye"></i>
                            <span>You were removed from this conversation. You can still read the history, but can't send new messages.</span>
                        </div>
                    } @else if (closed(); as why) {
                        <p class="msg__closed" data-test="chat-closed">{{ closedLine(why) }}</p>
                    } @else {
                    <div class="msg__composer cms-message-input" #composer cdkOverlayOrigin #composerAnchor="cdkOverlayOrigin"
                         [class.msg__composer--bar]="formatBar.open()"
                         [style.--msg-editor-h]="composerH() === null ? null : composerH() + 'px'">
                        <div class="msg__composer-grip"
                             [class.msg__composer-grip--active]="resizing()"
                             (pointerdown)="onGripDown($event)"
                             (pointermove)="onGripMove($event)"
                             (pointerup)="onGripUp($event)"
                             title="Drag to resize the message box"></div>
                        <!-- The emoji picker floats in the overlay layer against its button, above it first, below it
                             where there is no room above. A press outside it closes it. -->
                        <ng-template cdkConnectedOverlay (detach)="showEmoji.set(false)"
                                     (overlayOutsideClick)="onEmojiOutside($event)"
                                     [cdkConnectedOverlayOrigin]="emojiAnchor"
                                     [cdkConnectedOverlayOpen]="showEmoji()"
                                     [cdkConnectedOverlayPositions]="abovePositions"
                                     [cdkConnectedOverlayScrollStrategy]="reposition"
                                     [cdkConnectedOverlayPush]="true">
                            <div class="msg__emoji-pop" role="menu" aria-label="Emoji">
                                @for (e of EMOJIS; track e) {
                                    <button type="button" class="msg__emoji" [title]="e"
                                            (click)="insertEmoji(e)">{{ e }}</button>
                                }
                            </div>
                        </ng-template>
                        <!-- The @ and # suggestions and the add-member prompt float in the overlay layer against the
                             composer, its width, above it first, below it where there is no room above. Their keys
                             (arrows, Enter, Tab, Escape) stay on the editor, so the overlay does not close on Escape
                             itself. -->
                        <ng-template cdkConnectedOverlay
                                     [cdkConnectedOverlayOrigin]="composerAnchor"
                                     [cdkConnectedOverlayOpen]="suggestionsShown()"
                                     [cdkConnectedOverlayPositions]="abovePositions"
                                     [cdkConnectedOverlayWidth]="composerWidth()"
                                     [cdkConnectedOverlayDisableClose]="true"
                                     [cdkConnectedOverlayScrollStrategy]="reposition"
                                     [cdkConnectedOverlayPush]="true">
                        <div class="msg__suggest">
                        <!-- A bare at-sign in a conversation with no other members
                             has nothing to list until the directory is searched, and
                             an invisible menu reads as "mentions are broken" -- which
                             is how it was reported. Say what to do instead. -->
                        @if (mentionMenuOpen() && !mentionCandidates().length && mentionQuery() === '') {
                            <div class="msg__mention-pop msg__mention-pop--hint">
                                <span class="msg__mention-hint">Type a name to mention anyone…</span>
                            </div>
                        }
                        @if (mentionMenuOpen() && mentionCandidates().length) {
                            <div class="msg__mention-pop" role="listbox" aria-label="Mention a user">
                                @for (c of mentionCandidates(); track c.userId; let i = $index) {
                                    <button type="button" class="msg__mention-opt"
                                            [class.msg__mention-opt--active]="i === mentionActiveIndex()"
                                            (mouseenter)="mentionActiveIndex.set(i)"
                                            (mousedown)="onMentionMouseDown($event, c)">
                                        <app-user-avatar size="sm" [user]="candidateAvatar(c)" />
                                        <span class="msg__mention-name">{{ c.displayName || 'Unknown' }}</span>
                                        @if (!c.inConversation) {
                                            <span class="msg__mention-tag">not in chat</span>
                                        }
                                    </button>
                                }
                            </div>
                        }
                        <!-- #channel typeahead. Same shell as the mention
                             popover; only channels WITH a handle can be cited, so
                             an empty result says why rather than showing nothing. -->
                        @if (channelMenuOpen()) {
                            @if (channelCandidates().length) {
                                <div class="msg__mention-pop" role="listbox" aria-label="Reference a channel">
                                    @for (c of channelCandidates(); track c.id; let i = $index) {
                                        <button type="button" class="msg__mention-opt"
                                                [class.msg__mention-opt--active]="i === channelActiveIndex()"
                                                (mouseenter)="channelActiveIndex.set(i)"
                                                (mousedown)="onChannelMouseDown($event, c)">
                                            <span class="msg__chan-hash">#</span>
                                            <span class="msg__mention-name">{{ c.slug }}</span>
                                            @if (c.title) {
                                                <span class="msg__mention-tag">{{ c.title }}</span>
                                            }
                                        </button>
                                    }
                                </div>
                            } @else {
                                <div class="msg__mention-pop msg__mention-pop--hint">
                                    <span class="msg__mention-hint">
                                        {{ loadingChannels() ? 'Loading channels…' : 'No channel matches that.' }}
                                    </span>
                                </div>
                            }
                        }
                        @if (mentionAddPrompt(); as ap) {
                            <div class="msg__mention-addbar">
                                <span class="msg__mention-addtxt"><strong>{{ ap.name }}</strong> isn't in this conversation.</span>
                                <button type="button" class="msg__mention-addbtn" (click)="confirmAddMention()">Add to conversation</button>
                                <button type="button" class="msg__mention-dismiss" (click)="dismissAddMention()" aria-label="Dismiss">✕</button>
                            </div>
                        }
                        </div>
                        </ng-template>
                        <input #fileInput type="file" multiple hidden
                               [accept]="acceptTypes"
                               (change)="onFilesPicked($event)" />

                        <!-- One unified input shell: the rich editor fills the width,
                             with an action bar (emoji · attach | Send) beneath it. Its edge
                             is stronger while the text has the focus (styles.scss). -->
                        @if (selectedQuote() && coarsePointer) {
                            <button type="button" class="msg__quote-chip cms-btn cms-btn-sm" data-test="chat-quote-selection-chip"
                                    (click)="quoteSelection()">
                                <i class="bi bi-quote" aria-hidden="true"></i> Quote selected text
                            </button>
                        }
                        @if (quoting(); as q) {
                            <div class="msg__quoting" data-test="chat-quoting">
                                <i class="bi bi-quote msg__quoting-icon" aria-hidden="true"></i>
                                <div class="msg__quoting-body">
                                    <span class="msg__quoting-who">{{ q.mine ? 'Quoting yourself' : 'Quoting ' + q.senderName }}</span>
                                    <span class="msg__quoting-text">{{ q.preview }}</span>
                                </div>
                                <button type="button" class="msg__chip-x" aria-label="Stop quoting" data-test="chat-quoting-x"
                                        (click)="stopQuoting()">×</button>
                            </div>
                        }
                        <div class="msg__composer-shell" (msgPastedFiles)="attachFiles($event)">
                            <!-- The field, with Send inside it at its end; the editor's own toolbar shows only with the bar open. -->
                            <div class="msg__field">
                                <coolms-editor class="msg__editor"
                                               profile="chat"
                                               [content]="composerHtml()"
                                               [mountKey]="composerKey()"
                                               (contentChange)="onComposerInput($event)" />
                                <button type="button" class="msg__send" [title]="sendTitle()" aria-label="Send"
                                        data-test="chat-send"
                                        [disabled]="!canSend()"
                                        (click)="doSend()">
                                    <i class="bi bi-send-fill"></i>
                                </button>
                            </div>
                            <div class="msg__composer-bar">
                                <div class="msg__composer-tools">
                                    <button type="button" class="msg__tool msg__format" title="Formatting" aria-label="Formatting"
                                            data-test="chat-format-bar"
                                            [class.msg__tool--on]="formatBar.open()"
                                            [attr.aria-pressed]="formatBar.open()"
                                            (click)="formatBar.toggle()">
                                        <i class="bi bi-fonts"></i>
                                    </button>
                                    <button type="button" class="msg__tool msg__emoji-btn" title="Emoji" aria-label="Emoji"
                                            cdkOverlayOrigin #emojiAnchor="cdkOverlayOrigin"
                                            [class.msg__tool--on]="showEmoji()"
                                            (click)="toggleEmoji()">
                                        <i class="bi bi-emoji-smile"></i>
                                    </button>
                                    <button type="button" class="msg__tool" title="Attach files" aria-label="Attach files"
                                            [disabled]="uploading()"
                                            (click)="fileInput.click()">
                                        <i class="bi bi-paperclip"></i>
                                    </button>
                                    <button type="button" class="msg__tool" title="Attach from files" aria-label="Attach from files"
                                            data-test="chat-attach-from-files"
                                            (click)="chooseFromFiles()">
                                        <i class="bi bi-folder2-open"></i>
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                    }
                }
            </section>

            <!-- Threads T2: the thread side-panel — the root message + its replies
                 + a reply composer. Opens beside the main thread as a 3rd column. -->
            @if (openThreadRoot()) {
                <cms-pane-splitter side="end" storageKey="cms.msg.tpW" [minWidth]="260" [maxWidth]="520" />
                <aside class="msg__tp">
                    <header class="msg__tp-head">
                        <span class="msg__tp-title"><i class="bi bi-chat-left-text"></i> Thread</span>
                        <button type="button" class="msg__tp-close" (click)="closeThread()" title="Close thread">×</button>
                    </header>
                    <div class="msg__tp-body">
                        @if (loadingThreadPanel()) {
                            <div class="msg__loading"><cms-loader label="Loading thread" /></div>
                        } @else {
                            @for (m of threadMessages(); track m.id; let i = $index) {
                                <ng-container [ngTemplateOutlet]="msgBubble" [ngTemplateOutletContext]="{ $implicit: m, inThread: true, prev: i > 0 ? threadMessages()[i - 1] : null }" />
                            }
                            @if (threadMessages().length <= 1) {
                                <p class="msg__tp-empty">No replies yet. Start the discussion below.</p>
                            }
                        }
                    </div>
                    @if (closed(); as why) {
                        <p class="msg__closed" data-test="chat-thread-closed">{{ closedLine(why) }}</p>
                    } @else {
                    <div class="msg__tp-composer">
                        <textarea #tpInput class="msg__tp-input cms-message-input" rows="1" placeholder="Reply in thread…"
                                  [value]="threadReply()"
                                  (input)="threadReply.set(tpInput.value)"
                                  (keydown)="onThreadKeydown($event)"></textarea>
                        <button type="button" class="msg__tp-send"
                                [disabled]="sendingThreadReply() || !threadReply().trim()"
                                (click)="sendThreadReply()" aria-label="Send reply" [title]="threadSendTitle"><i class="bi bi-send-fill"></i></button>
                    </div>
                    }
                </aside>
            }
        </div>


        <!-- Shared message bubble (Threads T2): rendered in the main timeline AND
             the thread panel. \`inThread\` (panel) hides the thread affordances. -->
        <ng-template #msgBubble let-m let-inThread="inThread" let-prev="prev">
            @if (m.type === 'text') {
                <!-- Flat rows (a team conversation): avatar, name and time over the text at full width, one's own
                     messages on the left like everyone's; a run's follow-ups carry only their time, beside them.
                     Bubbles (a visitor conversation): the agent's on the right, the visitor's on the left. -->
                <div class="msg__line" [class.msg__line--rows]="rowsView()" [class.msg__line--me]="!rowsView() && isMine(m)"
                     [class.msg__line--grouped]="!startsRun(m, prev)" [class.msg__line--barred]="reactionPickerOpenOn(m, !!inThread)"
                     [attr.data-mid]="m.id" cdkOverlayOrigin #reactAnchor="cdkOverlayOrigin"
                     (mouseenter)="placeBar($event)" (focusin)="placeBar($event)">
                    @if (rowsView()) {
                        @if (startsRun(m, prev)) {
                            <app-user-avatar size="md" [user]="senderAvatar(m)" />
                        } @else {
                            <span class="msg__gutter-time" data-test="gutter-time" [title]="m.createdAt | appDateTime:'time'">{{ compactTimeOf(m.createdAt) }}</span>
                        }
                    } @else if (!isMine(m)) {
                        @if (startsRun(m, prev)) {
                            <app-user-avatar size="sm" [user]="senderAvatar(m)" />
                        } @else {
                            <span class="msg__avatar-spacer" aria-hidden="true"></span>
                        }
                    }
                    <div class="msg__bubble" [class.msg__bubble--row]="rowsView()" [class.msg__bubble--me]="!rowsView() && isMine(m)" [class.msg__bubble--mentionsme]="mentionsMe(m)">
                    @if (rowsView()) {
                        @if (startsRun(m, prev)) {
                            <div class="msg__head" data-test="row-head">
                                <span class="msg__head-name">{{ senderName(m) }}</span>
                                <span class="msg__head-time msg__metatime">{{ m.createdAt | appDateTime:'time' }}</span>
                            </div>
                        }
                    } @else if (showSenderName(m, prev)) {
                        <span class="msg__sender">{{ senderName(m) }}</span>
                    }
                    @if (m.quote; as q) {
                        @let line = quoteLine(q);
                        <button type="button" class="msg__quote" data-test="msg-quote" [class.msg__quote--gone]="line.gone"
                                [disabled]="line.gone" (click)="goToQuoted(q)">
                            <span class="msg__quote-who">{{ quotedSender(q) }}</span>
                            <span class="msg__quote-text">{{ line.text }}</span>
                            @if (line.edited) {
                                <span class="msg__quote-edited" data-test="msg-quote-edited">edited</span>
                            }
                        </button>
                    }
                    @if (m.body) {
                        @if (isHtml(m)) {
                            <span class="msg__body msg__body--html cms-message-body" [innerHTML]="renderMentions(m)"
                                  (click)="onBodyClick($event)"></span>
                        } @else {
                            <span class="msg__body" data-test="plain-body">@for (run of bodyRuns(m.body); track $index) {@if (run.href) {<a [href]="run.href" [attr.title]="run.title ?? null" target="_blank" rel="noopener noreferrer">{{ run.text }}</a>} @else {<ng-container>{{ run.text }}</ng-container>}}</span>
                        }
                    }
                    @if (m.attachments?.length) {
                        <div class="msg__atts">
                            @for (a of (m.attachments ?? []); track a.vfsNodeId) {
                                @if (playsInline(a)) {
                                    <cms-media-player class="msg__att-media" data-test="msg-att-media"
                                                      [ask]="attachmentAsk(a)" [name]="a.filename" [inline]="true"
                                                      (download)="downloadAttachment(a)" />
                                } @else if (a.kind === 'image') {
                                    <button type="button" class="msg__att-img"
                                            [title]="a.filename"
                                            (click)="downloadAttachment(a)">
                                        <img [vfsSecureSrc]="downloadUrl(a)" [alt]="a.filename" />
                                    </button>
                                } @else {
                                    <button type="button" class="msg__att-file"
                                            (click)="downloadAttachment(a)">
                                        <i class="bi bi-paperclip"></i>
                                        <span class="msg__att-name">{{ a.filename }}</span>
                                        <span class="msg__att-size">{{ humanSize(a.sizeBytes) }}</span>
                                    </button>
                                }
                            }
                        </div>
                    }
                    <div class="msg__meta">
                        @if (m.pinnedAt) {
                            <i class="bi bi-pin-angle-fill msg__pinmark" title="Pinned"></i>
                        }
                        @if (!rowsView()) {
                            <span class="msg__metatime">{{ m.createdAt | appDateTime:'time' }}</span>
                        }
                        @if (isMine(m)) {
                            @if (readReceiptSeq() >= m.seq) {
                                <i class="bi bi-check2-all msg__tick msg__tick--read" title="Read"></i>
                            } @else {
                                <i class="bi bi-check2 msg__tick" title="Sent"></i>
                            }
                        }
                    </div>
                    @if (reactionGroups(m).length) {
                        <div class="msg__reactions">
                            @for (g of reactionGroups(m); track g.emoji) {
                                <button type="button" class="msg__reaction" [class.msg__reaction--mine]="g.mine"
                                        [disabled]="!canReact()" (click)="toggleReaction(m, g.emoji)"
                                        [title]="g.mine ? 'You reacted. Click to remove.' : 'React with ' + g.emoji">
                                    <span class="msg__reaction-emoji">{{ g.emoji }}</span>
                                    <span class="msg__reaction-count">{{ g.count }}</span>
                                </button>
                            }
                        </div>
                    }
                    @if (!inThread && m.replyCount) {
                        <button type="button" class="msg__threadcount msg__threadcount--own" (click)="openThread(m)">
                            <i class="bi bi-chat-left-text"></i> {{ m.replyCount }} {{ m.replyCount === 1 ? 'reply' : 'replies' }}
                        </button>
                    }
                    <!-- The bar floats at the line's top right while it is hovered or focused, so a message is as tall as
                         its content. -->
                    <div class="msg__threadbar">
                        @if (!inThread) {
                            <button type="button" class="msg__threadreply cms-btn cms-btn-ghost" data-bar="reply" (click)="openThread(m)" title="Reply in thread" aria-label="Reply in thread">
                                <i class="bi bi-reply"></i><span class="msg__bar-label" aria-hidden="true">Reply</span>
                            </button>
                        }
                        <!-- The bar, in one order across the hosts: Reply, React, Pin. -->
                        @if (canReact()) {
                            <div class="msg__react-wrap">
                                <button type="button" class="msg__threadreply cms-btn cms-btn-ghost" data-bar="react" (click)="toggleReactionPicker(m, !!inThread)" title="Add reaction" aria-label="Add reaction">
                                    <i class="bi bi-emoji-smile"></i><span class="msg__bar-label" aria-hidden="true">React</span>
                                </button>
                                <!-- The quick-react bar floats in the overlay layer against this message's line, their
                                     end edges aligned, above it first: in rows the line spans the pane, so the bar opens
                                     leftward from the pane's end and stays inside it wherever the pane is as wide as the bar;
                                     the thread panel's scrolling body never clips it. Only the copy it was opened on shows it. -->
                                <ng-template cdkConnectedOverlay (detach)="onReactionPickerDetach(m, !!inThread)"
                                             [cdkConnectedOverlayOrigin]="reactAnchor"
                                             [cdkConnectedOverlayOpen]="reactionPickerOpenOn(m, !!inThread)"
                                             [cdkConnectedOverlayPositions]="aboveEndPositions"
                                             [cdkConnectedOverlayScrollStrategy]="reposition"
                                             [cdkConnectedOverlayPush]="true">
                                    <div class="msg__react-palette">
                                        @for (e of reactionPalette; track e) {
                                            <button type="button" class="msg__react-opt cms-btn cms-btn-ghost" (click)="pickReaction(m, e)" [title]="'React with ' + e">{{ e }}</button>
                                        }
                                    </div>
                                </ng-template>
                            </div>
                        }
                        @if (canPin()) {
                            @if (m.pinnedAt) {
                                <button type="button" class="msg__threadreply cms-btn cms-btn-ghost" data-bar="pin" (click)="togglePin(m)" title="Unpin" aria-label="Unpin">
                                    <i class="bi bi-pin-angle"></i><span class="msg__bar-label" aria-hidden="true">Unpin</span>
                                </button>
                            } @else {
                                <button type="button" class="msg__threadreply cms-btn cms-btn-ghost" data-bar="pin" (click)="togglePin(m)" title="Pin message" aria-label="Pin message">
                                    <i class="bi bi-pin-angle"></i><span class="msg__bar-label" aria-hidden="true">Pin</span>
                                </button>
                            }
                        }
                        @if (canReact()) {
                            <button type="button" class="msg__threadreply cms-btn cms-btn-ghost" data-bar="more" (click)="openMessageMore($event, m)" title="More actions" aria-label="More actions">
                                <i class="bi bi-three-dots"></i><span class="msg__bar-label" aria-hidden="true">More</span>
                            </button>
                        }
                    </div>
                    </div>
                </div>
            } @else {
                <div class="msg__sys">
                    @if (callOf(m); as call) {
                        <span><i class="bi {{ iconOf(call) }} msg__call-icon" [class.msg__call-icon--wrong]="wentWrong(call)" aria-hidden="true"></i> {{ callLineOf(call, m.createdAt) }}</span>
                    } @else {
                        <span>{{ eventLineOf(m) }}</span>
                    }
                    @if (rtcRecordingCallId(m); as rcid) {
                        <button type="button" class="msg__sys-dl" (click)="downloadRtcRecording(rcid)" title="Download the call recording">
                            <i class="bi bi-download"></i> Download recording
                        </button>
                    }
                </div>
            }
        </ng-template>
        <ng-template cdkConnectedOverlay
                     [cdkConnectedOverlayOrigin]="selectionOrigin()"
                     [cdkConnectedOverlayOpen]="selectedQuote() !== null && !coarsePointer"
                     [cdkConnectedOverlayPositions]="aboveEndPositions"
                     [cdkConnectedOverlayScrollStrategy]="reposition"
                     [cdkConnectedOverlayPush]="true">
            <button type="button" class="msg__sel-quote cms-btn cms-btn-sm" data-test="chat-quote-selection"
                    (mousedown)="$event.preventDefault()" (click)="quoteSelection()">
                <i class="bi bi-quote" aria-hidden="true"></i> Quote
            </button>
        </ng-template>
    `,
    styles: [`
        app-messages-page { display: flex; flex-direction: column; height: 100%; min-height: 0; }
        .msg { display: flex; flex: 1 1 auto; min-height: 0; background: var(--cms-surface, #fff); }
        .msg__list { flex: 0 0 280px; display: flex; flex-direction: column; min-height: 0; }
        .msg__list-head { display: flex; align-items: center; gap: var(--cms-space-2); flex: 0 0 auto; box-sizing: border-box; height: var(--cms-pane-header-height); padding: 0 .75rem 0 1rem; border-bottom: 1px solid var(--cms-border, #e5e7eb); }
        .msg__title { margin: 0; font-size: 1rem; font-weight: 600; }
        .msg__list-label { flex: 1 1 auto; min-width: 0; margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--cms-font-size-title-sm); font-weight: var(--cms-font-weight-semibold); color: var(--cms-text); }
        .msg__thread-presence { flex: 0 0 auto; font-size: .72rem; font-weight: 600; padding: .05rem .45rem; border-radius: 999px; background: var(--cms-canvas, #f3f4f6); }
        /* The composer placeholder and the "older messages" hint stay TEXT:
           they sit inline above a list that is already on screen, where a
           40px spinner would push the conversation around. A loader replaces
           a placeholder that owns the whole pane, not one that shares it. */
        .msg__loading { display: flex; align-items: center; justify-content: center; padding: 24px 0; }
        .msg__newmode { display: flex; gap: .25rem; margin-bottom: .5rem; }
        .msg__newmode-btn { flex: 1 1 0; border: 1px solid var(--cms-btn-border, #868c96); background: var(--cms-surface); color: var(--cms-text-secondary, #525a66); border-radius: var(--cms-radius, 6px); padding: .3rem; font: inherit; font-size: .82rem; cursor: pointer; }
        .msg__newmode-btn--on { background: var(--cms-selected-light); color: var(--cms-selected-text); border-color: var(--cms-selected); font-weight: 500; }
        .msg__newhint { margin: .4rem 0 .1rem; font-size: .75rem; color: var(--cms-text-muted, #4b5563); }
        .msg__channels { border-bottom: 1px solid var(--cms-border, #e5e7eb); }
        .msg__channels-head { display: flex; align-items: center; justify-content: space-between; padding: .55rem 1rem; font-size: .8rem; font-weight: 600; color: var(--cms-text-secondary, #525a66); background: var(--cms-canvas, #f3f4f6); }
        .msg__channels-refresh { border: 0; background: transparent; color: var(--cms-text-secondary, #525a66); cursor: pointer; padding: .1rem .3rem; font-size: .9rem; }
        .msg__channels-list { list-style: none; margin: 0; padding: 0; max-height: 320px; overflow-y: auto; }
        .msg__channel { display: flex; align-items: center; gap: .5rem; padding: .5rem 1rem; border-bottom: 1px solid var(--cms-border-light, #f0f2f5); }
        .msg__channel-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: .88rem; }
        .msg__channel-join { border: 0; background: var(--cms-primary, #2563eb); color: var(--cms-text-inverse); border-radius: var(--cms-radius, 6px); padding: .25rem .6rem; font: inherit; font-size: .78rem; cursor: pointer; flex-shrink: 0; }
        .msg__channel-open { border: 1px solid var(--cms-btn-border, #868c96); background: var(--cms-surface); color: var(--cms-text-secondary, #525a66); border-radius: var(--cms-radius, 6px); padding: .25rem .6rem; font: inherit; font-size: .78rem; cursor: pointer; flex-shrink: 0; }
        .msg__picker { padding: .6rem 1rem; border-bottom: 1px solid var(--cms-border, #e5e7eb); }
        /* "Message yourself" quick-action at the top of the New composer. */
        .msg__selfnotes { display: flex; align-items: center; gap: .5rem; width: 100%; margin-bottom: .5rem; padding: .45rem .6rem; border: 1px solid var(--cms-border, #e5e7eb); border-radius: var(--cms-radius-md, 8px); background: var(--cms-canvas, #f3f4f6); color: var(--cms-text, #111827); font: inherit; font-size: .85rem; font-weight: 500; cursor: pointer; }
        .msg__selfnotes:hover { background: var(--cms-hover, #f3f4f6); border-color: var(--cms-primary, #2563eb); }
        .msg__selfnotes:disabled { opacity: .6; cursor: default; }
        .msg__selfnotes i { color: var(--cms-primary, #2563eb); }
        .msg__chips { display: flex; flex-wrap: wrap; gap: .35rem; margin-top: .5rem; }
        .msg__chip { display: inline-flex; align-items: center; gap: .3rem; max-width: 100%; padding: .15rem .3rem .15rem .55rem; border-radius: 999px; background: var(--cms-border-light, #f0f2f5); color: var(--cms-text, #111827); font-size: .8rem; }
        .msg__chip-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 12rem; }
        .msg__chip-x { display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; border: 0; border-radius: 999px; background: transparent; color: var(--cms-text-secondary, #525a66); font-size: 1rem; line-height: 1; cursor: pointer; padding: 0; }
        .msg__chip-x:hover { background: var(--cms-surface-hover); color: var(--cms-text, #111827); }
        .msg__group-title { display: block; width: 100%; margin-top: .5rem; padding: .35rem .6rem; border: 1px solid var(--cms-btn-border, #868c96); border-radius: var(--cms-radius, 6px); font: inherit; font-size: .85rem; }
        .msg__start { margin-top: .55rem; width: 100%; border: 0; background: var(--cms-primary, #2563eb); color: var(--cms-text-inverse); border-radius: var(--cms-radius, 6px); padding: .4rem .7rem; font: inherit; font-size: .85rem; font-weight: 500; cursor: pointer; }
        .msg__start:disabled { opacity: .6; cursor: default; }
        /* Self set-status control under the list header. */
        .msg__status { position: relative; }
        .msg__status-btn { display: inline-flex; align-items: center; gap: .4rem; border: 1px solid var(--cms-border, #e5e7eb); background: transparent; cursor: pointer; font: inherit; font-size: .8rem; color: var(--cms-text, #111827); padding: .3rem .6rem; border-radius: var(--cms-radius, 6px); }
        .msg__status-btn:hover { background: var(--cms-hover, #f3f4f6); }
        .msg__status-dot { width: 9px; height: 9px; border-radius: 50%; flex: 0 0 auto; display: inline-block; }
        .msg__status-label { font-weight: 500; }
        .msg__status-caret { font-size: .65rem; opacity: .6; }
        .msg__status-backdrop { position: fixed; inset: 0; z-index: 20; }
        .msg__status-menu { min-width: 170px; background: var(--cms-surface); border: 1px solid var(--cms-border, #e5e7eb); border-radius: var(--cms-radius-md, 8px); box-shadow: var(--cms-shadow-lg, 0 8px 24px rgba(0,0,0,.12)); padding: 4px; }
        .msg__status-item { display: flex; align-items: center; gap: .55rem; width: 100%; text-align: left; border: 0; background: transparent; cursor: pointer; font: inherit; font-size: .82rem; padding: .4rem .5rem; border-radius: var(--cms-radius, 6px); color: var(--cms-text, #111827); }
        .msg__status-item:hover { background: var(--cms-hover, #f3f4f6); }
        .msg__status-item--on { font-weight: 600; }
        .msg__status-sep { height: 1px; background: var(--cms-border-light, #f0f2f5); margin: 4px 2px; }
        .msg__status-away { display: flex; align-items: center; justify-content: space-between; gap: .5rem; padding: .35rem .5rem .2rem; font-size: .78rem; color: var(--cms-text-secondary, #525a66); }
        .msg__status-away-sel { font: inherit; font-size: .78rem; padding: .15rem .3rem; border: 1px solid var(--cms-border, #e5e7eb); border-radius: var(--cms-radius, 6px); background: var(--cms-surface); color: var(--cms-text, #111827); cursor: pointer; }
        .msg__search { display: flex; align-items: center; gap: .4rem; flex: 1 1 auto; min-width: 0; padding: .3rem .55rem; border: 1px solid var(--cms-border, #e5e7eb); border-radius: var(--cms-radius-md, 8px); background: var(--cms-canvas, #f3f4f6); }
        .msg__search-row { display: flex; align-items: center; gap: var(--cms-space-2); margin: .5rem .75rem; }
        .msg__header-feed { display: none; }
        .msg__search-icon { font-size: .8rem; color: var(--cms-text-secondary, #525a66); flex: 0 0 auto; }
        .msg__search-input { flex: 1 1 auto; min-width: 0; border: 0; background: transparent; font: inherit; font-size: .85rem; color: var(--cms-text, #111827); }
        .msg__search-input:focus { outline: none; /* ring: its box, .msg__search.cms-field-box */ }
        .msg__search-clear { flex: 0 0 auto; border: 0; background: transparent; color: var(--cms-text-secondary, #525a66); cursor: pointer; font-size: 1rem; line-height: 1; padding: 0 .2rem; }
        .msg__search-clear:hover { color: var(--cms-text, #111827); }
        .msg__rows { list-style: none; margin: 0; padding: 0; overflow-y: auto; flex: 1 1 auto; }
        .msg__row { display: flex; align-items: center; gap: .6rem; width: 100%; text-align: left; border: 0; background: transparent; padding: .55rem 1rem; font: inherit; cursor: pointer; border-bottom: 1px solid var(--cms-border-light, #f0f2f5); color: var(--cms-text, #111827); }
        .msg__row:hover { background: var(--cms-hover, #f3f4f6); }
        .msg__row--active { background: var(--cms-selected-light); }
        /* Two-line row body: name + time on top, message preview + unread badge below. */
        .msg__row-body { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: .15rem; }
        .msg__row-top { display: flex; align-items: baseline; gap: .4rem; }
        .msg__row-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
        .msg__row--active .msg__row-name { font-weight: 600; }
        .msg__row-time { flex: 0 0 auto; font-size: .7rem; color: var(--cms-text-secondary, #525a66); font-weight: 400; }
        .msg__row-bottom { display: flex; align-items: center; gap: .4rem; }
        .msg__row-preview { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: .78rem; color: var(--cms-text-secondary, #525a66); }
        /* Unread conversation: strengthen the name + preview so it pops in the list. */
        .msg__row--unread .msg__row-name { font-weight: 700; }
        .msg__row-preview--typing { color: var(--cms-text-secondary); font-style: italic; }
        .msg__row--unread .msg__row-preview { color: var(--cms-text, #111827); font-weight: 500; }
        /* Muted conversation: dim the row + a small bell-slash marker. */
        .msg__row--muted { opacity: .62; }
        .msg__row-mute { flex: 0 0 auto; font-size: .72rem; color: var(--cms-text-secondary, #525a66); }
        /* Unread count badge on a conversation row. */
        .msg__badge { flex: 0 0 auto; min-width: 18px; height: 18px; padding: 0 5px; display: inline-flex; align-items: center; justify-content: center; border-radius: 9px; background: var(--cms-primary, #2563eb); color: var(--cms-text-inverse); font-size: .68rem; font-weight: 700; line-height: 1; }
        .msg__hint { padding: 1rem; color: var(--cms-text-secondary, #525a66); font-size: .85rem; }
        /* Inbox "Load more" — a footer under the scrolling row list, so it
           stays reachable while the rows above it scroll. */
        .msg__more { flex: 0 0 auto; width: 100%; border: 0; border-top: 1px solid var(--cms-border-light, #f0f2f5); background: transparent; padding: .5rem 1rem; font: inherit; font-size: .78rem; color: var(--cms-text-secondary, #525a66); cursor: pointer; }
        .msg__more:hover:not(:disabled) { background: var(--cms-hover, #f3f4f6); color: var(--cms-text, #111827); }
        .msg__more:disabled { cursor: default; opacity: .7; }
        .msg__thread { flex: 1 1 auto; display: flex; flex-direction: column; min-width: 0; min-height: 0; }
        /* The back action: the header's first button, a touch target, at the header's start. */
        .msg__phone-back { display: inline-flex; flex: 0 0 auto; min-height: var(--cms-touch-target-min); margin-left: -.5rem; padding: 0 .5rem; color: var(--cms-text); }
        .msg__thread { container: msgthread / inline-size; }
        /* Too narrow for its label beside the conversation's name and actions: its icon stays, its name is its label. */
        @container msgthread (max-width: 360px) { .msg__phone-back-label { display: none; } }
        /* One pane at a time (a phone): the list; the conversation once one is open; its thread over it once that is
           open. The pane shown fills the page over the width a splitter wrote on it inline. */
        .msg--one > .msg__list, .msg--one > .msg__thread, .msg--one > .msg__tp, .msg--one > cms-pane-splitter { display: none; }
        .msg--one:not(.msg--reading) > .msg__list { display: flex; width: 100% !important; flex: 1 1 auto !important; }
        .msg--one.msg--reading:not(.msg--side) > .msg__thread { display: flex; }
        .msg--one.msg--reading.msg--side > .msg__tp { display: flex; width: 100% !important; flex: 1 1 auto !important; }
        /* - Threads T2: per-message thread affordances + the thread side-panel - */
        .msg__threadbar { display: flex; align-items: center; gap: .4rem; margin-top: .3rem; }
        .msg__threadcount { display: inline-flex; align-items: center; gap: .3rem; border: 0; background: transparent; cursor: pointer; font: inherit; font-size: .72rem; font-weight: 600; color: var(--cms-primary, #2563eb); padding: 0; }
        .msg__threadcount:hover { text-decoration: underline; }
        /* Reactions: per-emoji chips below the bubble + a quick-react palette. */
        .msg__reactions { display: flex; flex-wrap: wrap; gap: .25rem; margin-top: .3rem; }
        .msg__reaction { display: inline-flex; align-items: center; gap: .2rem; border: 1px solid var(--cms-border, #e5e7eb); background: var(--cms-canvas, #f3f4f6); border-radius: 999px; padding: .05rem .4rem; cursor: pointer; font: inherit; font-size: .74rem; line-height: 1.4; transition: background .12s ease, border-color .12s ease; }
        .msg__reaction:hover:not(:disabled) { border-color: var(--cms-primary, #2563eb); }
        .msg__reaction:disabled { cursor: default; }
        .msg__reaction--mine { border-color: var(--cms-primary, #2563eb); background: var(--cms-border-light, #f0f2f5); color: var(--cms-primary, #2563eb); font-weight: 600; }
        .msg__reaction-count { font-variant-numeric: tabular-nums; }
        .msg__react-wrap { display: inline-flex; }
        /* The quick-react bar, in the overlay layer: hung from the end of its message's line
           so it grows leftward, never past the stream's right edge. */
        .msg__react-palette { display: flex; gap: 2px; padding: 2px; background: var(--cms-surface); border: 1px solid var(--cms-border, #e5e7eb); border-radius: var(--cms-radius-md, 8px); box-shadow: var(--cms-shadow-md, 0 4px 12px rgba(0,0,0,.10)); }
        /* The panel — a 3rd flex column beside the main thread. */
        .msg__tp { flex: 0 0 340px; display: flex; flex-direction: column; min-height: 0; background: var(--cms-canvas, #f3f4f6); }
        .msg__tp-head { display: flex; align-items: center; justify-content: space-between; padding: .7rem 1rem; border-bottom: 1px solid var(--cms-border, #e5e7eb); font-weight: 600; flex-shrink: 0; background: var(--cms-surface); }
        .msg__tp-title { display: inline-flex; align-items: center; gap: .4rem; font-size: .9rem; }
        .msg__tp-close { border: 0; background: transparent; cursor: pointer; font-size: 1.3rem; line-height: 1; color: var(--cms-text-secondary, #525a66); padding: 0 .2rem; }
        .msg__tp-body { flex: 1 1 auto; overflow-y: auto; padding: 2.25rem 1rem .7rem; display: flex; flex-direction: column; gap: .5rem; }
        .msg__tp-empty { color: var(--cms-text-secondary, #525a66); font-size: .8rem; font-style: italic; margin: .2rem 0; }
        .msg__tp-composer { flex-shrink: 0; display: flex; align-items: flex-end; gap: .4rem; padding: .6rem .8rem; border-top: 1px solid var(--cms-border, #e5e7eb); background: var(--cms-surface); }
        .msg__tp-input { flex: 1 1 auto; resize: none; field-sizing: content; border: 1px solid var(--cms-border-input); border-radius: var(--cms-radius-lg, 10px); padding: .5rem .7rem; font: inherit; font-size: .85rem; min-height: 38px; max-height: 140px; }
        @supports not (field-sizing: content) { .msg__tp-input { height: 4.5em; } }
        .msg__tp-send { flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; width: 38px; height: 38px; border: 0; border-radius: var(--cms-radius-lg, 10px); background: var(--cms-primary, #2563eb); color: var(--cms-text-inverse); cursor: pointer; font-size: 1rem; }
        .msg__tp-send:disabled { background: var(--cms-text-muted); cursor: default; }
        /* Error strip on the palette's own danger pair. The text was #b91c1c and
           --cms-danger-text is #991b1b, so it darkens a shade; that is the point,
           since it now follows a theme instead of pinning one snapshot of it. */
        .msg__err { margin: 0; padding: .5rem 1rem; background: var(--cms-danger-light); color: var(--cms-danger-text); font-size: .82rem; cursor: pointer; }
        .msg__empty { flex: 1 1 auto; display: flex; align-items: center; justify-content: center; color: var(--cms-text-secondary, #525a66); }
        .msg__thread-head { display: flex; align-items: center; gap: .6rem; padding: .7rem 1.1rem; border-bottom: 1px solid var(--cms-border, #e5e7eb); font-weight: 600; flex-shrink: 0; }
        .msg__thread-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1 1 auto; min-width: 0; }
        /* Audio / video call actions in the thread header. These carried NO
           rule at all: the class was in the markup and nothing matched it, so both
           rendered with the BROWSER'S default button chrome — an outset border,
           #f0f0f0, black text, square corners — which matched nothing else in the
           admin and, being the UA's hard-coded colours rather than tokens, stayed
           light-grey-on-black in dark mode. Same vocabulary as the members button
           below, sized square because they are icon-only. */
        .msg__call-btn { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; width: 30px; height: 30px; border: 1px solid var(--cms-btn-border, #868c96); background: var(--cms-surface); color: var(--cms-text-secondary, #525a66); border-radius: var(--cms-radius, 6px); font: inherit; font-size: .9rem; cursor: pointer; transition: border-color .12s ease, color .12s ease; }
        .msg__call-btn:hover:not(:disabled) { border-color: var(--cms-btn-hover-border, #6b7280); color: var(--cms-text, #111827); }
        .msg__call-btn:disabled { opacity: .5; cursor: default; }
        .msg__members-btn { display: inline-flex; align-items: center; gap: .3rem; border: 1px solid var(--cms-btn-border, #868c96); background: var(--cms-surface); color: var(--cms-text-secondary, #525a66); border-radius: var(--cms-radius, 6px); padding: .2rem .5rem; font: inherit; font-size: .8rem; font-weight: 500; cursor: pointer; flex-shrink: 0; }
        .msg__members-btn:hover { border-color: var(--cms-btn-hover-border, #6b7280); }
        .msg__members-btn--on { background: var(--cms-selected-light); color: var(--cms-selected-text); border-color: var(--cms-selected); }
        .msg__members { padding: .7rem 1.1rem; border-bottom: 1px solid var(--cms-border, #e5e7eb); background: var(--cms-surface); flex-shrink: 0; }
        .msg__members-list { list-style: none; margin: 0 0 .5rem; padding: 0; display: flex; flex-direction: column; gap: .1rem; max-height: 220px; overflow-y: auto; }
        .msg__member { display: flex; align-items: center; gap: .5rem; padding: .25rem .1rem; }
        .msg__member-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: .85rem; }
        .msg__member-role { font-size: .65rem; text-transform: uppercase; letter-spacing: .04em; color: var(--cms-text-muted, #4b5563); background: var(--cms-border-light, #f0f2f5); border-radius: 999px; padding: .05rem .4rem; }
        .msg__member-x { display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; border: 0; border-radius: 999px; background: transparent; color: var(--cms-text-secondary, #525a66); font-size: 1.1rem; line-height: 1; cursor: pointer; padding: 0; flex-shrink: 0; }
        .msg__member-x:hover { background: rgba(220,38,38,.1); color: var(--cms-danger); }
        .msg__members-add { display: flex; flex-direction: column; gap: .4rem; }
        .msg__members-share { display: flex; align-items: center; gap: .4rem; font-size: .78rem; color: var(--cms-text-secondary, #525a66); cursor: pointer; user-select: none; }
        .msg__members-share input { margin: 0; cursor: pointer; }
        .msg__leave { width: 100%; border: 1px solid var(--cms-btn-border, #868c96); background: var(--cms-surface); color: var(--cms-danger); border-radius: var(--cms-radius, 6px); padding: .4rem; font: inherit; font-size: .85rem; cursor: pointer; }
        .msg__leave:hover { background: rgba(220,38,38,.06); border-color: var(--cms-danger); }
        /* Membership semantics: an excluded (read-only) row + its banner. */
        .msg__row--readonly { opacity: .72; }
        .msg__readonly { display: flex; align-items: center; gap: .5rem; margin: .4rem .8rem .8rem; padding: .55rem .7rem; border: 1px solid var(--cms-border, #e5e7eb); border-radius: var(--cms-radius-md, 8px); background: var(--cms-canvas, #f3f4f6); color: var(--cms-text-secondary, #525a66); font-size: .82rem; }
        .msg__readonly i { flex: 0 0 auto; }
        .msg__failed { align-self: flex-end; max-width: 70%; margin: .4rem 1.1rem .6rem auto; padding: .5rem .7rem; border: 1px solid var(--cms-danger-subtle-border); border-radius: var(--cms-radius-md, 8px); background: var(--cms-surface); }
        .msg__failed-text { margin: 0; font-size: .875rem; color: var(--cms-text); white-space: pre-wrap; overflow-wrap: break-word; }
        .msg__failed-why { margin: .3rem 0 0; font-size: .8rem; color: var(--cms-danger-text); }
        .msg__failed-actions { display: flex; gap: .4rem; margin-top: .4rem; justify-content: flex-end; }
        .msg__closed { flex-shrink: 0; margin: 0; padding: .75rem 1.1rem; border-top: 1px solid var(--cms-border, #e5e7eb); color: var(--cms-text-secondary); font-size: .875rem; background: var(--cms-surface); }
        /* Conversation-row context menu. */
        /* 'overflow-x: hidden' is explicit: a bare 'overflow-y: auto' computes the
           x-axis to 'auto' (CSS: one non-visible axis forces the other from
           'visible' to 'auto'), so any stray horizontal overflow — a wide embed, a
           long unbreakable token, an absolutely-positioned popover on the edge —
           would silently give the whole stream a horizontal scrollbar. */
        .msg__scroll { flex: 1 1 auto; overflow-x: hidden; overflow-y: auto; padding: 1rem 1.1rem; display: flex; flex-direction: column; gap: .4rem; background: var(--cms-canvas, #f3f4f6); }
        /* Rows read on the plain surface; bubbles keep the canvas behind them. */
        .msg__scroll--rows { background: var(--cms-surface); }
        /* Pinned-messages bar (pinning) — a collapsible strip above the timeline
         * holding the conversation's curated pins, most-recently-pinned first. */
        .msg__pins { flex: 0 0 auto; border-bottom: 1px solid var(--cms-border, #e5e7eb); background: var(--cms-canvas, #f3f4f6); }
        .msg__pins-head { display: flex; align-items: center; gap: .4rem; width: 100%; border: 0; background: transparent; padding: .45rem 1rem; font: inherit; font-size: .82rem; font-weight: 600; color: var(--cms-text-secondary, #525a66); cursor: pointer; }
        .msg__pins-head i:first-child { color: var(--cms-primary, #2563eb); }
        .msg__pins-head span { flex: 1 1 auto; text-align: left; }
        .msg__pins-list { list-style: none; margin: 0; padding: 0 0 .3rem; max-height: 30vh; overflow-y: auto; }
        .msg__pin { display: flex; align-items: center; gap: .3rem; padding: 0 .6rem 0 1rem; }
        .msg__pin-jump { flex: 1 1 auto; min-width: 0; display: flex; align-items: center; border: 0; background: transparent; padding: .3rem .4rem; font: inherit; font-size: .82rem; color: var(--cms-text, #111827); cursor: pointer; text-align: left; border-radius: var(--cms-radius, 6px); }
        .msg__pin-jump:hover { background: var(--cms-hover, #f3f4f6); }
        .msg__pin-snippet { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .msg__pin-x { flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; border: 0; border-radius: 999px; background: transparent; color: var(--cms-text-secondary, #525a66); font-size: 1.05rem; line-height: 1; cursor: pointer; padding: 0; }
        .msg__pin-x:hover { background: var(--cms-surface-hover); color: var(--cms-text, #111827); }
        /* Pin marker on a pinned bubble's meta line + a brief highlight when
         * jumped-to from the pinned bar. */
        .msg__pinmark { font-size: .72rem; color: var(--cms-primary, #2563eb); }
        @keyframes msgPinFlash { 0%, 100% { background: transparent; } 25% { background: rgba(37,99,235,.16); } }
        .msg__line--flash .msg__bubble { animation: msgPinFlash 1.4s ease; }
        /* Each text message is a line = [avatar] + bubble; the line owns the
         * left/right alignment so the avatar tucks under the bubble's bottom
         * edge (incoming only — own messages need no avatar). */
        .msg__line { display: flex; align-items: flex-end; gap: .4rem; max-width: 78%; align-self: flex-start; }
        .msg__line--me { align-self: flex-end; }
        /* Consecutive messages from the same sender group together: the repeat
           avatar collapses to a spacer (keeps bubble alignment) and the gap
           tightens so a run reads as one block. */
        .msg__line--grouped { margin-top: -.25rem; }
        .msg__avatar-spacer { flex: 0 0 auto; width: 24px; }
        /* A visitor conversation's agent bubble: the light accent tint, dark text. */
        .msg__bubble.msg__bubble--me { background: var(--cms-accent-light); color: var(--cms-text); border-color: transparent; border-bottom-left-radius: var(--cms-radius-card, 12px); border-bottom-right-radius: 3px; }
        /* Flat rows: the line spans the stream; a 40px column holds the avatar, or a follow-up's time. */
        .msg__line--rows { position: relative; align-self: stretch; max-width: none; align-items: flex-start; gap: .6rem; margin: 0 -.5rem; padding: .3rem .5rem; border-radius: var(--cms-radius); }
        .msg__line--rows.msg__line--grouped { margin-top: -.45rem; padding-top: .1rem; }
        .msg__line--rows:hover, .msg__line--rows:focus-within, .msg__line--barred { background: var(--cms-border-light); }
        .msg__line--rows > app-user-avatar { flex: 0 0 auto; }
        .msg__gutter-time { flex: 0 0 40px; width: 40px; padding-top: .2rem; text-align: right; font-size: .66rem; line-height: 1.2; color: var(--cms-text-secondary); font-variant-numeric: tabular-nums; visibility: hidden; }
        .msg__line--rows:hover .msg__gutter-time, .msg__line--rows:focus-within .msg__gutter-time { visibility: visible; }
        .msg__bubble.msg__bubble--row { flex: 1 1 auto; background: transparent; border: 0; border-radius: 0; padding: 0 3rem 0 0; }
        .msg__bubble--row.msg__bubble--mentionsme { box-shadow: inset 3px 0 0 var(--cms-primary); padding-left: .5rem; }
        .msg__head { display: flex; align-items: baseline; gap: .5rem; margin-bottom: .05rem; }
        .msg__head-name { font-weight: 600; font-size: .88rem; color: var(--cms-text); }
        .msg__head-time { font-size: .7rem; color: var(--cms-text-secondary); }
        .msg__bubble--row .msg__meta { position: absolute; top: .4rem; right: .5rem; margin: 0; }
        .msg__threadcount.msg__threadcount--own { display: flex; width: fit-content; margin-top: .25rem; }
        /* The row's bar: at its top right, inside the pane, shown while the row is hovered or focused, or its
           quick-react bar is open. Its buttons are always visible within it. */
        .msg__line { position: relative; }
        /* The bar: the kit's buttons, standing on the line's top edge, over the gap above it and never over the
           message's own text (a follow-up's text starts right at that edge). */
        .msg__threadbar.msg__threadbar { position: absolute; top: 1px; right: .5rem; transform: translateY(-100%); z-index: 1; margin: 0; padding: 2px; gap: 2px; background: var(--cms-surface); border: 1px solid var(--cms-border); border-radius: var(--cms-radius-md); box-shadow: var(--cms-shadow-md); visibility: hidden; }
        /* No room above the line in its pane (the first row under the header): the bar drops inside its top edge. */
        .msg__line[data-bar-inside] > .msg__bubble .msg__threadbar.msg__threadbar { top: 2px; transform: none; }
        /* As the pane narrows the labels go one at a time, the first first, as a header's actions do; the icons stay.
           A label goes to no width rather than out, so its line keeps the button's height; the gap before it goes too. */
        .msg__scroll, .msg__tp-body { container: msgpane / inline-size; }
        @container msgpane (max-width: 550px) { .msg__threadbar [data-bar="reply"] .msg__bar-label { max-width: 0; overflow: hidden; margin-left: -6px; } }
        @container msgpane (max-width: 480px) { .msg__threadbar [data-bar="react"] .msg__bar-label { max-width: 0; overflow: hidden; margin-left: -6px; } }
        @container msgpane (max-width: 410px) { .msg__threadbar [data-bar="pin"] .msg__bar-label { max-width: 0; overflow: hidden; margin-left: -6px; } }
        @container msgpane (max-width: 345px) { .msg__threadbar [data-bar="more"] .msg__bar-label { max-width: 0; overflow: hidden; margin-left: -6px; } }
        .msg__threadbar:empty { display: none; }
        .msg__line:hover .msg__threadbar, .msg__line:focus-within .msg__threadbar, .msg__line--barred .msg__threadbar { visibility: visible; }
        /* Sender name above an incoming bubble in a group/channel (first of a run). */
        .msg__sender { display: block; margin-bottom: .12rem; font-size: .7rem; font-weight: 600; line-height: 1.2; color: var(--cms-text-secondary, #525a66); }
        .msg__bubble { max-width: 100%; min-width: 0; background: var(--cms-surface); border: 1px solid var(--cms-border, #e5e7eb); border-radius: var(--cms-radius-card, 12px); border-bottom-left-radius: 3px; padding: .45rem .7rem; font-size: .9rem; line-height: 1.4; word-wrap: break-word; }
        /* A message that @-mentions YOU. The class binding was live and
           mentionsMe() worked, but NOTHING matched the class — so the one message
           in a busy thread that needs to stand out looked exactly like every other
           one. Same accent as the inline mention token. */
        .msg__bubble--mentionsme { border-color: var(--cms-primary, #2563eb); box-shadow: inset 3px 0 0 var(--cms-primary, #2563eb); }
        /* On your OWN bubble the accent would be primary-on-primary; keep the
           marker legible by inverting it, as the mention token itself does. */
        .msg__body { white-space: pre-wrap; }
        .msg__body--html { white-space: normal; }
        /* The body's paragraphs: .cms-message-body in styles.scss. */
        .msg__body a { color: inherit; text-decoration: underline; }
        .msg__sys { align-self: center; display: inline-flex; align-items: center; gap: .5rem; color: var(--cms-text-secondary, #525a66); font-size: .78rem; font-style: italic; }
        .msg__call-icon { font-style: normal; }
        .msg__call-icon--wrong { color: var(--cms-danger-text, #991b1b); }
        .msg__sys-dl { display: inline-flex; align-items: center; gap: .3rem; border: 1px solid var(--cms-btn-border, #868c96); background: var(--cms-surface); color: var(--cms-primary, #2563eb); border-radius: var(--cms-radius, 6px); padding: .15rem .5rem; font: inherit; font-size: .78rem; font-style: normal; cursor: pointer; }
        .msg__sys-dl:hover { background: var(--cms-border-light, #f0f2f5); border-color: var(--cms-primary, #2563eb); }
        /* Per-day separator chip — one date pill above each day's run of
         * messages (Today / Yesterday / a formatted date), so the bubbles only
         * need to carry the time. */
        .msg__daysep { align-self: center; margin: .5rem 0 .25rem; padding: .16rem .7rem; font-size: .7rem; font-weight: 600; color: var(--cms-text-secondary, #525a66); background: var(--cms-surface); border: 1px solid var(--cms-border, #e5e7eb); border-radius: 999px; }
        /* In-bubble meta line: the message time + (own messages) the
         * sent/read tick, grouped bottom-right WhatsApp-style. "Read" is the
         * tinted double-check; "Sent" the single check. */
        .msg__meta { display: flex; align-items: center; justify-content: flex-end; gap: .25rem; margin-top: .15rem; font-size: .66rem; line-height: 1; color: var(--cms-text-secondary, #525a66); }
        .msg__metatime { font-variant-numeric: tabular-nums; }
        .msg__tick { font-size: .74rem; }
        .msg__tick--read { color: #0ea5e9; }
        .msg__hint--older { text-align: center; padding: .4rem; }
        /* "X is typing…" hint above the composer. */
        .msg__typing { display: flex; align-items: center; gap: .45rem; padding: .25rem 1.1rem .1rem; font-size: .78rem; color: var(--cms-text-secondary, #525a66); flex-shrink: 0; }
        .msg__typing-dots { display: inline-flex; gap: 3px; }
        .msg__typing-dots i { width: 5px; height: 5px; border-radius: 50%; background: var(--cms-text-secondary, #525a66); display: inline-block; animation: msg-typing-bounce 1.2s infinite ease-in-out both; }
        .msg__typing-dots i:nth-child(2) { animation-delay: .15s; }
        .msg__typing-dots i:nth-child(3) { animation-delay: .3s; }
        @keyframes msg-typing-bounce { 0%, 80%, 100% { transform: translateY(0); opacity: .4; } 40% { transform: translateY(-3px); opacity: 1; } }
        /* Composer: the bottom part of the conversation panel, full width, with the one line above it as its edge.
         * The editor fills the width with an action bar (emoji, attach | Send) beneath it. .msg__composer is the
         * relatively-positioned wrapper the emoji popover anchors to. */
        .msg__composer { position: relative; border-top: 1px solid var(--cms-border, #e5e7eb); flex-shrink: 0; background: var(--cms-surface); }
        .msg__composer-shell { display: flex; flex-direction: column; background: var(--cms-surface); }
        /* The rich editor now spans the full shell width (was flex:0 0 auto -> cramped). */
        .msg__editor { display: block; width: 100%; }
        .msg__composer .cms-editor { min-height: 0; border: 0; background: transparent; }
        .msg__composer .cms-editor__mount,
        .msg__composer .cms-editor__source { min-height: 46px; max-height: var(--msg-editor-h, calc(8lh + 20px)); padding: 10px 12px; font-size: .9rem; border: 0; }
        /* The input grows with what is written to eight lines on a desktop and five on a phone, then scrolls inside (the
         * grip still sets a ceiling of the person's own). */
        @media (max-width: 599.98px) {
            .msg__composer .cms-editor__mount,
            .msg__composer .cms-editor__source { max-height: var(--msg-editor-h, calc(5lh + 20px)); }
        }
        /* Drag handle straddling the composer's top border — raises/lowers the
         * editor's scroll ceiling (--msg-editor-h). Persisted to localStorage. */
        .msg__composer-grip { position: absolute; top: -4px; left: 0; right: 0; height: 9px; cursor: ns-resize; z-index: 6; touch-action: none; }
        .msg__composer-grip::before { content: ''; position: absolute; top: 4px; left: 50%; transform: translateX(-50%); width: 40px; height: 3px; border-radius: 2px; background: var(--cms-border, #e5e7eb); opacity: 0; transition: opacity .15s ease, background .15s ease; }
        .msg__composer-grip:hover::before, .msg__composer-grip--active::before { opacity: 1; background: var(--cms-primary); }
        /* Action bar beneath the editor, inside the shell. */
        .msg__composer-bar { display: flex; align-items: center; justify-content: space-between; gap: .5rem; padding: .3rem .5rem .4rem .45rem; }
        .msg__composer-tools { display: flex; align-items: center; gap: .1rem; }
        .msg__tool { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border: 0; border-radius: var(--cms-radius-md, 8px); background: transparent; color: var(--cms-text-secondary, #525a66); cursor: pointer; font-size: 1.05rem; }
        .msg__tool:hover:not(:disabled) { background: var(--cms-hover, #f3f4f6); color: var(--cms-text, #111827); }
        .msg__tool--on { background: var(--cms-selected-light); color: var(--cms-selected-text); }
        .msg__tool:disabled { opacity: .5; cursor: default; }
        /* The editor's toolbar shows only with the formatting bar open (Aa). */
        .msg__composer:not(.msg__composer--bar) .cms-editor__toolbar { display: none; }
        /* Send is an arrow inside the field, at its end; the text keeps clear of it. */
        .msg__field { position: relative; }
        .msg__field .msg__send { position: absolute; right: 8px; bottom: 7px; z-index: 2; width: 32px; height: 32px; padding: 0; justify-content: center; border-radius: 50%; }
        .msg__composer .msg__field .cms-editor__mount,
        .msg__composer .msg__field .cms-editor__source { padding-right: 48px; }
        .msg__send { display: inline-flex; align-items: center; gap: .4rem; border: 0; border-radius: var(--cms-radius-md, 8px); background: var(--cms-accent); color: var(--cms-accent-fg); padding: .4rem .85rem; font: inherit; font-size: .85rem; font-weight: 600; cursor: pointer; }
        .msg__send:hover:not(:disabled) { background: var(--cms-accent-hover); }
        .msg__send:disabled { background: var(--cms-text-muted); cursor: default; }
        /* Emoji picker popover (composer), in the overlay layer. */
        .msg__emoji-pop { width: 264px; max-height: 200px; overflow-y: auto; display: grid; grid-template-columns: repeat(8, 1fr); gap: 2px; padding: 8px; background: var(--cms-surface); border: 1px solid var(--cms-border, #e5e7eb); border-radius: var(--cms-radius-lg, 10px); box-shadow: var(--cms-shadow-lg, 0 8px 24px rgba(0,0,0,.12)); }
        .msg__emoji { border: 0; background: transparent; cursor: pointer; font-size: 1.25rem; line-height: 1; padding: 4px; border-radius: var(--cms-radius, 6px); }
        .msg__emoji:hover { background: var(--cms-hover, #f3f4f6); }
        /* @-mention typeahead popover (anchored above the composer input). */
        .msg__mention-pop--hint { padding: .5rem .6rem; }
        .msg__mention-hint { color: var(--cms-text-muted); font-size: .82rem; }
        /* The composer's suggestions, in the overlay layer at the composer's width: inset as the composer's content. */
        .msg__suggest { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; padding: 0 1.1rem; box-sizing: border-box; }
        .msg__mention-pop { min-width: 220px; max-width: 320px; max-height: 240px; overflow-y: auto; padding: .3rem; background: var(--cms-surface); border: 1px solid var(--cms-border, #e5e7eb); border-radius: var(--cms-radius-lg, 10px); box-shadow: var(--cms-shadow-lg, 0 8px 24px rgba(0,0,0,.12)); display: flex; flex-direction: column; }
        .msg__mention-opt { display: flex; align-items: center; gap: .5rem; width: 100%; border: 0; background: transparent; border-radius: var(--cms-radius, 6px); padding: .35rem .5rem; font: inherit; font-size: .85rem; color: var(--cms-text, #111827); cursor: pointer; text-align: left; }
        .msg__mention-opt--active { background: var(--cms-border-light, #f0f2f5); }
        .msg__mention-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1 1 auto; min-width: 0; }
        /* "not in chat" tag on a directory (non-member) mention candidate. */
        .msg__mention-tag { flex: 0 0 auto; font-size: .68rem; text-transform: uppercase; letter-spacing: .02em; color: var(--cms-text-muted, #4b5563); background: var(--cms-border-light, #f0f2f5); border-radius: var(--cms-radius-sm, 4px); padding: .05rem .3rem; }
        /* "Add {name} to conversation?" prompt after mentioning a non-member. */
        .msg__mention-addbar { align-self: stretch; display: flex; align-items: center; gap: .5rem; padding: .4rem .6rem; background: var(--cms-surface, #fff); border: 1px solid var(--cms-border, #e5e7eb); border-radius: var(--cms-radius-lg, 10px); box-shadow: var(--cms-shadow-lg, 0 8px 24px rgba(0,0,0,.12)); font-size: .82rem; }
        .msg__mention-addtxt { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--cms-text, #111827); }
        .msg__mention-addbtn { flex: 0 0 auto; border: 0; border-radius: var(--cms-radius, 6px); padding: .3rem .6rem; font: inherit; font-size: .8rem; font-weight: 600; color: var(--cms-text-inverse); background: var(--cms-primary, #2563eb); cursor: pointer; }
        .msg__mention-dismiss { flex: 0 0 auto; border: 0; background: transparent; color: var(--cms-text-muted, #4b5563); font-size: .9rem; line-height: 1; cursor: pointer; padding: .2rem; }
        /* An @-mention token inside a rendered message body. */
        .msg__mention { color: var(--cms-primary, #2563eb); background: var(--cms-border-light, #f0f2f5); border-radius: var(--cms-radius-sm, 4px); padding: 0 .2rem; font-weight: 600; }
        /* A #channel reference — same tint as a mention, but clickable. */
        .msg__chanref { color: var(--cms-primary, #2563eb); background: var(--cms-border-light, #f0f2f5); border-radius: var(--cms-radius-sm, 4px); padding: 0 .2rem; font-weight: 600; cursor: pointer; }
        .msg__chanref:hover { text-decoration: underline; }
        /* The leading hash in a #channel typeahead row. */
        .msg__chan-hash { flex: 0 0 auto; width: 1.4rem; text-align: center; font-weight: 700; color: var(--cms-text-muted, #4b5563); }
        /* Pending attachment chips (composer, above the input row). */
        .msg__att-media { display: block; width: min(320px, 100%); }
        .msg__files-note { margin: 0; font-size: var(--cms-font-size-meta); color: var(--cms-text-muted); }
        .msg__quote { display: flex; flex-direction: column; align-items: flex-start; gap: .1rem; max-width: 100%; margin: 0 0 .3rem; padding: .25rem .5rem; border: 0; border-inline-start: 3px solid var(--cms-border-strong); border-radius: var(--cms-radius-sm); background: var(--cms-surface-muted); color: var(--cms-text); font: inherit; font-size: var(--cms-font-size-meta); text-align: start; cursor: pointer; }
        .msg__quote:disabled { cursor: default; }
        .msg__quote-who { font-weight: var(--cms-font-weight-semibold); }
        .msg__quote-text { overflow: hidden; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; white-space: pre-wrap; }
        .msg__quote--gone .msg__quote-text { color: var(--cms-text-muted); font-style: italic; }
        .msg__quote-edited { color: var(--cms-text-muted); }
        .msg__quoting { display: flex; align-items: flex-start; gap: .5rem; margin: 0 1.1rem .4rem; padding: .35rem .5rem; border-inline-start: 3px solid var(--cms-border-strong); border-radius: var(--cms-radius-sm); background: var(--cms-surface-muted); }
        .msg__quoting-icon { color: var(--cms-text-muted); }
        .msg__quoting-body { display: flex; flex-direction: column; flex: 1 1 auto; min-width: 0; font-size: var(--cms-font-size-meta); }
        .msg__quoting-who { font-weight: var(--cms-font-weight-semibold); }
        .msg__quoting-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .msg__quote-chip { margin: 0 1.1rem .4rem; }
        .msg__pending { display: flex; flex-direction: column; align-items: flex-start; gap: .4rem; padding: .5rem 1.1rem 0; flex-shrink: 0; background: var(--cms-surface); }
        /* Images in the input: a row of thumbnails, each with its remove cross; the name is the tile's title. */
        .msg__thumbs { display: flex; flex-wrap: wrap; gap: .4rem; }
        .msg__thumb { position: relative; width: 56px; height: 56px; border-radius: var(--cms-radius, 6px); overflow: hidden; border: 1px solid var(--cms-border); background: var(--cms-surface-muted); }
        .msg__thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
        .msg__thumb-x { position: absolute; top: 2px; right: 2px; display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; padding: 0; border: 0; border-radius: 999px; background: var(--cms-surface); color: var(--cms-text); box-shadow: 0 0 0 1px var(--cms-border); cursor: pointer; }
        .msg__thumb-x:focus-visible { outline: 2px solid var(--cms-focus-ring); outline-offset: 1px; }
        /* A file that is not an image keeps its row: name and size. */
        .msg__file { display: inline-flex; align-items: center; gap: .4rem; max-width: 100%; padding: .2rem .35rem .2rem .55rem; border-radius: var(--cms-radius, 6px); background: var(--cms-border-light, #f0f2f5); font-size: .8125rem; }
        .msg__file-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 18rem; }
        .msg__file-size { color: var(--cms-text-secondary); white-space: nowrap; }
        .msg__chip { display: inline-flex; align-items: center; gap: .35rem; max-width: 220px; padding: .25rem .5rem; border: 1px solid var(--cms-border, #e5e7eb); border-radius: var(--cms-radius-bubble, 16px); background: var(--cms-bg, #f8f9fa); font-size: .8rem; }
        .msg__chip-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .msg__chip-x { border: 0; background: transparent; color: var(--cms-text-secondary, #525a66); cursor: pointer; font-size: 1rem; line-height: 1; padding: 0; }
        .msg__chip-x:hover { color: var(--cms-danger-text); }
        .msg__chip--loading { color: var(--cms-text-secondary, #525a66); font-style: italic; }
        /* Attachment rendering inside a bubble. */
        .msg__atts { display: flex; flex-direction: column; gap: .35rem; margin-top: .35rem; }
        .msg__att-img { padding: 0; border: 0; background: transparent; cursor: pointer; line-height: 0; }
        .msg__att-img img { max-width: 240px; max-height: 240px; border-radius: var(--cms-radius-md, 8px); display: block; }
        .msg__att-file { display: inline-flex; align-items: center; gap: .4rem; max-width: 260px; padding: .35rem .55rem; border: 1px solid var(--cms-border, #e5e7eb); border-radius: var(--cms-radius-md, 8px); background: rgba(0,0,0,.03); color: inherit; cursor: pointer; font: inherit; font-size: .82rem; text-align: left; }
        .msg__att-file:hover { background: var(--cms-surface-hover); }
        .msg__att-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .msg__att-size { flex: 0 0 auto; opacity: .7; font-size: .72rem; }
    `],
})
export class MessagesPageComponent implements OnInit, OnDestroy {
    private readonly api       = inject(MessagesService);
    private readonly live      = inject(MessagesLiveEventsService);
    private readonly presenceLive = inject(ChatPresenceLiveService);
    private readonly store     = inject(Store);
    private readonly toast     = inject(ToastService);
    private readonly route     = inject(ActivatedRoute);
    private readonly dtf       = inject(DateTimeFormatService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly rtcCall   = inject(RtcCallService);
    private readonly injector  = inject(Injector);
    private readonly host      = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private readonly router    = inject(Router);
    private readonly location  = inject(Location);
    private readonly lastOpened = inject(ChatLastOpenedService);

    /** A phone's width: the page shows one pane at a time, and the list's filter is said in the page's title. */
    private readonly phoneWidth = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(max-width: 599.98px)') : null;
    /** The window is at a phone's width now. */
    readonly phone = signal(this.phoneWidth?.matches === true);

    /**
     * The conversation the address names, waiting to be opened once it is read. Cleared once applied so a later list
     * reload can't yank you off a thread you navigated to manually.
     */
    private pendingPreselect: string | null = null;
    /** The conversation the address names now (`/chat/<id>`), or null for the list alone (`/chat`). */
    private addressId: string | null = null;
    /** This page added the address's entry to the history, so its Back can return through the history. */
    private addedEntry = false;
    /** The page was first drawn at an address naming a conversation, or at the older `?c=<id>` link. */
    private arrivedWithId = false;
    /** On a phone, the last conversation the person opened: its row marked in the list, not opened. */
    readonly lastOpenedId = signal<string | null>(null);

    private readonly threadScroll = viewChild<ElementRef<HTMLElement>>('threadScroll');
    private readonly composerEl   = viewChild<ElementRef<HTMLElement>>('composer');

    /**
     * `accept` hint for the file picker -- mirrors the backend MIME allow-list
     * (images + PDF + Office docs). The server is authoritative and rejects
     * anything else with a 4xx; this just nudges the OS picker.
     */
    readonly acceptTypes =
        'image/*,application/pdf,' +
        'application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,' +
        'application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

    readonly conversations = signal<ChatConversationDto[]>([]);
    readonly selectedId    = signal<string | null>(null);
    readonly messages      = signal<ChatMessageDto[]>([]);
    readonly loadingList   = signal(false);
    readonly loadingThread = signal(false);
    readonly error         = signal<string | null>(null);
    /** The conversation a refusal belongs to; null for one about the page as a whole. */
    private readonly errorOwner = signal<string | null>(null);
    /** The refusal to show: the page's own, or one of the open conversation, never another conversation's. */
    protected readonly errorShown = computed(() => {
        const words = this.error();
        const owner = this.errorOwner();
        return words !== null && (owner === null || owner === this.selectedId()) ? words : null;
    });

    /**
     * Inbox paging. The list used to be the WHOLE inbox on every load --
     * and on every background refresh -- so its cost grew with tenure and never
     * came back down.
     *
     * `hasMoreConversations` is inferred from the page LENGTH (the endpoint
     * returns a bare array with no total): a short page is the last one.
     *  {@link reloadList} re-reads as many rows as are ON SCREEN, not one
     * page -- otherwise any background refresh would silently throw away every
     * page the user had loaded.
     */
    private readonly CONV_PAGE = 30;
    readonly hasMoreConversations = signal(false);
    readonly loadingMoreConversations = signal(false);
    /**
     * Where the next page resumes: the cursor of the last row read, not of the
     * last row kept. See `inbox-paging.util`, which holds the rules (and the
     * quick panel's copy of this state).
     */
    private convAfter: string | null = null;

    /**
     * Threads T2 -- the thread side-panel. `openThreadRoot` is the (top-level)
     * message the panel is scoped to, or null when closed; `threadMessages` is
     * that thread's root + replies (seq-ascending). The panel has its own plain
     * composer (`threadReply`).
     */
    readonly openThreadRoot     = signal<ChatMessageDto | null>(null);
    readonly threadMessages     = signal<ChatMessageDto[]>([]);
    readonly loadingThreadPanel = signal(false);
    readonly threadReply        = signal('');
    /** Unsent thread replies by their thread's root message, for a thread closed or left mid-reply. */
    private readonly threadDrafts = new TextDrafts();
    readonly sendingThreadReply = signal(false);

    /**
     * Pinning -- the open conversation's pinned messages (most-recently-pinned
     * first), loaded on select + refreshed on the `pin` room nudge; `pinnedOpen`
     * toggles the collapsible pinned-bar list.
     */
    readonly pinnedMessages = signal<ChatMessageDto[]>([]);
    readonly pinnedOpen     = signal(false);

    /**
     * I may pin/unpin in the open conversation -- any ACTIVE member (Slack-channel
     * semantics), NOT an excluded/read-only remnant. Mirrors the composer gate.
     */
    readonly canPin = computed<boolean>(() => !!this.selectedId() && !this.isExcluded());

    /**
     * Emoji reactions. `canReact` mirrors the composer/pin gate (any ACTIVE
     * member, NOT an excluded read-only remnant). `reactionPalette` is the fixed
     * quick-react set; `reactionPickerFor` names the copy of the message whose react
     * palette is open (null = none): its id and whether it is the thread panel's copy,
     * since the thread's root shows both in the main list and in the panel. Only one
     * palette shows at a time.
     */
    readonly reactionPalette = ['👍', '❤️', '😂', '🎉', '😮', '😢', '🙏'] as const;
    readonly reactionPickerFor = signal<{ readonly id: string; readonly inThread: boolean } | null>(null);
    readonly canReact = computed<boolean>(() => !!this.selectedId() && !this.isExcluded());

    /**
     * Thread bucketed into per-day groups for the date-separator render,
     * resolved in the user's tz. Recomputes whenever {@link messages} changes;
     * the bubbles within a group show time only (the date lives on the chip).
     */
    readonly dayGroups = computed<DayGroup<ChatMessageDto>[]>(
        () => groupByDay(this.messages(), m => m.createdAt, this.dtf),
    );

    /**
     * Lazy "load earlier" paging: the thread opens on its NEWEST page
     * and prepends older pages as the user scrolls to the top. `hasMoreOlder`
     * gates the scroll trigger; `loadingOlder` guards re-entry while a page is
     * in flight. (Before this, the head read capped a long thread at its OLDEST
     * messages and never showed the newest.)
     */
    private readonly PAGE = 40;
    readonly loadingOlder = signal(false);
    readonly hasMoreOlder = signal(false);
    /** Composer HTML (comment-profile editor storage form). */
    readonly composerHtml  = signal('');
    /** Bumped after a successful send to force a clean editor re-mount (clears
     *  content + undo history + cursor). */
    readonly composerKey   = signal('0');

    /** Each conversation's unsent draft (text, attachments, drafted mentions), kept while another one is open. */
    private readonly drafts = new ConversationDrafts();
    /** The conversation the composer's content belongs to. */
    private draftOwner: string | null = null;
    /** Messages the server did not take, each kept in its own conversation until sent again or dismissed. */
    readonly failedSends = signal<readonly FailedSend[]>([]);
    /** The open conversation's messages the server did not take. */
    readonly failedHere = computed<readonly FailedSend[]>(() => {
        const id = this.selectedId();
        return this.failedSends().filter(f => f.conversationId === id);
    });

    /**
     * The composer follows the open conversation, however it was opened: the one left keeps its draft, the one opened
     * shows its own draft or an empty input.
     */
    private readonly draftFollowsConversation = effect(() => {
        const id = this.selectedId();
        untracked(() => this.moveDraft(id));
    });

    // -- @-mentions ---------------------------------------------------------
    /** The `@...` autocomplete popover is showing. */
    readonly mentionMenuOpen = signal(false);
    /** The raw text typed after `@` (for filtering + know how many chars to replace). */
    readonly mentionQuery = signal('');
    /** Keyboard-highlighted candidate index in {@link mentionCandidates}. */
    readonly mentionActiveIndex = signal(0);
    /**
     * Drafted `@`-mentions this composer picked, keyed by user id -> display name.
     * On send, only the ones whose `@name` still appears in the body are sent
     * (so deleting a mention token un-mentions it). Cleared on send / switch.
     */
    readonly mentionDraft = signal<Map<string, string>>(new Map());
    /** Directory search results for the current `@query` (mention-anyone, v2). */
    readonly mentionDirectory = signal<readonly MentionDirectoryUser[]>([]);
    /**
     * The "add to conversation?" prompt shown after picking a NON-member in a
     * group I own (mention-anyone v2). Null = no prompt; the mention is already
     * inserted, this just offers to also add them.
     */
    readonly mentionAddPrompt = signal<{ userId: string; name: string } | null>(null);
    /** Debounce timer + in-flight subscription for the directory search. */
    private mentionSearchTimer: ReturnType<typeof setTimeout> | null = null;
    private mentionSearchSub: { unsubscribe(): void } | null = null;

    // -- #-channel references -----------------------------------------------

    /** The `#...` channel typeahead is open. */
    readonly channelMenuOpen = signal(false);
    /** Text typed after `#`, before the caret (may be ''). */
    readonly channelQuery = signal('');
    /** Keyboard-highlighted candidate index in {@link channelCandidates}. */
    readonly channelActiveIndex = signal(0);

    /**
     * Channels offered for `#...` -- matched on HANDLE first, then name, so typing
     * either the thing you see (`Release Notes`) or the thing you type
     * (`release-notes`) finds it.
     *
     * Only channels WITH a handle appear: a `#reference` has to resolve to
     * exactly one room, and one without a handle has nothing to cite. The list
     * comes from `GET /chat/channels`, fetched once the first time `#` is typed
     * -- the browse panel already loads it, so most of the time it is warm.
     */
    readonly channelCandidates = computed<readonly ChatChannelDto[]>(() => {
        if (!this.channelMenuOpen()) {
            return [];
        }
        return matchChannels(this.channels(), this.channelQuery());
    });

    /**
     * Candidates for the `@...` popover (v2): conversation MEMBERS first (matching
     * the query, `inConversation: true`), then DIRECTORY users so a mention can
     * reach someone not in the conversation. Excludes me; de-duplicated; capped.
     */
    readonly mentionCandidates = computed<readonly MentionCandidate[]>(() => {
        if (!this.mentionMenuOpen()) {
            return [];
        }
        const me = this.meId;
        const q = this.mentionQuery().toLowerCase();
        const seen = new Set<string>();
        const out: MentionCandidate[] = [];
        for (const p of this.members()) {
            if (!p.userId || p.userId === me || seen.has(p.userId)) {
                continue;
            }
            if (!(p.displayName ?? '').toLowerCase().includes(q)) {
                continue;
            }
            seen.add(p.userId);
            out.push({ userId: p.userId, displayName: personLabel(p.displayName), avatarUrl: p.avatarUrl ?? null, inConversation: true });
        }
        const memberIds = new Set(this.members().map(p => p.userId).filter(Boolean));
        for (const u of this.mentionDirectory()) {
            if (!u.userId || u.userId === me || seen.has(u.userId)) {
                continue;
            }
            seen.add(u.userId);
            // A directory hit may itself be a member whose NAME didn't match the
            // query (matched by identifier instead) -- don't mislabel them "not in
            // chat" or offer to re-add them.
            out.push({ userId: u.userId, displayName: u.displayName, avatarUrl: u.avatarUrl, inConversation: memberIds.has(u.userId) });
        }
        return out.slice(0, 8);
    });

    /** Can I pull a non-member into the OPEN conversation? (owner of a group.) */
    readonly canAddMention = computed<boolean>(() => this.isGroup() && this.iAmOwner());

    /**
     * Resizable composer: the editor's scroll ceiling in px (`--msg-editor-h`).
     * Seeded from localStorage so a chosen height survives reloads; dragged via
     * the top grip. Clamped to [{@link COMPOSER_MIN_H}, {@link COMPOSER_MAX_H}].
     * NB: these two bounds are declared BEFORE the signal -- the initializer calls
     * `clampComposerH`, which reads them, so they must already hold their values.
     */
    private readonly COMPOSER_MIN_H = 80;
    private readonly COMPOSER_MAX_H = 480;
    /** The ceiling the person set with the grip; null until they do, when the input grows to eight lines (five on a phone). */
    readonly composerH = signal<number | null>(this.storedComposerH());
    /** A composer resize drag is in progress (drives the grip's active style). */
    readonly resizing = signal(false);
    private resizeStartY = 0;
    private resizeStartH = 0;

    /**
     * Auto-away (presence): after this many idle minutes with no activity we flip
     * a self-set `online`/unset status to `away` -- reverting to `online` on the
     * next activity. Never clobbers a MANUAL `busy`/`offline`/`away`. Per-device
     * (localStorage); options offered in the status menu.
     */
    readonly AWAY_OPTIONS: readonly number[] = [5, 10, 15, 30];
    readonly awayAfterMin = signal<number>(this.readStoredNumber('cms.msg.awayAfterMin', 10));
    /** TRUE only while WE hold an auto-set `away` -- so activity knows to revert it. */
    private autoAway = false;
    private idleTimer: ReturnType<typeof setTimeout> | null = null;
    private lastActivityAt = 0;
    private visibilityHandler?: () => void;
    readonly sending       = signal(false);
    readonly showNew       = signal(false);
    /** The "New" composer mode (Chat-channels arc): a DM/group of people, or a public channel. */
    readonly newMode       = signal<'people' | 'channel'>('people');
    /** The new-channel name (composer, `channel` mode). */
    readonly channelName   = signal('');
    /** The public-channel browse panel (Chat-channels arc) is open. */
    readonly showChannels  = signal(false);
    /** A channels-discovery fetch is in flight. */
    readonly loadingChannels = signal(false);
    /** The public channels to browse (`GET /chat/channels`). */
    readonly channels      = signal<ChatChannelDto[]>([]);
    /**
     * The "New" composer's picked members (the group slice). Each pick from the
     * user search adds a chip; a lone member starts a 1:1 DM, two-or-more starts
     * a group. `label` resolves async (best-effort) -- see {@link onUserPicked}.
     */
    readonly groupMembers  = signal<{ id: string; label: string }[]>([]);
    /** Optional group name (only offered when 2+ members are picked). */
    readonly groupTitle    = signal('');
    /** A create-conversation request is in flight (gates the Start button). */
    readonly starting      = signal(false);
    /** The group members panel (thread header) is open (G2). */
    readonly showMembers   = signal(false);
    /**
     * Owner's "Share chat history" choice when adding a member (G2.1). Default
     * ON -> the joiner sees the full pre-join history; OFF -> they see only
     * messages from the moment they join. Enforced server-side per participant.
     */
    readonly shareHistoryOnAdd = signal(true);
    /** Emoji picker popover open state (composer). */
    readonly showEmoji     = signal(false);
    /** Attachments uploaded but not yet sent (composer chips). */
    readonly pending       = signal<ChatAttachmentDto[]>([]);
    /** Files chosen from Files for the next message, named by path: the server copies each in at send. */
    readonly chosenFiles   = signal<ChosenFile[]>([]);
    /** Why the last choice from Files was cut short, or nothing. */
    readonly filesNote     = signal<string | null>(null);
    /** The quote waiting in the input, or none. */
    readonly quoting       = signal<DraftQuote | null>(null);
    /** Words selected inside one message that a Quote would take, with where the selection is drawn. */
    readonly selectedQuote = signal<{ readonly messageId: string; readonly text: string; readonly rect: DOMRect } | null>(null);
    /** A touch screen offers Quote for a selection as a chip above the input; its own menu stays as it is. */
    protected readonly coarsePointer = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    /** At least one file is mid-upload (gates Send + the attach button). */
    readonly uploading     = signal(false);

    /** A small curated palette for the composer emoji picker. */
    readonly EMOJIS: readonly string[] = [
        '😀', '😄', '😁', '😊', '🙂', '😉', '😍', '😘', '😎', '🤩',
        '🤔', '😴', '😢', '😭', '😡', '🥳', '😱', '🤯', '🙃', '😬',
        '👍', '👎', '👏', '🙌', '🙏', '💪', '👀', '🤝', '✌️', '🤞',
        '❤️', '🔥', '⭐', '✅', '❌', '⚠️', '🎉', '🚀', '💡', '📌',
    ];

    /**
     * Slow RECONCILE poll -- realtime is the primary update path; this is
     * the FALLBACK for when no realtime/WS engine is connected (e.g. Centrifugo
     * isn't installed, or the Messenger worker draining its publish queue is
     * down). The poll TICK still runs on a timer, but {@link poll} no-ops while
     * the WebSocket is connected -- so it's a true fallback, not a
     * parallel path. Both feed the same dedupe-by-id merge, so they never
     * double-insert.
     */
    private readonly POLL_MS = 20000;
    private pollTimer: ReturnType<typeof setInterval> | null = null;
    private lastSeq = 0;

    /**
     * Coalesces realtime room nudges into ONE catch-up fetch. A burst of
     * `message.posted` nudges (e.g. Centrifugo replaying history on reconnect, or
     * several messages landing at once) pings this; the debounced subscriber pulls
     * everything past `lastSeq` in a single request instead of one fetch per nudge.
     */
    private readonly roomCatchUp$ = new Subject<void>();

    /** Whom the open conversation heard typing, and when (the shared typing core). */
    private readonly typing = signal<TypingState>(createTyping());
    /** The time the typing line was last read: moved on when the next one shown lapses. */
    private readonly typingAt = signal(Date.now());
    private typingTimer: ReturnType<typeof setTimeout> | null = null;
    /** Who is typing in each conversation, by conversation, as the list was told on the person's own channel. */
    private readonly listTyping = signal<ReadonlyMap<string, TypingState>>(new Map());
    /** When the list's typing lines were last read; read again as the next one lapses. */
    private readonly listTypingAt = signal(Date.now());
    private listTypingTimer: ReturnType<typeof setTimeout> | null = null;

    /** The typing line of a conversation's row, or null while no one is typing in it. */
    protected rowTyping(c: ChatConversationDto): string | null {
        const state = this.listTyping().get(c.id);
        if (state === undefined) {
            return null;
        }
        const ids = typingNow(state, this.listTypingAt(), this.myParticipantIdIn(c));
        if (ids.length === 0) {
            return null;
        }
        return typingLine(ids.map(id => (c.participants ?? []).find(p => p.participantId === id)?.displayName ?? null));
    }

    /** Someone is typing in one of the person's conversations: its row says so for a while. */
    private onListTyping(nudge: ChatInboxTyping): void {
        const now = Date.now();
        const next = new Map(this.listTyping());
        next.set(nudge.conversationId, heardTyping(next.get(nudge.conversationId) ?? createTyping(), nudge.participantId, now));
        this.listTyping.set(next);
        this.readListTypingAgain(now);
    }

    /** A message arrived in a conversation: its row shows the message, not who was typing. */
    private listTypingEnds(conversationId: string): void {
        if (!this.listTyping().has(conversationId)) {
            return;
        }
        const next = new Map(this.listTyping());
        next.delete(conversationId);
        this.listTyping.set(next);
    }

    /** Reads the rows' typing lines now, and again when the next one lapses. */
    private readListTypingAgain(now: number): void {
        this.listTypingAt.set(now);
        if (this.listTypingTimer) {
            clearTimeout(this.listTypingTimer);
            this.listTypingTimer = null;
        }
        const lapses = [...this.listTyping().values()]
            .map(state => nextLapse(state, now, null))
            .filter((lapse): lapse is number => lapse !== null);
        if (lapses.length > 0) {
            this.listTypingTimer = setTimeout(() => this.readListTypingAgain(Date.now()), Math.min(...lapses));
        }
    }

    /** The person's own participant id in a conversation, from its row. */
    private myParticipantIdIn(c: ChatConversationDto): string | null {
        const me = this.meId;
        return (c.participants ?? []).find(p => p.userId === me)?.participantId ?? null;
    }
    /** When one's own typing was last sent. */
    private typingSender: TypingSender = createSender();
    /** Who is typing in the open conversation, in a line; null when no one is. */
    readonly typingText = computed<string | null>(() => {
        const participants = this.selected()?.participants ?? [];
        const ids = typingNow(this.typing(), this.typingAt(), this.myParticipantId());
        return typingLine(ids.map(id => participants.find(p => p.participantId === id)?.displayName ?? null));
    });

    /**
     * Optimistic per-conversation read cursor: `convId -> seq we've
     * locally marked read`. Overrides the server `lastReadSeq` so opening a
     * conversation clears its unread badge instantly (before the list refetches).
     */
    readonly readSeqOverride = signal<Record<string, number>>({});

    /** The app's one shared context menu: the conversation rows' right-click menu opens in it. */
    private readonly contextMenu = inject(ContextMenuService);

    /**
     * Each OTHER participant's read cursor in the open conversation, keyed by
     * participant id. Seeded on open from their `lastReadSeq` and advanced by
     * each `read` nudge.
     *
     *  Per-PEER, not a single number. The high-water below is the
     * MINIMUM across peers -- "read by everyone" -- but a `read` nudge names ONE
     * participant, so folding it into a scalar with `max()` made any single
     * member's cursor speak for the whole group: one person opening a 20-member
     * channel flipped every sender's ticks to "Read". Seeding took the min and
     * updating took the max, so the bug only appeared once a nudge arrived,
     * never on load -- and never at all in a DM, where the two agree.
     */
    private readonly peerReadSeqs = signal<ReadonlyMap<string, number>>(new Map());

    /**
     * Read-receipt high-water: the lowest read cursor across the OTHER
     * participants of the OPEN conversation. My sent messages with `seq <=` this
     * are "Read" by everyone; newer ones are "Sent".
     */
    readonly readReceiptSeq = computed<number>(() => readByEveryoneSeq(this.peerReadSeqs()));

    /**
     * My self-set presence status -- drives the status control's dot + the
     * dot others see on my avatar. Derived from my participant on list load (so a
     * reload reflects the persisted value) and set optimistically on pick. `null`
     * = no status set ("Set status").
     */
    readonly myStatus       = signal<string | null>(null);
    readonly showStatusMenu = signal(false);

    // -- Floating elements: the overlay layer, one open in the whole app -------

    /** Hung from the status button's end: below it, above it where there is no room below. */
    protected readonly statusPositions = FLOATING_BELOW_THEN_ABOVE_END;
    /** Above the opener first (the composer sits at the foot of the pane), below it where there is no room above. */
    protected readonly abovePositions: ConnectedPosition[] = [FLOATING_BELOW_THEN_ABOVE[1], FLOATING_BELOW_THEN_ABOVE[0]];
    /** The same, end edges aligned: the quick-react bar grows leftward from the React button. */
    protected readonly aboveEndPositions: ConnectedPosition[] = [FLOATING_BELOW_THEN_ABOVE_END[1], FLOATING_BELOW_THEN_ABOVE_END[0]];
    /** A floating element follows its opener when the page or a pane scrolls. */
    protected readonly reposition = inject(Overlay).scrollStrategies.reposition();

    /** The composer's suggestions or its add-member prompt have something to show. */
    readonly suggestionsShown = computed<boolean>(() =>
        (this.mentionMenuOpen() && (this.mentionCandidates().length > 0 || this.mentionQuery() === ''))
        || this.channelMenuOpen()
        || this.mentionAddPrompt() !== null);

    /** The composer's width, which its suggestions take. */
    composerWidth(): number {
        return this.composerEl()?.nativeElement.getBoundingClientRect().width ?? 0;
    }

    /** A press outside the emoji picker closes it; a press on the emoji button is the button's own toggle. */
    onEmojiOutside(event: MouseEvent): void {
        const target = event.target;
        if (target instanceof Element && target.closest('.msg__emoji-btn') !== null) {
            return;
        }
        this.showEmoji.set(false);
    }

    /** One floating menu open in the whole app: opening another closes each of these, the focus left where it is. */
    private readonly floating = inject(FloatingMenus);
    protected readonly releaseStatusFloating = this.floating.track(() => this.showStatusMenu(), () => this.showStatusMenu.set(false));
    protected readonly releaseEmojiFloating = this.floating.track(() => this.showEmoji(), () => this.showEmoji.set(false));
    protected readonly releaseMentionFloating = this.floating.track(() => this.mentionMenuOpen(), () => this.closeMentionMenu());
    protected readonly releaseChannelFloating = this.floating.track(() => this.channelMenuOpen(), () => this.closeChannelMenu());
    protected readonly releaseAddPromptFloating = this.floating.track(() => this.mentionAddPrompt() !== null, () => this.dismissAddMention());
    protected readonly releaseReactFloating = this.floating.track(() => this.reactionPickerFor() !== null, () => this.reactionPickerFor.set(null));

    /**
     * Connection-derived ONLINE set -- the rfc4122 ids of counterparts
     * currently holding a live realtime connection. Distinct from the self-set
     * {@link myStatus}/`presenceStatus`: this is "actually here right now".
     * {@link effectiveStatus} overlays the self-set away/busy on top.
     *
     * PUSHED: the shared `presence.chat` channel reports join/leave,
     * so this is whatever {@link ChatPresenceLiveService} last saw. The polled
     * set below is the fallback for a client whose socket is down.
     */
    readonly presencePolled = signal<ReadonlySet<string>>(new Set());
    readonly presenceOnline = computed<ReadonlySet<string>>(
        () => (this.presenceLive.live() ? this.presenceLive.online() : this.presencePolled()),
    );

    /**
     * How often online presence is re-polled (ms) while push is unavailable.
     * Connection-state changes slowly, and this now runs only as a fallback.
     */
    private readonly PRESENCE_POLL_MS = 20_000;

    /** The presence options offered by the status control (value -> label + dot color). */
    readonly STATUSES: ReadonlyArray<{ value: string; label: string; color: string }> = [
        { value: 'online',  label: 'Online',         color: '#22c55e' },
        { value: 'away',    label: 'Away',           color: '#f59e0b' },
        { value: 'busy',    label: 'Busy',           color: '#ef4444' },
        { value: 'offline', label: 'Appear offline', color: 'var(--cms-text-muted)' },
    ];

    /**
     * The statuses a user can MANUALLY pick -- `away` is intentionally excluded
     *: it is AUTO-only (the idle timer sets it; any real activity clears
     * it). Keeping it out of the menu removes the ambiguity that made a reloaded
     * `away` stick -- there was no way to tell an auto-away from a manual one, so
     * the revert-on-activity never fired after a page reload.
     */
    readonly MANUAL_STATUSES = this.STATUSES.filter(s => s.value !== 'away');

    readonly usersApiUrl = computed<string>(() => {
        const m = this.store.selectSnapshot(AppConfigState.manifest);
        return m?.identity?.usersUrl ?? '';
    });

    readonly selected = computed<ChatConversationDto | null>(() =>
        this.conversations().find(c => c.id === this.selectedId()) ?? null,
    );

    /** The selected conversation's ACTIVE participants (G2 members panel). */
    readonly members = computed<readonly ConversationParticipantDto[]>(() =>
        this.selected()?.participants ?? [],
    );

    /** Client-side conversation-list filter query (matches the counterpart name / group title). */
    readonly convQuery = signal('');

    /** Whether the formatting bar is open: the person's, for every client. */
    protected readonly formatBar = inject(ChatFormatBar);

    /** What Send says under the pointer: the key that sends with the bar as it is. */
    protected readonly sendTitle = computed(() => sendTitle(this.formatBar.open()));
    /** The thread reply has no formatting bar: it sends as the closed bar does. */
    protected readonly threadSendTitle = SEND_TITLE;

    /** The conversation list's tree: the page's title, its header actions and the list's filters. */
    readonly listTree = 'navi.toolbar.chat.list';
    private readonly naviGraph = inject(NaviGraphService);
    private readonly listNodes = signal<NaviGraphNode[]>([]);
    /** The tree's title node, once it has answered. */
    readonly treeTitle = signal<string | null>(null);
    /** The tree's header nodes, as the page toolbar resolves them: its primary filled, the others under More. */
    readonly headerActions = signal<ToolbarAction[]>([]);
    /** What the tree's conditions read: whether any read conversation is unread (it shows the Unread filter). */
    readonly listContext = computed((): Record<string, unknown> => ({
        _anyUnread: this.conversations().some(c => this.unreadCount(c) > 0),
    }));
    /** The filter chosen; null until one is, when the tree's default holds. */
    readonly chosenFilter = signal<string | null>(null);
    /** The list's filter: the tree's filter nodes this context shows, and the chosen one, in its order. */
    readonly listFilters = computed(() => {
        const ctx = this.listContext();
        return listFiltersOf(
            this.listNodes(), { shown: n => this.naviGraph.isVisible(n, ctx), values: CONVERSATION_FILTER_VALUES }, this.chosenFilter(),
        );
    });
    /** The filter in force: the chosen one while the tree has it, else the tree's default. The rows are filtered here. */
    readonly listFilter = computed(() => listFilterInForce(this.listFilters(), this.chosenFilter()));
    readonly listFilterLabel = computed(() => this.listFilters().options.find(o => o.id === this.listFilter())?.label ?? '');
    /** The conversations stand in the list column: not its loading or empty words, nor the public channels. */
    readonly listShown = computed(() => !this.showChannels() && !this.loadingList() && this.conversations().length > 0);

    /** The tree's title; on a phone with a filter other than the default, the filter's name after it. */
    readonly pageTitle = computed(() => {
        const title = this.treeTitle() ?? 'Chat';
        const current = this.listFilter();
        const filtered = this.phone() && this.listShown() && current !== null && current !== this.listFilters().initial;
        return filtered ? title + ' \u00b7 ' + this.listFilterLabel() : title;
    });

    private readonly convRows = viewChild<ElementRef<HTMLElement>>('convRows');

    /** A filter chosen: the list shows the conversations it keeps, from its top. */
    chooseFilter(id: string): void {
        this.chosenFilter.set(id);
        this.convRows()?.nativeElement.scrollTo({ top: 0 });
    }

    /**
     * A header node chosen: New chat opens the new-conversation picker; browsing channels opens the channels list;
     * Settings opens the chat's settings.
     */
    onHeaderAction(id: string): void {
        if (id === 'new-conversation') {
            this.toggleNew();
        } else if (id === BROWSE_CHANNELS) {
            this.toggleChannels();
        } else if (id === SETTINGS) {
            void this.router.navigate(['/chat', 'settings']);
        }
    }

    /**
     * The conversation list narrowed by the chosen filter and {@link convQuery}
     * (empty query -> every row the filter keeps) and in the inbox's order ({@link byLastMessage}): only a message moves a
     * row. The `watchUser` refetch keeps it live as new messages land.
     */
    readonly filteredConversations = computed<readonly ChatConversationDto[]>(() => {
        const q = this.convQuery().trim().toLowerCase();
        const all = conversationsShown(this.conversations(), this.listFilter(), c => this.unreadCount(c) > 0);
        const matched = q === ''
            ? [...all]
            : all.filter(c => this.counterpartName(c).toLowerCase().includes(q));
        return matched.sort(byLastMessage);
    });

    /**
     * The inbox row's second line: the server-derived last-message preview,
     * prefixed "You: " when the viewer sent it, or a muted "No messages yet"
     * placeholder for a fresh conversation.
     */
    rowPreview(c: ChatConversationDto): string {
        return rowPreviewOf(c);
    }

    /**
     * A compact "when" for an inbox row: `now` (< 1 min), the clock time for
     * today, `Yesterday`, a weekday within the last week, else a short date.
     *
     * Through {@link rowWhen} and the estate's formatter, so today and the
     * clock are the PERSON's -- the profile's timezone and 12h/24h choice --
     * where the page used to hand both to the browser.
     */
    relativeTime(iso: string): string {
        return rowWhen(iso, this.dtf);
    }

    /** The selected conversation is a `group` (only groups have a members panel). */
    readonly isGroup = computed<boolean>(() => this.selected()?.kind === 'group');

    /** The open conversation reads as flat rows, or (a visitor conversation) as bubbles. */
    readonly rowsView = computed<boolean>(() => messageLayoutOf(this.selected()?.kind) === 'rows');

    /** True while a call is ringing / connected -- disables the header call button. */
    readonly callActive = computed<boolean>(() => this.rtcCall.activeCall() !== null);

    /** Place an audio or video call into the open conversation-- the backend rings the roster). */
    startCall(mediaKind: RtcMediaKind = 'audio'): void {
        const conversationId = this.selectedId();
        if (conversationId === null) {
            return;
        }
        this.rtcCall.place(conversationId, mediaKind, this.counterpartName(this.selected()));
    }

    /**
     * I was EXCLUDED from the open conversation (removed by the owner, keeping
     * read-only history) -- membership/history semantics. The FE renders a
     * read-only banner and hides the composer.
     */
    readonly isExcluded = computed<boolean>(() => this.selected()?.viewerState === 'excluded');

    /** Why the open conversation can be read and not continued, from what the server declares for it; null when it can. */
    readonly closed = computed<ClosedBecause | null>(() => {
        const c = this.selected();
        return c === null ? null : closedBecause(c);
    });

    /** The line shown in place of the message input of a conversation that can be read, not continued. */
    protected closedLine(why: ClosedBecause): string {
        return closedWords(why, this.selected()?.kind ?? '');
    }

    /** I am the group's Owner -> I can add/remove members (G2). */
    readonly iAmOwner = computed<boolean>(() => {
        const me = this.meId;
        if (!me) {
            return false;
        }
        return this.members().some(p => p.userId === me && p.role === 'owner');
    });

    private get meId(): string | null {
        return this.store.selectSnapshot(AuthState.currentUser)?.id ?? null;
    }

    readonly canSend = computed<boolean>(() =>
        !!this.selectedId()
        && (this.hasText(this.composerHtml()) || this.pending().length > 0 || this.chosenFiles().length > 0)
        && !this.sending()
        && !this.uploading(),
    );

    constructor() {
        // A selection in the conversation offers its words for a quote.
        if (typeof document !== 'undefined') {
            const read = (): void => this.readSelection();
            document.addEventListener('selectionchange', read);
            inject(DestroyRef).onDestroy(() => document.removeEventListener('selectionchange', read));
        }
        // The older `?c=<id>` link: replaced by `/chat/<id>`.
        this.route.queryParamMap
            .pipe(
                map(p => p.get('c')),
                filter((cid): cid is string => cid !== null && cid !== ''),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe(cid => {
                this.arrivedWithId = true;
                void this.router.navigate(chatCommands(cid), { replaceUrl: true });
            });
        // The address leads: `/chat/<id>` opens that conversation once the list (or its own row) is read; `/chat`
        // closes the open one. The page is reused as the address changes, so it follows every value.
        this.route.paramMap
            .pipe(
                map(p => p.get(CONVERSATION_PARAM)),
                distinctUntilChanged(),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe(id => this.followAddress(id));
        // Arrived at the list alone: the last conversation the person opened.
        if (!this.arrivedWithId) {
            this.lastOpened.read()
                .pipe(takeUntilDestroyed(this.destroyRef))
                .subscribe(id => this.arrivedAtList(id));
        }

        // Realtime: (re)subscribe to the selected conversation's
        // `chat.room.{id}` channel whenever the selection changes -- switchMap
        // tears down the prior subscription, takeUntilDestroyed the whole chain.
        // Realtime degrades silently (the slow reconcile poll covers an outage).
        toObservable(this.selectedId)
            .pipe(
                switchMap(id => (id === null ? EMPTY : this.live.watchRoom(id))),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe({
                next: nudge => this.onRoomNudge(nudge),
                error: () => { /* realtime down — the reconcile poll + initial read cover it */ },
            });

        // Debounced room catch-up: a burst of `message.posted` nudges
        // collapses into ONE `listMessages` cursor pull (afterSeq=lastSeq), instead
        // of one fetch per nudge -- bounds the request rate regardless of nudge volume.
        this.roomCatchUp$
            .pipe(debounceTime(250), takeUntilDestroyed(this.destroyRef))
            .subscribe(() => this.catchUp());

        // Realtime (re)connect catch-up: when the WS engine comes up -- first
        // connect OR a reconnect after an outage during which the fallback poll was
        // the only path -- pull anything we missed once, so a gap can't linger if no
        // further nudge arrives. No-op when nothing's selected (catchUp guards it).
        toObservable(this.live.isConnected)
            .pipe(distinctUntilChanged(), filter(connected => connected), takeUntilDestroyed(this.destroyRef))
            .subscribe(() => this.catchUp());

        // Background inbox activity: subscribe to my per-user channel for
        // the whole session (independent of the open conversation) so the
        // conversation LIST's unread badges + presence dots update live even for
        // conversations I'm NOT currently viewing. Debounced so a burst of
        // messages coalesces into one list refetch. Degrades silently.
        const me = this.meId;
        if (me) {
            const told = this.live.watchUser(me).pipe(share());
            // Activity reloads the list (a burst coalesced); a message in a conversation ends its typing line.
            told.pipe(filter((n): n is ChatInboxNudge => n.type === 'inbox.activity'), takeUntilDestroyed(this.destroyRef))
                .subscribe({ next: n => this.listTypingEnds(n.conversationId), error: () => { /* covered below */ } });
            told.pipe(filter(n => n.type === 'inbox.activity'), debounceTime(400), takeUntilDestroyed(this.destroyRef))
                .subscribe({
                    next: () => this.reloadList(),
                    error: () => { /* realtime down — list (re)load + reconcile poll cover it */ },
                });
            // Typing in a conversation, for its row: never a reload.
            told.pipe(filter((n): n is ChatInboxTyping => n.type === 'typing'), takeUntilDestroyed(this.destroyRef))
                .subscribe({ next: n => this.onListTyping(n), error: () => { /* realtime down: no line */ } });
        }

        // Online presence FALLBACK. The live answer arrives pushed
        // on the shared `presence.chat` channel; this queries
        // `GET /chat/presence` for the counterparts the list shows, and ONLY while
        // push is unavailable -- a client whose socket is down, or one that
        // subscribed but could not read the initial roster.
        //
        //  Both gates matter. `presenceLive.live()` is the rule (poll is
        // the no-realtime fallback, never a parallel path); `visibilityState` is
        // the rule (a backgrounded tab has no dot to update, and each tick
        // costs the server a Centrifugo round trip). Before push existed, the
        // first gate could not be applied at all -- nothing published presence --
        // which is what made a left-open tab the most expensive idle client in
        // the product.
        merge(
            toObservable(this.conversations).pipe(debounceTime(500)),
            interval(this.PRESENCE_POLL_MS),
            // ...and one immediate refresh when the tab comes back, so the dots are
            // right the moment you look at them rather than up to 20s later.
            fromEvent(document, 'visibilitychange'),
        )
            .pipe(
                filter(() => !this.presenceLive.live() && 'hidden' !== document.visibilityState),
                map(() => this.counterpartUids()),
                switchMap(uids => this.api.fetchOnline(uids).pipe(catchError(() => EMPTY))),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe(onlineMap =>
                this.presencePolled.set(
                    new Set(Object.keys(onlineMap).filter(uid => onlineMap[uid])),
                ),
            );
    }

    ngOnInit(): void {
        void this.formatBar.read();
        // The list's filters come from the tree the header reads (one request: the tree is cached by its address).
        const pattern = this.store.selectSnapshot(AppConfigState.manifest)?.navi?.graphBySlug;
        if (pattern) {
            this.naviGraph.loadTree(pattern.replace('{slug}', this.listTree))
                .pipe(catchError(() => EMPTY), takeUntilDestroyed(this.destroyRef))
                .subscribe(nodes => this.listNodes.set(nodes));
        }
        this.reloadList();
        // The channel list is what a `#handle` in an already-received message
        // resolves against, so it has to be here before the first render
        // -- not only once someone opens the browse panel. One small read, cached
        // in the signal the panel and the typeahead already share.
        this.loadChannels();
        this.setupIdleTracking();
        this.destroyRef.onDestroy(() => this.stopPolling());
        // The window crossing a phone's width redraws the panes and moves the list's filter.
        const phoneChanged = (e: MediaQueryListEvent): void => this.phone.set(e.matches);
        if (typeof this.phoneWidth?.addEventListener === 'function') {
            this.phoneWidth.addEventListener('change', phoneChanged);
            this.destroyRef.onDestroy(() => this.phoneWidth?.removeEventListener('change', phoneChanged));
        }
    }

    /**
     * A body-less `message.posted` nudge arrived -- pull anything past our local
     * high-water `lastSeq` (skips our own just-sent message, already applied).
     */
    private onRoomNudge(nudge: ChatRoomNudge): void {
        const id = this.selectedId();
        if (id === null || nudge.conversationId !== id) {
            return;
        }
        if (nudge.type === 'typing') {
            this.onTypingNudge(nudge.participantId);
            return;
        }
        if (nudge.type === 'read') {
            this.onReadNudge(nudge.participantId, nudge.seq);
            return;
        }
        if (nudge.type === 'presence') {
            this.onPresenceNudge(nudge.userId, nudge.status);
            return;
        }
        if (nudge.type === 'pin') {
            // Pinning: the pinned set changed -- refresh the pinned bar.
            this.loadPinned(id);
            return;
        }
        if (nudge.type === 'reaction') {
            // Reactions: a message's reactions changed -- reconcile the
            // affected message's chips (a reaction doesn't bump seq, so the
            // seq-cursor catch-up below wouldn't touch it).
            this.reconcileReactions(id);
            return;
        }
        if (nudge.seq <= this.lastSeq) {
            return;
        }
        // Coalesce into one debounced catch-up rather than fetching per nudge.
        this.roomCatchUp$.next();
        // Threads T2: a reply lives in a thread, not the main timeline -- if a
        // thread panel is open, refresh it so others' replies appear live.
        const openRoot = this.openThreadRoot();
        if (openRoot) {
            this.loadThreadPanel(openRoot.id);
        }
    }

    /**
     * A `typing` nudge arrived -- show "X is typing..." (mapping the
     * participantId to a name we already hold) and auto-clear after a short
     * idle. Our own typing echo is ignored. A fresh nudge resets the timer.
     */
    private onTypingNudge(participantId: string): void {
        if (participantId === this.myParticipantId()) {
            return;
        }
        const now = Date.now();
        this.typing.set(heardTyping(this.typing(), participantId, now));
        this.readTypingAgain(now);
    }

    /** Reads the typing line now, and again when the next one shown lapses. */
    private readTypingAgain(now: number): void {
        this.typingAt.set(now);
        if (this.typingTimer) {
            clearTimeout(this.typingTimer);
            this.typingTimer = null;
        }
        const lapse = nextLapse(this.typing(), now, this.myParticipantId());
        if (lapse !== null) {
            this.typingTimer = setTimeout(() => this.readTypingAgain(Date.now()), lapse);
        }
    }

    /**
     * A `read` nudge arrived -- another participant advanced their read
     * cursor. Bump the receipt high-water (monotonic) so my sent messages up to
     * that seq flip to "Read". My own read echo is ignored (a receipt tracks
     * OTHERS reading MY messages, not me reading theirs).
     */
    private onReadNudge(participantId: string, seq: number): void {
        if (participantId === this.myParticipantId()) {
            return;
        }
        this.peerReadSeqs.update(cur => advancePeerCursor(cur, participantId, seq));
    }

    /**
     * A `presence` nudge arrived -- a user changed their status. Flip the
     * colored dot on their avatar everywhere they appear (header / bubbles / list
     * rows) by updating their `presenceStatus` in the conversations signal. My
     * own status is already reflected via the set-status control, but keep it in
     * sync if it changed from another device.
     */
    private onPresenceNudge(userId: string, status: string): void {
        if (userId === this.meId) {
            this.myStatus.set(status);
            return;
        }
        this.conversations.update(list => list.map(c => {
            const ps = c.participants;
            if (!ps?.some(p => p.userId === userId)) {
                return c;
            }
            return {
                ...c,
                participants: ps.map(p => (p.userId === userId ? { ...p, presenceStatus: status } : p)),
            };
        }));
    }

    /**
     * My participant id in the open conversation (resolved from my user id). Falls
     * back to the server-computed `viewerParticipantId` -- an EXCLUDED member isn't
     * in the active `participants` roster, but their read-only history still needs
     * "my messages" marked right (membership/history semantics).
     */
    private myParticipantId(): string | null {
        const conv = this.selected();
        const me = this.meId;
        return (conv?.participants ?? []).find(p => p.userId === me)?.participantId
            ?? conv?.viewerParticipantId
            ?? null;
    }


    /**
     * The composer's keys, caught in the CAPTURE phase before the editor's own keymap (bound on the inner
     * contenteditable): an open suggestion list takes the arrows, Enter, Tab and Escape; then the chat input's rule
     * says whether Enter sends or makes a new line. Every other key is the editor's.
     */
    private readonly composerKeys = (ev: KeyboardEvent): void => {
        // The #-channel popover takes the same priority as the @ one -- only
        // one of the two can be open, since their triggers are different
        // characters at the caret.
        const chans = this.channelCandidates();
        if (this.channelMenuOpen() && chans.length && !ev.isComposing) {
            if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
                ev.preventDefault();
                ev.stopPropagation();
                const n = chans.length;
                const dir = ev.key === 'ArrowDown' ? 1 : -1;
                this.channelActiveIndex.update(i => (i + dir + n) % n);
                return;
            }
            if (ev.key === 'Enter' || ev.key === 'Tab') {
                ev.preventDefault();
                ev.stopPropagation();
                this.pickChannelRef(chans[this.channelActiveIndex()]);
                return;
            }
            if (ev.key === 'Escape') {
                ev.preventDefault();
                ev.stopPropagation();
                this.closeChannelMenu();
                return;
            }
        }
        // The @-mention popover takes priority: arrow-navigate, Enter/Tab to
        // pick, Escape to dismiss -- none of these reach the editor or send.
        const candidates = this.mentionCandidates();
        if (this.mentionMenuOpen() && candidates.length && !ev.isComposing) {
            if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
                ev.preventDefault();
                ev.stopPropagation();
                const n = candidates.length;
                const dir = ev.key === 'ArrowDown' ? 1 : -1;
                this.mentionActiveIndex.update(i => (i + dir + n) % n);
                return;
            }
            if (ev.key === 'Enter' || ev.key === 'Tab') {
                ev.preventDefault();
                ev.stopPropagation();
                this.pickMention(candidates[this.mentionActiveIndex()]);
                return;
            }
            if (ev.key === 'Escape') {
                ev.preventDefault();
                ev.stopPropagation();
                this.closeMentionMenu();
                return;
            }
        }
        if (this.ownKeys.has(ev)) return;
        const action = composerAction(ev, this.formatBar.open());
        if (action === 'send') {
            ev.preventDefault();
            ev.stopPropagation();
            this.doSend();
            return;
        }
        if (action !== 'newline') return;
        // A new line in a list is its next item, the editor's Enter; elsewhere a line break, the editor's Shift+Enter
        // (a paragraph, which a message draws one empty line apart, would be Enter).
        const at = globalThis.getSelection?.()?.anchorNode ?? null;
        const inList = (at instanceof Element ? at : at?.parentElement ?? null)?.closest('li') != null;
        if (ev.shiftKey === !inList) return;
        ev.preventDefault();
        ev.stopPropagation();
        const own = new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', shiftKey: !inList, bubbles: true, cancelable: true });
        this.ownKeys.add(own);
        ev.target?.dispatchEvent(own);
    };

    /** The keys this page sent the editor itself: passed through as they are. */
    private readonly ownKeys = new WeakSet<Event>();

    /**
     * The handler on the composer's wrapper while it is drawn: the wrapper is there only while a conversation is open
     * and the person may write in it, so it is bound each time it appears and unbound as it goes. The editor re-mounts
     * inside it without a new binding.
     */
    private readonly composerKeysBound = effect(onCleanup => {
        const el = this.composerEl()?.nativeElement;
        if (el === undefined) return;
        el.addEventListener('keydown', this.composerKeys, true);
        onCleanup(() => el.removeEventListener('keydown', this.composerKeys, true));
    });

    ngOnDestroy(): void {
        this.stopPolling();
        this.clearTyping();
        this.teardownIdleTracking();
        this.closeMentionMenu(); // tears down the mention search timer + subscription
    }

    /**
     * Whether editor HTML carries visible text (so an empty `<p></p>` doc -- the
     * Tiptap empty state -- doesn't enable Send or post a blank message). Strips
     * tags, collapses `&nbsp;`, trims.
     */
    private hasText(html: string): boolean {
        if (!html) {
            return false;
        }
        const text = html
            .replace(/<[^>]*>/g, '')
            .replace(/&nbsp;/gi, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        return text !== '';
    }

    /** A conversation's display label -- shared with the quick panel. */
    counterpartName(c: ChatConversationDto | null): string {
        return conversationLabel(c, this.meId);
    }

    /**
     * Unread message count for a conversation: `lastSeq` minus my read
     * cursor (the larger of the server `lastReadSeq` and any optimistic local
     * override set on open). 0 when caught up.
     */
    unreadCount(c: ChatConversationDto | null): number {
        // Rule shared with the quick panel; the optimistic override is
        // page-only state, so it is passed in rather than assumed.
        return unreadFor(c, this.meId, c === null ? 0 : (this.readSeqOverride()[c.id] ?? 0));
    }

    /**
     * Mark a conversation read up to `seq` -- optimistically clear its unread
     * badge (local override) then persist the cursor server-side.
     */
    private markConversationRead(convId: string, seq: number): void {
        if (seq <= 0) {
            return;
        }
        this.readSeqOverride.update(m => advanceReadOverride(m, convId, seq));
        // Send the seq we are actually claiming. It was computed here
        // for the optimistic override and then thrown away, so the server marked
        // read up to ITS `lastSeq` -- including messages this client had not
        // received, whose senders were then told "Read".
        this.api.markRead(convId, seq).subscribe({ error: () => { /* best-effort */ } });
    }

    /** Avatar for a conversation row / thread header ({@link conversationAvatar}). */
    rowAvatar(c: ChatConversationDto | null): ChatAvatarUser {
        return conversationAvatar(c, this.meId);
    }

    /** Avatar for a message bubble -- resolved from the sender participant. */
    senderAvatar(m: ChatMessageDto): ChatAvatarUser {
        const p = (this.selected()?.participants ?? [])
            .find(x => x.participantId === m.senderParticipantId);
        return avatarUserFor(p?.displayName ?? null, p?.userId ?? m.senderParticipantId ?? null, p?.avatarUrl);
    }

    /** Display name of a message's sender (for the group/channel sender label). */
    senderName(m: ChatMessageDto): string {
        const p = (this.selected()?.participants ?? [])
            .find(x => x.participantId === m.senderParticipantId);
        return personLabel(p?.displayName);
    }

    /**
     * This message begins a consecutive same-sender run -- so it shows the avatar
     * (incoming) and, in a group/channel, the sender name; the rest of the run
     * collapses under it. `prev` is the message rendered just above WITHIN the
     * same day-group (null at a day boundary -> always starts a run).
     */
    startsRun(m: ChatMessageDto, prev: ChatMessageDto | null): boolean {
        return startsRunOf(m, prev);
    }

    /**
     * Where a line's message bar goes: above the line, or -- with no room for it there inside the scrolling pane, as
     * on the first row under the conversation's header -- inside the line's top edge. Measured as the line is hovered
     * or focused, so it follows the scroll.
     */
    placeBar(event: Event): void {
        const line = event.currentTarget as HTMLElement | null;
        const pane = line?.closest<HTMLElement>('.msg__scroll, .msg__tp-body');
        if (!line || !pane) return;
        const bar = line.querySelector<HTMLElement>('.msg__threadbar');
        const needed = (bar?.offsetHeight ?? 0) || 40;
        const room = line.getBoundingClientRect().top - pane.getBoundingClientRect().top;
        line.toggleAttribute('data-bar-inside', room < needed);
    }

    /** A run's follow-up time beside it, without the day period ("9:51"); its tooltip is the full time. */
    compactTimeOf(iso: string | null): string {
        return compactTime(this.dtf.time(iso));
    }

    /** Show the sender's name above an incoming bubble -- groups/channels only, first of a run. */
    showSenderName(m: ChatMessageDto, prev: ChatMessageDto | null): boolean {
        return this.isGroup() && !this.isMine(m) && this.startsRun(m, prev);
    }

    /** Presence dot for a conversation's counterpart (the first other participant). */
    rowStatus(c: ChatConversationDto | null): string | null {
        const me = this.meId;
        const other = (c?.participants ?? []).find(p => p.userId && p.userId !== me);
        return this.effectiveStatus(other?.userId, other?.presenceStatus);
    }

    /** Presence dot for a message's sender (incoming bubbles). */
    senderStatus(m: ChatMessageDto): string | null {
        const p = (this.selected()?.participants ?? []).find(x => x.participantId === m.senderParticipantId);
        return this.effectiveStatus(p?.userId, p?.presenceStatus);
    }

    /**
     * The dot a user gets -- the self-set status OVER the /
     * connection-derived online layer:
     *  - self-set `away`/`busy` -> ALWAYS shown (a deliberate declaration; visible
     *    even when the connection-presence layer is unavailable, e.g. Centrifugo
     *    presence off -- so "who is away/busy" is legible regardless of ops state);
     *  - self-set `offline` ("appear offline") -> no dot;
     *  - otherwise -> green `online` only while the user holds a live realtime socket.
     */
    private effectiveStatus(userId: string | null | undefined, manual: string | null | undefined): string | null {
        return presenceDot(userId, manual, this.presenceOnline());
    }

    /** Distinct counterpart user ids across the conversation list -- the presence poll set. */
    private counterpartUids(): string[] {
        const me = this.meId;
        const ids = new Set<string>();
        for (const c of this.conversations()) {
            for (const p of c.participants ?? []) {
                if (p.userId && p.userId !== me) {
                    ids.add(p.userId);
                }
            }
        }
        return [...ids];
    }

    /**
     * Close floating menus (the presence-status menu + the quick-react emoji
     * palette) on an outside click / Escape. Replaces a fixed backdrop, which the
     * page-header's `container-type` (CSS containment) would otherwise clip to the
     * header strip so it couldn't catch body clicks.
     */
    @HostListener('document:click', ['$event'])
    onDocumentClick(ev: MouseEvent): void {
        const target = ev.target as HTMLElement;
        // The status menu floats in the overlay layer: a press on it is inside.
        if (this.showStatusMenu() && !target.closest('.msg__status, .msg__status-menu')) {
            this.showStatusMenu.set(false);
        }
        // Reactions: dismiss the open quick-react palette on any click outside
        // the React button's wrap and the palette (in the overlay layer), so the
        // opening click and the emoji picks (whose own handlers run first, as they
        // bubble before this document listener) don't self-close it.
        if (this.reactionPickerFor() !== null && !target.closest('.msg__react-wrap, .msg__react-palette')) {
            this.reactionPickerFor.set(null);
        }
    }

    @HostListener('document:keydown.escape')
    onStatusEscape(): void {
        this.showStatusMenu.set(false);
        this.reactionPickerFor.set(null);
    }

    toggleStatusMenu(): void {
        this.showStatusMenu.update(v => !v);
    }

    /** Set my presence status: optimistic local update + persist. */
    pickStatus(status: string): void {
        this.showStatusMenu.set(false);
        // A manual pick supersedes any auto-away; re-arm so idle-away can re-engage
        // from the fresh state (goAutoAway only fires from online/unset).
        this.autoAway = false;
        this.armIdleTimer();
        if (this.myStatus() === status) {
            return;
        }
        this.myStatus.set(status);
        this.api.setStatus(status).subscribe({
            // Refetch so my new status flows back onto my participant rows (and
            // re-derives consistently); the optimistic set already shows it.
            next: () => this.reloadList(),
            error: () => this.fail('Could not update your status.'),
        });
    }

    /** Status-menu "Away after" pick -- persist (per-device) + apply immediately. */
    setAwayAfter(min: number): void {
        if (!this.AWAY_OPTIONS.includes(min)) {
            return;
        }
        this.awayAfterMin.set(min);
        this.storeNumber('cms.msg.awayAfterMin', min);
        this.armIdleTimer();
    }

    // -- Auto-away idle tracking ---------------------------------------------
    // Activity anywhere (pointer/keyboard/wheel/touch, or the tab regaining
    // focus) re-arms an idle timer; on expiry we flip an available status to
    // `away`. It NEVER overrides a manual busy/offline/away -- only the
    // online/unset "available" state auto-transitions, and only an auto-set
    // `away` is auto-reverted on the next activity. Scoped to this page's
    // lifetime (torn down on destroy).

    private setupIdleTracking(): void {
        this.lastActivityAt = Date.now();
        this.armIdleTimer();
        const opts: AddEventListenerOptions = { passive: true, capture: true };
        for (const ev of this.ACTIVITY_EVENTS) {
            document.addEventListener(ev, this.onActivity, opts);
        }
        this.visibilityHandler = () => {
            if (document.visibilityState === 'visible') {
                this.onActivity();
            }
        };
        document.addEventListener('visibilitychange', this.visibilityHandler);
    }

    private teardownIdleTracking(): void {
        if (this.idleTimer) {
            clearTimeout(this.idleTimer);
            this.idleTimer = null;
        }
        const opts: AddEventListenerOptions = { capture: true };
        for (const ev of this.ACTIVITY_EVENTS) {
            document.removeEventListener(ev, this.onActivity, opts);
        }
        if (this.visibilityHandler) {
            document.removeEventListener('visibilitychange', this.visibilityHandler);
            this.visibilityHandler = undefined;
        }
    }

    private readonly ACTIVITY_EVENTS: readonly string[] = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'];

    /** Bound so add/removeEventListener target the same reference. */
    private readonly onActivity = (): void => {
        if (this.myStatus() === 'away') {
            // Away is AUTO-only, so any genuine activity (pointer/keyboard/wheel/
            // touch) or the tab regaining focus means I'm present again -- clear it.
            // This also un-sticks an `away` that was seeded from a prior session on
            // reload (the in-memory `autoAway` flag resets to false on reload, which
            // was the "opened the chat but still Away" bug). Never fights a manual
            // pick -- busy/offline are not reverted here.
            this.autoAway = false;
            this.setStatusInternal('online');
            this.lastActivityAt = Date.now();
            this.armIdleTimer();
            return;
        }
        const now = Date.now();
        if (now - this.lastActivityAt < 2000) {
            return; // throttle re-arm on high-frequency events (pointermove/wheel)
        }
        this.lastActivityAt = now;
        this.armIdleTimer();
    };

    private armIdleTimer(): void {
        if (this.idleTimer) {
            clearTimeout(this.idleTimer);
        }
        this.idleTimer = setTimeout(() => this.goAutoAway(), this.awayAfterMin() * 60_000);
    }

    private goAutoAway(): void {
        const s = this.myStatus();
        // Only from the available state -- never clobber a manual away/busy/offline.
        if (s === null || s === 'online') {
            this.autoAway = true;
            this.setStatusInternal('away');
        }
    }

    /** Set my status WITHOUT the manual-pick side effects (no menu close / list reload). */
    private setStatusInternal(status: string): void {
        if (this.myStatus() === status) {
            return;
        }
        this.myStatus.set(status);
        this.api.setStatus(status).subscribe({
            error: () => { /* transient — the presence poll + next transition self-heal */ },
        });
    }

    // -- Resizable composer --------------------------------------------------

    onGripDown(ev: PointerEvent): void {
        this.resizeStartY = ev.clientY;
        // Never dragged before: the drag starts from the height the input has now.
        this.resizeStartH = this.composerH()
            ?? (this.composerEl()?.nativeElement.querySelector('.cms-editor__mount, .cms-editor__source') as HTMLElement | null)?.offsetHeight
            ?? 168;
        this.resizing.set(true);
        try {
            (ev.target as HTMLElement).setPointerCapture(ev.pointerId);
        } catch { /* no active pointer (e.g. synthetic event) — drag still tracks via move/up */ }
        ev.preventDefault();
    }

    onGripMove(ev: PointerEvent): void {
        if (!this.resizing()) {
            return;
        }
        // Drag UP (clientY decreases) -> taller composer.
        this.composerH.set(this.clampComposerH(this.resizeStartH + (this.resizeStartY - ev.clientY)));
    }

    onGripUp(ev: PointerEvent): void {
        if (!this.resizing()) {
            return;
        }
        this.resizing.set(false);
        try {
            (ev.target as HTMLElement).releasePointerCapture(ev.pointerId);
        } catch { /* capture already released */ }
        const chosen = this.composerH();
        if (chosen !== null) {
            this.storeNumber('cms.msg.composerH', chosen);
        }
    }

    /** The ceiling a person chose before on this device, or null when they never dragged the grip. */
    private storedComposerH(): number | null {
        const none = -1;
        const stored = this.readStoredNumber('cms.msg.composerH', none);
        return stored === none ? null : this.clampComposerH(stored);
    }

    private clampComposerH(h: number): number {
        return Math.min(this.COMPOSER_MAX_H, Math.max(this.COMPOSER_MIN_H, Math.round(h)));
    }

    // -- localStorage helpers (per-device UI prefs) --------------------------

    private readStoredNumber(key: string, fallback: number): number {
        try {
            const raw = localStorage.getItem(key);
            if (raw === null) {
                return fallback;
            }
            const n = Number(raw);
            return Number.isFinite(n) ? n : fallback;
        } catch {
            return fallback; // private mode / disabled storage
        }
    }

    private storeNumber(key: string, value: number): void {
        try {
            localStorage.setItem(key, String(value));
        } catch { /* quota / private mode — non-fatal */ }
    }

    statusColor(status: string | null): string {
        return this.STATUSES.find(s => s.value === status)?.color ?? 'var(--cms-text-muted, #4b5563)';
    }

    statusLabel(status: string | null): string {
        return this.STATUSES.find(s => s.value === status)?.label ?? 'Set status';
    }

    /** Human-readable presence for the thread header (`online` reads as "Active"). */
    presenceLabel(status: string | null): string {
        switch (status) {
            case 'online': return 'Active';
            case 'away':   return 'Away';
            case 'busy':   return 'Busy';
            default:       return '';
        }
    }

    /** One-shot guard: only the FIRST status sync (fresh page mount) reverts a stale away. */
    private firstStatusSync = true;

    /**
     * Seed `myStatus` from my participant in any loaded conversation (so a reload
     * reflects the persisted status). Leaves the current value when none is found.
     */
    private syncMyStatus(): void {
        const me = this.meId;
        for (const c of this.conversations()) {
            const mine = (c.participants ?? []).find(p => p.userId === me);
            if (mine?.presenceStatus != null) {
                this.myStatus.set(mine.presenceStatus);
                break;
            }
        }
        // On the FIRST sync after mount, a seeded `away` is a stale auto-away from a
        // prior session -- the user just navigated here, so show them present at once
        // (no "Away" flash). Later syncs (background polls) skip this, so a genuine
        // idle-away on THIS device is preserved until the user actually returns.
        if (this.firstStatusSync) {
            this.firstStatusSync = false;
            if (this.myStatus() === 'away' && document.visibilityState === 'visible') {
                this.autoAway = false;
                this.setStatusInternal('online');
            }
        }
    }

    isMine(m: ChatMessageDto): boolean {
        const mine = this.myParticipantId();
        return mine !== null && m.senderParticipantId === mine;
    }

    isHtml(m: ChatMessageDto): boolean {
        return m.bodyFormat === 'html' && !!m.body;
    }

    /**
     * Insert an emoji into the composer at the caret. The `<coolms-editor>`
     * is a black box with no imperative insert API, so we reach the one
     * contenteditable it mounts, focus it, and use `execCommand('insertText')` --
     * ProseMirror observes the resulting input event and emits `contentChange`,
     * keeping `composerHtml` in sync and the caret in place. Fallback (rare --
     * execCommand is unsupported): append to the model + force a clean re-mount.
     */
    insertEmoji(emoji: string): void {
        const host = this.composerEl()?.nativeElement;
        const editable = host?.querySelector('[contenteditable="true"]') as HTMLElement | null;
        let inserted = false;
        if (editable) {
            editable.focus();
            try {
                inserted = document.execCommand('insertText', false, emoji);
            } catch {
                inserted = false;
            }
        }
        if (!inserted) {
            // Model-level fallback: append the emoji and re-mount the editor so
            // it re-parses (Tiptap normalises a trailing text node into the doc).
            this.composerHtml.update(h => h + emoji);
            this.composerKey.update(k => String(Number(k) + 1));
        }
    }

    // -- @-mentions ---------------------------------------------------------

    /** Does message `m` @-mention the CURRENT user? Drives the bubble highlight. */
    mentionsMe(m: ChatMessageDto): boolean {
        return mentionsUser(m, this.meId);
    }

    /**
     * On each composer edit, detect a live `@query` immediately before the caret
     * and open the typeahead (else close it). The `<coolms-editor>` is a black
     * box, so we read the native Selection of its contenteditable. A matched query
     * also kicks off a debounced DIRECTORY search (mention-anyone, v2).
     */
    private updateMentionMenu(): void {
        const before = this.textBeforeCaret();
        // A mention token is `@` (at string start or after whitespace) + up to 30
        // name chars, sitting right at the caret with no intervening space.
        const match = null === before ? null : /(?:^|\s)@([\p{L}\p{N}._-]{0,30})$/u.exec(before);
        if (null === match) {
            this.closeMentionMenu();
            return;
        }
        this.mentionQuery.set(match[1]);
        this.mentionActiveIndex.set(0);
        this.mentionMenuOpen.set(true);
        this.queueMentionSearch(match[1]);
    }

    /**
     * The text of the caret's own text node, up to the caret -- what both
     * typeaheads match their trigger against. NULL when there is no usable
     * caret (no selection, a range rather than a caret, or a caret outside the
     * editor), which both callers treat as "no trigger".
     *
     * The `<coolms-editor>` is a black box, so this reads the native Selection
     * of its contenteditable rather than any editor API.
     */
    private textBeforeCaret(): string | null {
        const host = this.composerEl()?.nativeElement;
        const editable = host?.querySelector('[contenteditable="true"]') as HTMLElement | null;
        const sel = window.getSelection();
        if (!editable || !sel || sel.rangeCount === 0 || !sel.isCollapsed) {
            return null;
        }
        const range = sel.getRangeAt(0);
        const node = range.startContainer;
        if (node.nodeType !== Node.TEXT_NODE || !editable.contains(node)) {
            return null;
        }

        return (node.textContent ?? '').slice(0, range.startOffset);
    }

    /**
     * The `#...` half of the same trick -- a channel handle being typed
     * right at the caret opens the channel typeahead.
     *
     * Handles are lowercase kebab-case, so the pattern is narrow on purpose: a
     * `#` followed by anything else (a heading, `#1`, a colour) is not a
     * reference and must not pop a menu over what you are writing.
     */
    private updateChannelMenu(): void {
        const query = channelTriggerAt(this.textBeforeCaret());
        if (null === query) {
            this.closeChannelMenu();
            return;
        }
        // Only fetch once -- the browse panel shares this signal, so it is often
        // already populated.
        if (this.channels().length === 0 && !this.loadingChannels()) {
            this.loadChannels();
        }
        this.channelQuery.set(query);
        this.channelActiveIndex.set(0);
        this.channelMenuOpen.set(true);
    }

    private closeChannelMenu(): void {
        if (this.channelMenuOpen()) {
            this.channelMenuOpen.set(false);
        }
        this.channelQuery.set('');
    }

    onChannelMouseDown(ev: Event, c: ChatChannelDto): void {
        ev.preventDefault();
        this.pickChannelRef(c);
    }

    /**
     * Insert `#handle ` at the active `#query`.
     *
     * Nothing is recorded in a draft the way a mention is: a channel reference
     * needs no snapshot, because the handle IS the identity and it never
     * changes. That is the whole reason the slug exists rather than the title.
     */
    pickChannelRef(c: ChatChannelDto): void {
        const slug = c.slug;
        if (!slug) {
            return;
        }
        const html = this.composerHtml();
        const token = '#' + this.channelQuery();
        const idx = html.lastIndexOf(token);
        if (idx >= 0) {
            this.composerHtml.set(html.slice(0, idx) + '#' + slug + '&nbsp;' + html.slice(idx + token.length));
            this.composerKey.update(k => String(Number(k) + 1));
        }
        this.closeChannelMenu();
    }

    /** Debounced directory search feeding {@link mentionDirectory} (mention-anyone, v2). */
    private queueMentionSearch(query: string): void {
        if (this.mentionSearchTimer) {
            clearTimeout(this.mentionSearchTimer);
        }
        const q = query.trim();
        if (q === '') {
            // A bare `@` searches the DIRECTORY for nothing -- there is no query to
            // send -- but the menu still opens, and it is not empty: `mentionCandidates`
            // lists this conversation's own members, which is who you almost always
            // mean. Before this path left the menu blank, so `@` looked broken
            // until you typed a letter, which is exactly what was reported.
            this.mentionDirectory.set([]);
            return;
        }
        this.mentionSearchTimer = setTimeout(() => {
            this.mentionSearchSub?.unsubscribe();
            this.mentionSearchSub = this.api.searchUsers(q).subscribe(users => this.mentionDirectory.set(users));
        }, 200);
    }

    private closeMentionMenu(): void {
        if (this.mentionMenuOpen()) {
            this.mentionMenuOpen.set(false);
        }
        this.mentionQuery.set('');
        this.mentionDirectory.set([]);
        if (this.mentionSearchTimer) {
            clearTimeout(this.mentionSearchTimer);
            this.mentionSearchTimer = null;
        }
        this.mentionSearchSub?.unsubscribe();
        this.mentionSearchSub = null;
    }

    /** Mouse-pick: prevent the default focus steal so the editor keeps its caret. */
    onMentionMouseDown(ev: Event, c: MentionCandidate): void {
        ev.preventDefault();
        this.pickMention(c);
    }

    /**
     * Insert `@name ` at the active `@query` and record the drafted mention. For a
     * NON-member picked by the owner of a group, ALSO surface the "add to
     * conversation?" prompt (mention-anyone v2) -- the mention itself is cosmetic
     * until they're added (a non-member can't read the conversation), so the prompt
     * offers to pull them in. In a DM / for a non-owner, only the cosmetic mention
     * lands. Also called from the keyboard handler.
     */
    pickMention(c: MentionCandidate): void {
        const name = (c.displayName || 'user').trim();
        this.insertMentionToken(name);
        this.mentionDraft.update(prev => {
            const map = new Map(prev);
            map.set(c.userId, name);
            return map;
        });
        const offerAdd = !c.inConversation && this.canAddMention();
        this.closeMentionMenu();
        if (offerAdd) {
            this.mentionAddPrompt.set({ userId: c.userId, name });
        }
    }

    /**
     * Replace the trailing `@query` in the MODEL (not the live editor DOM -- a click
     * on the popover drops ProseMirror's selection and its node recycling makes DOM
     * ranges unreliable) with `@name&nbsp;`, then re-mount the editor. The token is
     * the last `@query` in the composer HTML (the typeahead only matches at the
     * caret, which sits at the end).
     */
    private insertMentionToken(name: string): void {
        const html = this.composerHtml();
        const token = '@' + this.mentionQuery();
        const idx = html.lastIndexOf(token);
        if (idx < 0) {
            return;
        }
        const next = html.slice(0, idx) + '@' + this.escapeHtml(name) + '&nbsp;' + html.slice(idx + token.length);
        this.composerHtml.set(next);
        this.composerKey.update(k => String(Number(k) + 1));
    }

    /** Owner accepts the "add {name}?" prompt -> pull the mentioned user into the group. */
    confirmAddMention(): void {
        const prompt = this.mentionAddPrompt();
        const id = this.selectedId();
        this.mentionAddPrompt.set(null);
        if (!prompt || !id) {
            return;
        }
        this.api.addParticipants(id, [prompt.userId], this.shareHistoryOnAdd()).subscribe({
            next: conv => this.applyConversation(conv),
            error: (err: unknown) => this.failIn(id, refusalWords(err)),
        });
    }

    /** Dismiss the "add to conversation?" prompt (the mention stays as a cosmetic reference). */
    dismissAddMention(): void {
        this.mentionAddPrompt.set(null);
    }

    /**
     * The drafted mentions whose `@label` still appears in the outgoing body (so
     * deleting a mention token before send drops it), each `{userId, label}`.
     */
    private resolveOutgoingMentions(html: string): MentionRef[] {
        const draft = this.mentionDraft();
        if (draft.size === 0) {
            return [];
        }
        const text = (html || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ');
        const out: MentionRef[] = [];
        draft.forEach((label, userId) => {
            if (text.includes('@' + label)) {
                out.push({ userId, label });
            }
        });
        return out;
    }

    /** A plain body as its words and links. */
    protected readonly bodyRuns = messageRuns;

    /**
     * A message body with its `@label` mention tokens wrapped in a tint span. The
     * labels come from the message's OWN stored `mentions` (snapshotted at send),
     * so it tints member AND non-member ("mention anyway") references and stays
     * correct if a name later changes. Angular re-sanitises at the `[innerHTML]`
     * binding.
     */
    renderMentions(m: ChatMessageDto): string {
        // Addresses last, in the text that is neither a mention nor a channel: the markup written here stays whole.
        let html = linkifyChannelRefs(m.body ?? '', this.channels());
        const refs = m.mentions ?? [];
        if (!refs.length) {
            return linkedMessageHtml(html);
        }
        // The server sanitiser encodes `@` as a numeric entity (e.g. `&;`) in the
        // stored HTML body, so a literal-`@` regex never matches. Decode the `@`
        // entities back before matching -- `@` is safe punctuation, so this doesn't
        // weaken the already-sanitised markup. (A label may itself contain `@`, e.g.
        // an email, so both the trigger and in-label `@`s decode.)
        html = html.replace(/&(?:#0*64|#x0*40|commat);/gi, '@');
        // Longest label first so a short label can't clobber a longer one.
        const labels = [...new Set(refs.map(r => r.label).filter(Boolean))].sort((a, b) => b.length - a.length);
        for (const label of labels) {
            // Match + inject the HTML-escaped form (the composer escaped it into the
            // body); the escaped label is safe to inject verbatim.
            const esc = this.escapeHtml(label);
            const pattern = new RegExp('@' + this.escapeRegExp(esc) + '(?![\\p{L}\\p{N}])', 'gu');
            html = html.replace(pattern, () => `<span class="msg__mention">@${esc}</span>`);
        }
        return linkedMessageHtml(html);
    }

    /**
     * Turn `#handle` into a clickable channel reference.
     *
     *  Only handles this client has actually RESOLVED are wrapped. A `#word`
     * that matches no channel stays plain text -- a reference that looks live and
     * goes nowhere is worse than one that was never offered. It also means the
     * injected markup is built from a slug taken from the channel LIST, never
     * from message content, so nothing an author writes can reach the DOM
     * through this path.
     */
    /** Avatar view-model for a mention-typeahead candidate (photo, else colored initials). */
    candidateAvatar(c: MentionCandidate): ChatAvatarUser {
        return avatarUserFor(c.displayName, c.userId, c.avatarUrl);
    }

    private escapeHtml(s: string): string {
        return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    private escapeRegExp(s: string): string {
        return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    reloadList(): void {
        // Only show the full "Loading..." placeholder on the INITIAL load. A live
        // background refresh (the `watchUser` nudge -- e.g. a dropped call posting
        // its "Call cancelled" system messages) already has rows on screen, so
        // flashing the whole list to "Loading..." and back reads as a jarring
        // reload/jitter. Rows are keyed by `c.id`, so a silent `conversations.set`
        // updates them in place with no flash.
        if (this.conversations().length === 0) {
            this.loadingList.set(true);
        }
        // Re-read what is CURRENTLY on screen, not just the first page:
        // a refresh that dropped back to one page would erase every "Load more"
        // the user had clicked -- and this runs on a live nudge, mid-scroll.
        const want = refreshWindow(this.CONV_PAGE, this.conversations().length);
        this.api.listConversations(want).subscribe({
            next: list => {
                this.applyInboxPage(firstInboxPage(list, want));
                this.loadingList.set(false);
                this.applyPreselect();
                this.syncMyStatus();
            },
            error: () => { this.fail('Could not load your conversations.'); this.loadingList.set(false); },
        });
    }

    /** Append the next page of inbox rows -- the rules live in `inbox-paging.util`. */
    loadMoreConversations(): void {
        if (this.loadingMoreConversations() || !this.hasMoreConversations()) {
            return;
        }
        this.loadingMoreConversations.set(true);
        this.api.listConversations(this.CONV_PAGE, this.convAfter).subscribe({
            next: list => {
                this.loadingMoreConversations.set(false);
                this.applyInboxPage(nextInboxPage(this.inboxPage(), list, this.CONV_PAGE));
            },
            error: () => { this.loadingMoreConversations.set(false); },
        });
    }

    /** The paging state, reassembled from the signals that hold it. */
    private inboxPage(): InboxPage<ChatConversationDto> {
        return { rows: this.conversations(), after: this.convAfter, hasMore: this.hasMoreConversations() };
    }

    private applyInboxPage(page: InboxPage<ChatConversationDto>): void {
        this.conversations.set([...page.rows]);
        this.convAfter = page.after;
        this.hasMoreConversations.set(page.hasMore);
    }

    /**
     * The address named this conversation, or none: a conversation is opened once it is read (see
     * {@link applyPreselect}); none closes the open one, the focus on its row.
     */
    private followAddress(id: string | null): void {
        this.addressId = id;
        if (id !== null) {
            this.arrivedWithId = true;
        }
        if (id === null) {
            this.addedEntry = false;
            this.pendingPreselect = null;
            if (this.selectedId() !== null) {
                this.closeConversation();
            }
            return;
        }
        this.pendingPreselect = id;
        this.applyPreselect();
    }

    /**
     * The page arrived at the list alone and the person last opened this conversation (or none): on a desktop it opens,
     * the address naming it in place; on a phone its row is marked in the list. Anything opened or named since
     * leaves it. A conversation no longer read opens nothing and says nothing (see {@link applyPreselect}).
     */
    private arrivedAtList(id: string | null): void {
        if (id === null || this.addressId !== null || this.selectedId() !== null) {
            return;
        }
        if (this.phone()) {
            this.lastOpenedId.set(id);
            return;
        }
        void this.router.navigate(chatCommands(id), { replaceUrl: true });
    }

    /**
     * Writes the open conversation into the address: one opened from the list alone is an entry of its own in the
     * history; one opened in place of another replaces that one's entry.
     */
    private writeAddress(id: string): void {
        if (this.addressId === id) {
            return;
        }
        const replace = this.addressId !== null;
        this.addressId = id;
        if (!replace) {
            this.addedEntry = true;
        }
        void this.router.navigate(chatCommands(id), { replaceUrl: replace });
    }

    /** The list alone in the address, in place of the entry naming a conversation. */
    private dropAddress(): void {
        if (this.addressId === null) {
            return;
        }
        this.addressId = null;
        this.addedEntry = false;
        void this.router.navigate(chatCommands(null), { replaceUrl: true });
    }

    /**
     * Honor a pending conversation the address names once the conversation list
     * contains it -- open that thread. Re-runs after each list load and on every
     * address change (see the ctor), so it works both on first arrival and while
     * already on the page.
     */
    private applyPreselect(): void {
        const id = this.pendingPreselect;
        if (id === null) {
            return;
        }
        if (!this.conversations().some(c => c.id === id)) {
            //  Since the inbox is PAGED, "not in the list" no longer
            // means "not loaded yet" -- a deep-link to an older conversation may
            // sit pages down and no amount of re-listing will surface it. Fetch
            // that ONE row and drop it in. A 404 is the honest answer for a
            // conversation the caller is not a member of; drop the pending id so
            // the next list load doesn't ask again.
            // Guarded by the id, not a bare flag: a plain "already fetching" would
            // make an address change land while an earlier fetch was in flight and be
            // dropped on the floor.
            if (this.preselectFetchingId === id) {
                return;
            }
            this.preselectFetchingId = id;
            this.api.getConversation(id).subscribe({
                next: conv => {
                    this.clearPreselectFetch(id);
                    if (!this.conversations().some(c => c.id === conv.id)) {
                        this.conversations.set([conv, ...this.conversations()]);
                    }
                    this.applyPreselect();
                },
                error: () => {
                    this.clearPreselectFetch(id);
                    // Only abandon the deep-link we were actually chasing -- the URL
                    // may have moved on to a different conversation since.
                    if (this.pendingPreselect === id) {
                        this.pendingPreselect = null;
                    }
                    // A conversation not read leaves the address too, in place: the list alone.
                    if (this.addressId === id && this.selectedId() !== id) {
                        this.dropAddress();
                    }
                },
            });
            return;
        }
        this.pendingPreselect = null;
        if (this.selectedId() !== id) {
            this.select(id);
        }
    }

    /**
     * The conversation id {@link applyPreselect} currently has a one-row fetch out
     * for -- it must not re-fire that fetch on every list load, and must not block
     * a fetch for a DIFFERENT id.
     */
    private preselectFetchingId: string | null = null;

    private clearPreselectFetch(id: string): void {
        if (this.preselectFetchingId === id) {
            this.preselectFetchingId = null;
        }
    }

    select(id: string): void {
        if (this.selectedId() === id) {
            return;
        }
        // The thread panel is the conversation left's: it closes, its reply kept as that thread's draft.
        if (this.openThreadRoot() !== null) {
            this.closeThread();
        }
        this.selectedId.set(id);
        this.messages.set([]);
        // The composer's draft moves with the conversation (draftFollowsConversation).
        this.mentionAddPrompt.set(null);
        this.closeMentionMenu();
        this.showEmoji.set(false);
        this.showMembers.set(false);
        this.clearTyping();
        this.lastSeq = 0;
        this.hasMoreOlder.set(false);
        this.loadingOlder.set(false);
        // Reset the pinned bar for the newly-opened conversation, then load it.
        this.pinnedMessages.set([]);
        this.pinnedOpen.set(false);
        this.loadThread();
        this.loadPinned(id);
        this.startPolling();
        // Marking read happens once the messages ARRIVE ({@link applyMessages}) --
        // not here. At this point `lastSeq` is 0 and the only seq to hand
        // is the conversation row's, which is the SERVER's high-water: claiming
        // it would mark messages this client has not fetched, and tell their
        // senders "Read". An EXCLUDED (read-only) viewer is skipped there too --
        // they cannot read new messages, and the server gates a non-member
        // mark-read anyway.
        const opened = this.selected();
        // Seed the read-receipt cursors from the peers' persisted values so a
        // re-opened thread shows "Read" without waiting for a fresh nudge.
        this.peerReadSeqs.set(peerReadCursors(opened?.participants, this.meId));
        this.lastOpenedId.set(null);
        this.lastOpened.remember(id);
        this.writeAddress(id);
    }

    /**
     * The phone's Back, through the history as the browser's Back: the entry this page added is left, else the list
     * alone replaces the address. The address closing the conversation returns the focus to its row.
     */
    backToList(): void {
        if (this.addressId === null) {
            this.closeConversation();
            return;
        }
        if (this.addedEntry) {
            this.addedEntry = false;
            this.location.back();
            return;
        }
        this.dropAddress();
        this.closeConversation();
    }

    /**
     * Closes the open conversation, so the list stands in its place, and puts the focus on the conversation's row
     * once the list is drawn.
     */
    private closeConversation(): void {
        const id = this.selectedId();
        if (id === null) {
            return;
        }
        this.closeThread();
        this.selectedId.set(null);
        this.messages.set([]);
        this.mentionAddPrompt.set(null);
        this.closeMentionMenu();
        this.showEmoji.set(false);
        this.showMembers.set(false);
        this.clearTyping();
        this.stopPolling();
        afterNextRender({
            write: () => {
                const row = Array.from(this.host.querySelectorAll<HTMLElement>('.msg__row[data-conversation]'))
                    .find(r => r.dataset['conversation'] === id);
                row?.focus();
            },
        }, { injector: this.injector });
    }

    /** Forgets who was typing (another conversation opened, or this one left) and its timer. */
    private clearTyping(): void {
        this.typing.set(createTyping());
        if (this.typingTimer) {
            clearTimeout(this.typingTimer);
            this.typingTimer = null;
        }
    }

    toggleNew(): void {
        const next = !this.showNew();
        this.showNew.set(next);
        if (next) {
            this.showChannels.set(false);
        } else {
            this.resetNew();
        }
    }

    toggleEmoji(): void {
        this.showEmoji.update(v => !v);
    }

    /**
     * A user was picked in the "New" composer -- add them as a member chip
     * (deduped). The picker resets to its placeholder after each pick (it never
     * gets its `value` fed back), so the next selection appends another member.
     * The chip label resolves best-effort in the background; it renders "..."
     * until then and degrades to the id if the lookup fails.
     */
    onUserPicked(userId: string): void {
        if (!userId || this.groupMembers().some(m => m.id === userId)) {
            return;
        }
        this.groupMembers.update(list => [...list, { id: userId, label: '…' }]);
        this.api.resolveUserLabel(userId).subscribe(label => {
            this.groupMembers.update(list =>
                list.map(m => (m.id === userId ? { id: userId, label } : m)),
            );
        });
    }

    /** Drop a picked member from the "New" composer. */
    removeMember(userId: string): void {
        this.groupMembers.update(list => list.filter(m => m.id !== userId));
    }

    /**
     * Start the conversation the "New" composer describes: a single member opens
     * (or reuses) the 1:1 DM ({@link MessagesService.openDirect}, idempotent);
     * two-or-more mints a fresh group with the optional title
     * ({@link MessagesService.openGroup}). On success the new/returned
     * conversation is selected and the composer resets.
     */
    startConversation(): void {
        const members = this.groupMembers();
        if (members.length === 0 || this.starting()) {
            return;
        }
        const ids = members.map(m => m.id);
        const title = this.groupTitle().trim();
        this.starting.set(true);

        const req$ = ids.length === 1
            ? this.api.openDirect(ids[0])
            : this.api.openGroup(ids, title || null);

        req$.subscribe({
            next: conv => {
                this.starting.set(false);
                this.resetNew();
                if (!this.conversations().some(c => c.id === conv.id)) {
                    this.conversations.set([conv, ...this.conversations()]);
                }
                this.select(conv.id);
                this.reloadList();
            },
            error: (err: unknown) => {
                this.starting.set(false);
                this.fail(refusalWords(err));
            },
        });
    }

    /**
     * Create a PUBLIC channel from the "New" composer's channel mode
     * (Chat-channels arc). Mints the channel, drops it into the inbox, selects
     * it, and closes the composer.
     */
    startChannel(): void {
        const title = this.channelName().trim();
        if (!title || this.starting()) {
            return;
        }
        this.starting.set(true);
        this.api.createChannel(title).subscribe({
            next: conv => {
                this.starting.set(false);
                this.resetNew();
                if (!this.conversations().some(c => c.id === conv.id)) {
                    this.conversations.set([conv, ...this.conversations()]);
                }
                this.select(conv.id);
                this.reloadList();
            },
            error: () => {
                this.starting.set(false);
                this.fail('Could not create the channel.');
            },
        });
    }

    /**
     * Open the current user's "message yourself" NOTES conversation from
     * the "New" composer -- idempotent server-side ({@link MessagesService.openSelfNotes}),
     * so it either reuses the existing notes room or mints it. Drops it into the
     * inbox, selects it, and closes the composer.
     */
    startSelfNotes(): void {
        if (this.starting()) {
            return;
        }
        this.starting.set(true);
        this.api.openSelfNotes().subscribe({
            next: conv => {
                this.starting.set(false);
                this.resetNew();
                if (!this.conversations().some(c => c.id === conv.id)) {
                    this.conversations.set([conv, ...this.conversations()]);
                }
                this.select(conv.id);
                this.reloadList();
            },
            error: () => {
                this.starting.set(false);
                this.fail('Could not open your notes.');
            },
        });
    }

    /** Clear + close the "New" composer. */
    private resetNew(): void {
        this.showNew.set(false);
        this.groupMembers.set([]);
        this.groupTitle.set('');
        this.newMode.set('people');
        this.channelName.set('');
    }

    // -- Public channels browse (Chat-channels arc CH2) ----------------------

    /** Toggle the public-channel browse panel; loads the list on open. */
    toggleChannels(): void {
        const next = !this.showChannels();
        this.showChannels.set(next);
        if (next) {
            this.showNew.set(false);
            this.loadChannels();
        }
    }

    /** Fetch the public channels discovery list (`GET /chat/channels`). */
    loadChannels(): void {
        this.loadingChannels.set(true);
        this.api.listChannels().subscribe({
            next: rows => {
                this.channels.set(rows);
                this.loadingChannels.set(false);
            },
            error: () => {
                this.channels.set([]);
                this.loadingChannels.set(false);
                this.fail('Could not load channels.');
            },
        });
    }

    /** Open self-join a public channel from the browse list, then open its thread. */
    joinChannel(ch: ChatChannelDto): void {
        this.api.joinChannel(ch.id).subscribe({
            next: conv => {
                // Flip the browse row to "joined" + drop the channel into the inbox.
                this.channels.update(list => list.map(c => (c.id === ch.id ? { ...c, joined: true } : c)));
                if (!this.conversations().some(c => c.id === conv.id)) {
                    this.conversations.set([conv, ...this.conversations()]);
                }
                this.showChannels.set(false);
                this.select(conv.id);
                this.reloadList();
            },
            error: () => this.fail('Could not join the channel.'),
        });
    }

    /** Open a channel the user has already joined (from the browse list). */
    openChannel(ch: ChatChannelDto): void {
        this.showChannels.set(false);
        this.select(ch.id);
    }

    /**
     * A `#handle` in a rendered message was clicked.
     *
     * Delegated from the bubble because the reference lives inside sanitised
     * `[innerHTML]`, where there is no Angular binding to attach to.
     *
     *  The handle is read from the element's TEXT, not from a `data-` attribute:
     * Angular's HTML sanitizer keeps `class` but STRIPS `data-*`, so the obvious
     * `data-chan="..."` arrives as null and every click silently does nothing. The
     * text is the slug anyway -- {@see linkifyChannelRefs} writes both from the
     * same value, and only for a channel it already resolved.
     *
     * A channel you are IN opens. One you are not in opens the browse panel
     * instead of silently doing nothing -- joining is a decision, not a
     * side-effect of clicking a word in someone else's sentence.
     */
    onBodyClick(ev: Event): void {
        const el = ev.target as HTMLElement | null;
        if (!el?.classList.contains('msg__chanref')) {
            return;
        }
        const slug = (el.textContent ?? '').replace(/^#/, '');
        if ('' === slug) {
            return;
        }
        ev.preventDefault();
        const channel = this.channels().find(c => c.slug === slug);
        if (!channel) {
            return;
        }
        if (channel.joined) {
            this.select(channel.id);
            return;
        }
        this.showChannels.set(true);
        this.showNew.set(false);
    }

    // -- Group members panel (G2) --------------------------------------------

    toggleMembers(): void {
        this.showMembers.update(v => !v);
    }

    /** Avatar view-model for a participant row in the members panel. */
    memberAvatar(p: ConversationParticipantDto): ChatAvatarUser {
        return avatarUserFor(p.displayName ?? null, p.userId ?? p.participantId, p.avatarUrl);
    }

    /**
     * Owner picked a user to add to the group. Skips an existing member; on
     * success the endpoint returns the conversation with refreshed participants,
     * which we merge into the list so the panel updates in place.
     */
    onMemberPicked(userId: string): void {
        const id = this.selectedId();
        if (!id || !userId || this.members().some(m => m.userId === userId)) {
            return;
        }
        this.api.addParticipants(id, [userId], this.shareHistoryOnAdd()).subscribe({
            next: conv => this.applyConversation(conv),
            error: (err: unknown) => {
                this.failIn(id, refusalWords(err));
            },
        });
    }

    /** Owner removes a member (204 -> refetch the conversation to refresh the panel). */
    removeGroupMember(userId: string | null): void {
        const id = this.selectedId();
        if (!id || !userId) {
            return;
        }
        this.api.removeParticipant(id, userId).subscribe({
            next: () => this.api.getConversation(id).subscribe({ next: conv => this.applyConversation(conv) }),
            error: (err: unknown) => {
                this.failIn(id, refusalWords(err));
            },
        });
    }

    /** A member leaves the group themselves -> drop it from the inbox + deselect. */
    leaveGroup(): void {
        const id = this.selectedId();
        const me = this.meId;
        if (!id || !me) {
            return;
        }
        this.api.removeParticipant(id, me).subscribe({
            next: () => {
                this.showMembers.set(false);
                this.selectedId.set(null);
                this.dropAddress();
                this.conversations.set(this.conversations().filter(c => c.id !== id));
            },
            error: (err: unknown) => {
                this.failIn(id, refusalWords(err));
            },
        });
    }

    /** Replace a conversation in the inbox list with a fresh (re-enriched) copy. */
    private applyConversation(conv: ChatConversationDto): void {
        this.conversations.update(list => list.map(c => (c.id === conv.id ? conv : c)));
    }

    // -- Conversation-row context menu (membership semantics) ----------------

    /**
     * Open the right-click menu on a conversation row, at the cursor, in the app's one shared context menu.
     *
     * Mark as read is not offered to an EXCLUDED viewer: MarkRead refuses a participant who has left, and the row's
     * badge would clear here while the topbar's count stayed put. An action that cannot succeed is not on the menu.
     * With nothing to offer, no menu opens.
     */
    onRowContextMenu(event: MouseEvent, conv: ChatConversationDto): void {
        const items: ContextMenuItem[] = [];
        if (this.unreadCount(conv) > 0 && conv.viewerState === 'active') {
            items.push({ id: 'mark-read', label: 'Mark as read', icon: 'check2-all' });
        }
        if (conv.viewerState === 'active') {
            items.push({ id: 'mute', label: conv.viewerMuted ? 'Unmute' : 'Mute', icon: conv.viewerMuted ? 'bell' : 'bell-slash' });
        }
        if (conv.viewerState === 'excluded') {
            items.push({ id: 'leave', label: 'Remove from list', icon: 'x-circle', danger: true });
        } else if (this.ctxCanLeave(conv)) {
            items.push({ id: 'leave', label: 'Leave ' + (conv.visibility === 'public' ? 'channel' : 'group'), icon: 'box-arrow-left', danger: true });
        }
        this.contextMenu.open(event, items, id => {
            if (id === 'mark-read') {
                this.ctxMarkRead(conv);
            } else if (id === 'mute') {
                this.ctxToggleMute(conv);
            } else if (id === 'leave') {
                this.ctxLeave(conv);
            }
        });
    }

    /**
     * Whether the context menu should offer "Leave group/channel" for this row --
     * only for an ACTIVE member of a group/channel who is NOT its Owner (the owner
     * must transfer ownership first, so we don't offer them a dead action).
     */
    ctxCanLeave(conv: ChatConversationDto): boolean {
        if (conv.kind !== 'group' || conv.viewerState === 'excluded') {
            return false;
        }
        const me = this.meId;
        const mine = (conv.participants ?? []).find(p => p.userId === me);
        // Active member (present in the roster) and not the owner.
        return !!mine && mine.role !== 'owner';
    }

    /**
     * Mark a conversation read from the context menu (clears its unread badge).
     *
     * This one DOES claim the server's `lastSeq`, and should: the user
     * explicitly asked for the badge gone without opening the conversation, so
     * "I have read everything in it" is precisely what they mean. Everywhere
     * else the claim is what this client actually received.
     */
    ctxMarkRead(conv: ChatConversationDto): void {
        this.markConversationRead(conv.id, conv.lastSeq ?? 0);
    }

    /**
     * Toggle MUTE from the context menu -- optimistic: patch `viewerMuted`
     * so the row dims + the global badge drops immediately, then POST/DELETE the
     * mute endpoint; revert the flag on error. Only offered for an ACTIVE member
     * (the backend 403s a left/excluded participant).
     */
    ctxToggleMute(conv: ChatConversationDto): void {
        const nextMuted = !conv.viewerMuted;
        this.patchMuted(conv.id, nextMuted);
        const req = nextMuted ? this.api.mute(conv.id) : this.api.unmute(conv.id);
        req.subscribe({
            error: () => {
                this.patchMuted(conv.id, !nextMuted); // revert
                this.fail('Could not update the mute setting.');
            },
        });
    }

    /** Patch only the `viewerMuted` flag on a conversation row (preserves other live fields). */
    private patchMuted(conversationId: string, muted: boolean): void {
        this.conversations.update(list =>
            list.map(c => (c.id === conversationId ? { ...c, viewerMuted: muted } : c)));
    }

    /**
     * Leave / remove-from-list from the context menu -- self-leave (the server
     * drops the read-only remnant too), then drop the row from the inbox and
     * deselect if it was open. "Removing group/channel from the left list means
     * leave it."
     */
    ctxLeave(conv: ChatConversationDto): void {
        const me = this.meId;
        if (!me) {
            return;
        }
        this.api.removeParticipant(conv.id, me).subscribe({
            next: () => {
                if (this.selectedId() === conv.id) {
                    this.showMembers.set(false);
                    this.selectedId.set(null);
                    this.dropAddress();
                }
                this.conversations.set(this.conversations().filter(c => c.id !== conv.id));
            },
            error: (err: unknown) => {
                this.fail(refusalWords(err));
            },
        });
    }

    /**
     * Composer content changed -- keep the model in sync AND emit a throttled
     * typing signal so the other participant sees "X is typing...". We
     * only signal when there's real text (not on a placeholder/clear), and at
     * most once per 3s (the server nudge is ephemeral; the indicator self-clears
     * after ~4s of silence on the receiver).
     */
    onComposerInput(html: string): void {
        this.composerHtml.set(html);
        // Re-evaluate both typeaheads against the caret on every edit. At most
        // one can match -- their triggers are different characters.
        this.updateMentionMenu();
        this.updateChannelMenu();
        const id = this.selectedId();
        if (!id || !this.hasText(html)) {
            return;
        }
        const now = Date.now();
        if (!shouldSendTyping(this.typingSender, now)) {
            return;
        }
        this.typingSender = sentTyping(this.typingSender, now);
        this.api.sendTyping(id).subscribe({ error: () => { /* ephemeral — ignore */ } });
    }

    doSend(): void {
        const id = this.selectedId();
        const body = this.composerHtml();
        const atts = this.pending();
        const files = this.chosenFiles();
        // An attachment-only message (empty body) is valid; block only the
        // truly-empty case, an in-flight send, or a still-uploading attachment.
        if (!id || (!this.hasText(body) && atts.length === 0 && files.length === 0) || this.sending() || this.uploading()) {
            return;
        }
        // Send an empty body when there's no text (attachment-only) so the editor's
        // placeholder `<p></p>` doesn't persist as a stray empty paragraph.
        const outBody = this.hasText(body) ? body : '';
        // The drafted @-mentions still present in the final body (server re-validates).
        const mentions = this.resolveOutgoingMentions(outBody);
        this.sending.set(true);
        this.typingSender = messageSent(this.typingSender);
        this.post({ clientId: this.uuid(), conversationId: id, draftHtml: body, body: outBody, attachments: atts, files, quote: this.quoting(), mentions, words: '' }, true);
    }

    /**
     * Posts a message into its own conversation, whichever one is open when the answer comes. Taken, it leaves that
     * conversation's draft empty; refused, it stays in that conversation, beside its feed, with Retry.
     */
    private post(send: FailedSend, fromComposer: boolean): void {
        this.api.postMessage(send.conversationId, send.body, send.clientId, 'html', send.attachments, undefined, send.mentions, send.files,
            send.quote ? { messageId: send.quote.messageId, text: send.quote.text } : null).subscribe({
            next: m => {
                if (fromComposer) {
                    this.clearSentDraft(send);
                }
                this.applyMessages([m]);
                this.sending.set(false);
            },
            error: (err: unknown) => {
                if (fromComposer) {
                    this.clearSentDraft(send);
                }
                // The quoted words are no longer in the original: nothing was sent, and sending it again as it was would be
                // refused again; Dismiss puts it back into the input without the quote.
                if (err instanceof HttpErrorResponse && err.status === 422
                    && (err.error as { type?: unknown } | null)?.type === QUOTE_NOT_IN_MESSAGE) {
                    const kept = { ...send, quote: null, retryable: false, words: 'Not sent. The quoted words are no longer in that message.' };
                    this.failedSends.update(list => [...list.filter(f => f.clientId !== send.clientId), kept]);
                    this.sending.set(false);
                    return;
                }
                // Refused for its files: nothing was sent, each refused file says why, and sending it again as it was
                // would be refused again; Dismiss puts it back into the input without them.
                const refused = refusedFilesOf(err);
                if (refused !== null) {
                    const kept = { ...send, words: filesRefusedWords(send.files, refused), files: filesNotRefused(send.files, refused), retryable: false };
                    this.failedSends.update(list => [...list.filter(f => f.clientId !== send.clientId), kept]);
                    this.sending.set(false);
                    return;
                }
                const why = failureWords(err);
                const words = why === SOMETHING_WENT_WRONG ? 'Could not send the message.' : `Could not send the message. ${why}`;
                this.failedSends.update(list => [...list.filter(f => f.clientId !== send.clientId), { ...send, words }]);
                this.sending.set(false);
            },
        });
    }

    /** Sends a refused message again, as it was, into its own conversation. */
    retrySend(failed: FailedSend): void {
        if (this.sending()) {
            return;
        }
        this.failedSends.update(list => list.filter(f => f.clientId !== failed.clientId));
        this.sending.set(true);
        this.post(failed, false);
    }

    /** Lets a refused message go; its text goes back into its conversation's input when that input is empty. */
    dismissSend(failed: FailedSend): void {
        this.failedSends.update(list => list.filter(f => f.clientId !== failed.clientId));
        if (this.draftOwner === failed.conversationId) {
            if (!this.hasText(this.composerHtml()) && this.pending().length === 0 && this.chosenFiles().length === 0) {
                this.composerHtml.set(failed.draftHtml);
                this.pending.set([...failed.attachments]);
                this.chosenFiles.set([...failed.files]);
                this.quoting.set(failed.quote);
                this.composerKey.update(k => String(Number(k) + 1));
            }
        } else if (this.drafts.of(failed.conversationId).html === '') {
            this.drafts.keep(failed.conversationId, { html: failed.draftHtml, pending: failed.attachments, files: failed.files, quote: failed.quote, mentions: new Map() });
        }
    }

    /** The text of a refused message as a person reads it, or its attachments' names when it has none. */
    protected failedText(failed: FailedSend): string {
        const text = new DOMParser().parseFromString(failed.body, 'text/html').body.textContent?.trim() ?? '';
        return text !== '' ? text : [...failed.attachments.map(a => a.filename), ...failed.files.map(f => f.name)].join(', ');
    }

    /**
     * Empties the draft a send came from: the composer when it still belongs to that conversation and still holds what
     * was sent, else that conversation's kept draft, when that is still the one sent. Text written since stays.
     */
    private clearSentDraft(send: FailedSend): void {
        if (this.draftOwner === send.conversationId) {
            if (this.composerHtml() === send.draftHtml) {
                this.composerHtml.set('');
                this.composerKey.update(k => String(Number(k) + 1));
                this.pending.set([]);
                this.chosenFiles.set([]);
                this.filesNote.set(null);
                this.quoting.set(null);
                this.mentionDraft.set(new Map());
                this.mentionAddPrompt.set(null);
                this.closeMentionMenu();
            }
        } else {
            this.drafts.forgetIfStill(send.conversationId, send.draftHtml);
        }
    }

    /** The composer moves to another conversation: the one left keeps its draft, the one opened shows its own. */
    private moveDraft(id: string | null): void {
        if (id === this.draftOwner) {
            return;
        }
        if (this.draftOwner !== null) {
            this.drafts.keep(this.draftOwner, { html: this.composerHtml(), pending: this.pending(), files: this.chosenFiles(), quote: this.quoting(), mentions: this.mentionDraft() });
        }
        const next = this.drafts.of(id);
        this.composerHtml.set(next.html);
        this.pending.set([...next.pending]);
        this.chosenFiles.set([...next.files]);
        this.filesNote.set(null);
        this.quoting.set(next.quote);
        this.selectedQuote.set(null);
        this.mentionDraft.set(new Map(next.mentions));
        this.composerKey.update(k => String(Number(k) + 1));
        this.draftOwner = id;
    }

    // -- Threads T2: the thread side-panel ----------------------------------

    /** Open the thread panel scoped to a (top-level) message + load its replies. */
    openThread(root: ChatMessageDto): void {
        this.keepThreadDraft();
        this.reactionPickerFor.set(null);
        this.openThreadRoot.set(root);
        this.threadReply.set(this.threadDrafts.of(draftKey(root.conversationId, root.id)));
        this.loadThreadPanel(root.id);
    }

    closeThread(): void {
        this.keepThreadDraft();
        this.reactionPickerFor.set(null);
        this.openThreadRoot.set(null);
        this.threadReply.set('');
        this.threadMessages.set([]);
    }

    /** The open thread's unsent reply, kept for when that thread is opened again. */
    private keepThreadDraft(): void {
        const root = this.openThreadRoot();
        if (root === null) {
            return;
        }
        this.threadDrafts.keep(draftKey(root.conversationId, root.id), this.threadReply());
    }

    /** A refusal about the page as a whole, shown whatever conversation is open. */
    private fail(words: string): void {
        this.errorOwner.set(null);
        this.error.set(words);
    }

    /** A refusal of something done in one conversation: shown only while that one is open. */
    private failIn(conversationId: string | null, words: string): void {
        this.errorOwner.set(conversationId);
        this.error.set(words);
    }

    private loadThreadPanel(rootId: string): void {
        const conv = this.selectedId();
        if (!conv) {
            return;
        }
        this.loadingThreadPanel.set(true);
        this.api.listThread(conv, rootId).subscribe({
            next: list => {
                // Guard a stale response after the user switched/closed the thread.
                if (this.openThreadRoot()?.id === rootId) {
                    this.threadMessages.set(list);
                    this.scrollThreadPanelSoon();
                }
                this.loadingThreadPanel.set(false);
            },
            error: () => { this.loadingThreadPanel.set(false); },
        });
    }

    /** Enter sends the reply; Shift+Enter inserts a newline. */
    onThreadKeydown(ev: KeyboardEvent): void {
        if (sendsMessage(ev)) {
            ev.preventDefault();
            this.sendThreadReply();
        }
    }

    sendThreadReply(): void {
        const root = this.openThreadRoot();
        const conv = root?.conversationId ?? null;
        const typed = this.threadReply();
        const body = typed.trim();
        if (!conv || !root || '' === body || this.sendingThreadReply()) {
            return;
        }
        this.sendingThreadReply.set(true);
        // Thread replies are plain text (the panel composer is a simple textarea).
        this.api.postMessage(conv, body, this.uuid(), 'plain', [], root.id).subscribe({
            next: reply => {
                // The reply empties its own thread's draft, and only while it still holds what was sent.
                this.threadDrafts.forgetIfStill(draftKey(root.conversationId, root.id), typed);
                if (this.openThreadRoot()?.id !== root.id) {
                    this.sendingThreadReply.set(false);
                    return;
                }
                if (this.threadReply() === typed) {
                    this.threadReply.set('');
                }
                // Append to the open panel (dedupe by id, keep seq order).
                this.threadMessages.update(list =>
                    list.some(m => m.id === reply.id) ? list : [...list, reply].sort((a, b) => a.seq - b.seq),
                );
                this.scrollThreadPanelSoon();
                // The root's seq didn't change, so a main-list catch-up won't refresh
                // its reply-count chip -- bump it optimistically.
                this.bumpRootReplyCount(root.id);
                this.sendingThreadReply.set(false);
            },
            error: () => { this.failIn(conv, 'Could not post the reply.'); this.sendingThreadReply.set(false); },
        });
    }

    /** Optimistically +1 a root message's replyCount in the main list + the panel header. */
    private bumpRootReplyCount(rootId: string): void {
        this.messages.update(list => list.map(m =>
            m.id === rootId ? { ...m, replyCount: (m.replyCount ?? 0) + 1 } : m,
        ));
        const root = this.openThreadRoot();
        if (null !== root && root.id === rootId) {
            this.openThreadRoot.set({ ...root, replyCount: (root.replyCount ?? 0) + 1 });
        }
    }

    private scrollThreadPanelSoon(): void {
        setTimeout(() => {
            const el = document.querySelector('.msg__tp-body');
            if (el) {
                el.scrollTop = el.scrollHeight;
            }
        }, 0);
    }

    // -- Pinning -------------------------------------------------------------

    /** Load the open conversation's pinned messages into the pinned bar. */
    private loadPinned(conversationId: string): void {
        this.api.listPinned(conversationId).subscribe({
            next: pinned => this.pinnedMessages.set(pinned),
            error: () => { /* best-effort — the bar just stays as-is */ },
        });
    }

    /**
     * Pin / unpin a message (any active member curates). Optimistically flips the
     * bubble's `pinnedAt` in the main list + reloads the pinned bar; the server's
     * `pin` room nudge reconciles every viewer.
     */
    togglePin(m: ChatMessageDto): void {
        const convId = this.selectedId();
        if (!convId) {
            return;
        }
        const willPin = !m.pinnedAt;
        const req = willPin ? this.api.pinMessage(m.id) : this.api.unpinMessage(m.id);
        // Optimistic: stamp/clear pinnedAt on the bubble in the main list.
        const stamp = willPin ? new Date().toISOString() : null;
        this.messages.update(list => list.map(x => (x.id === m.id ? { ...x, pinnedAt: stamp } : x)));
        req.subscribe({
            next: () => this.loadPinned(convId),
            error: () => {
                // Revert the optimistic flip on failure.
                this.messages.update(list => list.map(x => (x.id === m.id ? { ...x, pinnedAt: m.pinnedAt ?? null } : x)));
                this.failIn(convId, 'Could not update the pin.');
            },
        });
    }

    // -- Reactions ----------------------------------------------------

    /**
     * A message's reactions aggregated into per-emoji chips: `{emoji, count, mine}`
     * (`mine` = the current user is among the reactors). Order preserves
     * first-seen. Drives the reaction chip row.
     */
    reactionGroups(m: ChatMessageDto): { emoji: string; count: number; mine: boolean }[] {
        const me = this.meId;
        const byEmoji = new Map<string, { emoji: string; count: number; mine: boolean }>();
        for (const r of m.reactions ?? []) {
            const g = byEmoji.get(r.emoji) ?? { emoji: r.emoji, count: 0, mine: false };
            g.count += 1;
            if (me && r.userId === me) {
                g.mine = true;
            }
            byEmoji.set(r.emoji, g);
        }

        return [...byEmoji.values()];
    }

    /** Toggle the react palette open on this copy of a message (only one open at a time). */
    toggleReactionPicker(m: ChatMessageDto, inThread: boolean): void {
        this.reactionPickerFor.update(cur => (cur !== null && cur.id === m.id && cur.inThread === inThread ? null : { id: m.id, inThread }));
    }

    /** The react palette is open on this copy of the message: the main list's, or the thread panel's. */
    reactionPickerOpenOn(m: ChatMessageDto, inThread: boolean): boolean {
        const cur = this.reactionPickerFor();
        return cur !== null && cur.id === m.id && cur.inThread === inThread;
    }

    /** This copy's palette left the overlay layer: the state is cleared only while it still names this copy. */
    onReactionPickerDetach(m: ChatMessageDto, inThread: boolean): void {
        if (this.reactionPickerOpenOn(m, inThread)) {
            this.reactionPickerFor.set(null);
        }
    }

    /** Pick an emoji from the palette: close it, then toggle the reaction. */
    pickReaction(m: ChatMessageDto, emoji: string): void {
        this.reactionPickerFor.set(null);
        this.toggleReaction(m, emoji);
    }

    /**
     * Toggle the current user's `emoji` reaction on a message. Optimistically
     * adds/removes `{emoji, me}` in the in-memory message + calls the API; the server's
     * `reaction` room nudge reconciles every viewer (incl. this one). Reverts on error.
     */
    toggleReaction(m: ChatMessageDto, emoji: string): void {
        const me = this.meId;
        if (!this.selectedId() || !me || !this.canReact()) {
            return;
        }
        const current = m.reactions ?? [];
        const had = current.some(r => r.emoji === emoji && r.userId === me);
        const next: readonly ReactionRef[] = had
            ? current.filter(r => !(r.emoji === emoji && r.userId === me))
            : [...current, { emoji, userId: me }];
        this.patchReactions(m.id, next);
        this.api.reactToMessage(m.id, emoji).subscribe({
            error: () => {
                this.patchReactions(m.id, current); // revert to the pre-toggle set
                this.failIn(m.conversationId, 'Could not update the reaction.');
            },
        });
    }

    /** Patch a message's `reactions` in both the main timeline + the open thread panel. */
    private patchReactions(id: string, reactions: readonly ReactionRef[]): void {
        const apply = (list: ChatMessageDto[]): ChatMessageDto[] =>
            list.map(x => (x.id === id ? { ...x, reactions } : x));
        this.messages.update(apply);
        this.threadMessages.update(apply);
    }

    /**
     * A `reaction` room nudge arrived -- re-read the current window and merge each
     * message's `reactions` in by id (a reaction doesn't bump `seq`, so the normal
     * catch-up merge, which only ADDS new-id messages, wouldn't touch existing ones).
     */
    private reconcileReactions(conversationId: string): void {
        this.api.listLatest(conversationId, this.PAGE).subscribe({
            next: fresh => {
                if (this.selectedId() !== conversationId) {
                    return;
                }
                const byId = new Map(fresh.map(m => [m.id, m.reactions ?? []] as const));
                const apply = (list: ChatMessageDto[]): ChatMessageDto[] =>
                    list.map(m => (byId.has(m.id) ? { ...m, reactions: byId.get(m.id) } : m));
                this.messages.update(apply);
                this.threadMessages.update(apply);
            },
            error: () => { /* best-effort — the next nudge/poll retries */ },
        });
    }

    /** A one-line snippet of a pinned message for the pinned-bar list (tags stripped). */
    pinSnippet(m: ChatMessageDto): string {
        const raw = (m.body ?? '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
        if (raw) {
            return raw.length > 80 ? raw.slice(0, 80) + '…' : raw;
        }
        return m.attachments?.length ? '📎 Attachment' : '(no text)';
    }

    /**
     * Scroll the main timeline to a message (from the pinned bar) + briefly
     * highlight it. If the message isn't currently loaded it's a no-op (the pinned
     * message may be far up the history -- a fuller "jump to message" is a follow-up).
     */
    scrollToMessage(messageId: string): void {
        const el = document.querySelector(`.msg__scroll [data-mid="${messageId}"]`);
        if (!el) {
            return;
        }
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.classList.add('msg__line--flash');
        setTimeout(() => el.classList.remove('msg__line--flash'), 1400);
    }

    /** File picker change -> upload each file, appending successes to `pending`. */
    onFilesPicked(ev: Event): void {
        const input = ev.target as HTMLInputElement;
        const files = Array.from(input.files ?? []);
        input.value = ''; // reset so re-picking the same file fires `change` again
        this.attachFiles(files);
    }

    /**
     * Files picked or pasted into the message: each uploaded, then put into the draft of the conversation it came to,
     * even when another one is open by the time it is up.
     */
    attachFiles(files: readonly File[]): void {
        if (!files.length || this.selectedId() === null) {
            return;
        }
        this.uploading.set(true);
        const owner = this.selectedId();
        let remaining = files.length;
        const done = (): void => {
            if (--remaining === 0) {
                this.uploading.set(false);
            }
        };
        for (const file of files) {
            this.api.uploadAttachment(file).subscribe({
                next: att => {
                    // The draft of the conversation it was picked in, even when another one is open now.
                    if (owner === null || this.draftOwner === owner) {
                        this.pending.update(list => [...list, att]);
                    } else {
                        this.drafts.attach(owner, att);
                    }
                    done();
                },
                error: () => { this.toast.error(`Couldn't attach "${file.name}".`); done(); },
            });
        }
    }

    /** The images going with the message, drawn as thumbnails. */
    protected readonly pendingImages = computed(() => this.pending().filter(a => isImageFile(a)));
    /** The other files going with it, drawn as rows with their name and size. */
    protected readonly pendingFiles = computed(() => this.pending().filter(a => !isImageFile(a)));

    /** A file's size as a person reads it. */
    protected sizeText(bytes: number): string {
        return formatFilesPickerSize(bytes);
    }

    // -- Quotes ----------------------------------------------------------------

    /** More on a message's bar: Quote first, as the web has it. */
    openMessageMore(event: MouseEvent, m: ChatMessageDto): void {
        const items: ContextMenuItem[] = [{ id: 'quote', label: 'Quote', icon: 'quote' }];
        this.contextMenu.open(event, items, id => {
            if (id === 'quote') {
                this.quoteMessage(m, null);
            }
        });
    }

    /** A message, or the words selected in it, waits in the input as the quote of the next message. */
    quoteMessage(m: ChatMessageDto, words: string | null): void {
        const text = this.readerText(m);
        this.quoting.set({ messageId: m.id, text: words, senderName: this.senderName(m), mine: this.isMine(m), preview: words ?? text.slice(0, 160) });
    }

    stopQuoting(): void {
        this.quoting.set(null);
    }

    /**
     * Reads the page's selection: words selected inside one message's text, where the person may react, are offered
     * for a quote (@coolms/ui-client's quote core decides which words and whether that message holds them).
     */
    readSelection(): void {
        const selection = typeof document === 'undefined' ? null : document.getSelection();
        if (!selection || selection.isCollapsed || selection.rangeCount === 0 || !this.canReact()) {
            this.selectedQuote.set(null);
            return;
        }
        const bodyOf = (node: Node | null): Element | null =>
            (node instanceof Element ? node : node?.parentElement ?? null)?.closest('.msg__scroll [data-mid] .msg__body') ?? null;
        const messageOf = (body: Element | null): string | null => body?.closest('[data-mid]')?.getAttribute('data-mid') ?? null;
        const id = selectionMessage(messageOf(bodyOf(selection.anchorNode)), messageOf(bodyOf(selection.focusNode)));
        const m = id === null ? undefined : this.messages().find(x => x.id === id);
        const words = m ? quotedFragment(selection.toString(), this.readerText(m)) : null;
        this.selectedQuote.set(m && words !== null ? { messageId: m.id, text: words, rect: selection.getRangeAt(0).getBoundingClientRect() } : null);
    }

    /** Where the Quote beside a selection is drawn from. */
    protected selectionOrigin(): { x: number; y: number; width: number; height: number } {
        const rect = this.selectedQuote()?.rect;
        return rect ? { x: rect.left, y: rect.top, width: rect.width, height: rect.height } : { x: 0, y: 0, width: 0, height: 0 };
    }

    /** Quote the selected words. */
    quoteSelection(): void {
        const chosen = this.selectedQuote();
        const m = chosen ? this.messages().find(x => x.id === chosen.messageId) : undefined;
        if (!chosen || !m) {
            return;
        }
        this.quoteMessage(m, chosen.text);
        document.getSelection()?.removeAllRanges();
        this.selectedQuote.set(null);
    }

    /** A message's text as a reader sees it, the way a quote is matched against it. */
    private readerText(m: ChatMessageDto): string {
        const body = m.body ?? '';
        return this.isHtml(m) ? new DOMParser().parseFromString(body, 'text/html').body.textContent ?? '' : body;
    }

    /** What a message's quote shows: the words, marked when the original changed; or that it was deleted. */
    protected quoteLine(q: ChatMessageQuoteDto): { readonly gone: boolean; readonly text: string; readonly edited: boolean } {
        const view = quoteView(q);
        switch (view.kind) {
            case 'deleted': return { gone: true, text: 'Message deleted', edited: false };
            case 'fragment': return { gone: false, text: view.text, edited: view.edited };
            default: return { gone: false, text: view.excerpt, edited: false };
        }
    }

    /** Who wrote the quoted message. */
    protected quotedSender(q: ChatMessageQuoteDto): string {
        const p = (this.selected()?.participants ?? []).find(x => x.participantId === q.senderParticipantId);
        return personLabel(p?.displayName);
    }

    /** A press on a quote goes to the original and marks the quoted words in it, while it holds them. */
    goToQuoted(q: ChatMessageQuoteDto): void {
        if (quoteView(q).kind === 'deleted') {
            return;
        }
        this.scrollToMessage(q.messageId);
        const words = q.state === 'edited' ? null : q.text ?? null;
        const body = words ? document.querySelector(`.msg__scroll [data-mid="${q.messageId}"] .msg__body`) : null;
        const range = body && words ? rangeOfText(body, words) : null;
        if (range && typeof Highlight === 'function' && typeof CSS !== 'undefined' && 'highlights' in CSS) {
            CSS.highlights.set('msg-quoted', new Highlight(range));
            setTimeout(() => CSS.highlights.delete('msg-quoted'), 2400);
        }
    }

    removePending(att: ChatAttachmentDto): void {
        this.pending.update(list => list.filter(a => a.vfsNodeId !== att.vfsNodeId));
    }

    /** The asks of the attachments drawn, one per file, so a player keeps its own while the page redraws. */
    private readonly attachmentAsks = new Map<string, () => Promise<PlaySource>>();

    /**
     * Whether an attachment plays in the message: the server says it is shown as video or audio, and the Player module
     * is installed (the viewer manifest has its viewer for the attachment's type). Otherwise it is a file to download.
     */
    protected playsInline(att: ChatAttachmentDto): boolean {
        if (att.shownAs !== 'video' && att.shownAs !== 'audio') {
            return false;
        }
        const viewers = this.store.selectSnapshot(AppConfigState.viewers)?.viewers ?? {};
        return Object.values(viewers).some(v => v.component === 'app-media-player' && v.mimeTypes.includes(att.mimeType));
    }

    /** Asks the server for an attachment's play answer: on first play and before its URL expires. */
    protected attachmentAsk(att: ChatAttachmentDto): () => Promise<PlaySource> {
        let ask = this.attachmentAsks.get(att.vfsNodeId);
        if (ask === undefined) {
            ask = () => firstValueFrom(this.api.playAttachment(att.vfsNodeId));
            this.attachmentAsks.set(att.vfsNodeId, ask);
        }
        return ask;
    }

    private readonly filesPicker = inject(CmsFilesPickerService);
    /** The person's folders for the Files picker, and why a listed file cannot go with a message. */
    private readonly filesSource = new FilesPickerSource(inject(VfsTreeService), this.store, (n) =>
        n.permissions && !n.permissions.read ? 'You may not read this file.'
        : n.size > CHAT_FILE_MAX_BYTES ? 'Larger than 25 MB, the most a chat file can be.'
        : null);

    /** The chosen images, drawn as thumbnails beside the uploaded ones. */
    protected readonly chosenImages = computed(() => this.chosenFiles().filter(f => f.mimeType?.startsWith('image/') === true));
    /** The other chosen files, drawn as rows with their name and size. */
    protected readonly chosenOthers = computed(() => this.chosenFiles().filter(f => f.mimeType?.startsWith('image/') !== true));

    /** "Attach from files": the Files picker Mail uses; the chosen files go with the next message, named by path. */
    async chooseFromFiles(): Promise<void> {
        if (this.chosenFiles().length >= CHAT_FILES_MAX) {
            this.filesNote.set(`At most ${CHAT_FILES_MAX} files from Files go in one message.`);
            return;
        }
        const chosen = await this.filesPicker.open({
            title: 'Attach from files',
            spaces: this.filesSource.spaces(),
            list: (space, path, cursor) => this.filesSource.list(space, path, cursor),
            disabledReason: (entry) => this.filesSource.disabledReason(entry),
            confirmLabel: (n) => (n === 0 ? 'Attach files' : n === 1 ? 'Attach 1 file' : `Attach ${n} files`),
            formatSize: formatFilesPickerSize,
        });
        if (chosen && chosen.length > 0) {
            this.addChosen(chosen);
        }
    }

    /** Chosen files join the input once each, up to the most one message names; the rest are said to be left out. */
    addChosen(chosen: readonly FilesPickerChoice[]): void {
        const have = new Set(this.chosenFiles().map(f => f.path));
        const fresh = chosen
            .map((c): ChosenFile => ({ path: this.filesSource.pathOf(c), name: c.label || c.name, sizeBytes: c.size ?? null, mimeType: c.mimeType ?? null }))
            // Once each: a file already in the input, or chosen twice now, joins once.
            .filter(f => !have.has(f.path) && (have.add(f.path), true));
        const room = Math.max(0, CHAT_FILES_MAX - this.chosenFiles().length);
        this.chosenFiles.update(list => [...list, ...fresh.slice(0, room)]);
        const left = fresh.length - room;
        this.filesNote.set(left > 0
            ? `At most ${CHAT_FILES_MAX} files from Files go in one message: ${left === 1 ? '1 was' : `${left} were`} left out.`
            : null);
    }

    removeChosen(file: ChosenFile): void {
        this.chosenFiles.update(list => list.filter(f => f.path !== file.path));
        this.filesNote.set(null);
    }

    /** A chosen image's preview, read with the person's token. */
    protected previewUrl(file: ChosenFile): string {
        const base = this.store.selectSnapshot(AppConfigState.manifest)?.apiBase ?? '/api/v1';
        return `${base}/vfs/files/preview?path=${encodeURIComponent(file.path)}`;
    }

    downloadUrl(att: ChatAttachmentDto): string {
        return this.api.downloadUrl(att.vfsNodeId);
    }

    /**
     * Fetch the attachment as a Bearer-authorised blob and trigger a browser
     * download (a plain `<a href>` can't carry the token). The object URL is
     * revoked after the synthetic click so we don't leak it.
     */
    downloadAttachment(att: ChatAttachmentDto): void {
        this.api.fetchAttachment(att.vfsNodeId).subscribe({
            next: blob => {
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = att.filename;
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 0);
            },
            error: () => this.toast.error(`Couldn't download "${att.filename}".`),
        });
    }

    /**
     * A call's notice, on an event message (`notice`) or a conversation whose last item is a call
     * (`lastMessageNotice`); null without one the admin can draw, and the server's text stays.
     */
    callOf(item: object, field: 'notice' | 'lastMessageNotice' = 'notice'): CallNotice | null {
        return callNoticeOf((item as Record<string, unknown>)[field]);
    }

    /** A call's words and the time it happened: "Call ended · 3 min 5 s · 10:05". */
    callLineOf(call: CallNotice, createdAt: string | null | undefined): string {
        return eventLine(callWords(call), this.dtf.time(createdAt));
    }

    callWordsOf(call: CallNotice): string {
        return callWords(call);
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

    /**
     * If a system notice is an RTC "recording available" notice ( G8g ),
     * return the call id parsed from the `rtc:call:<uuid>:rec:ready` clientId the ingest
     * stamps; else null. Drives the "Download recording" affordance on the timeline notice.
     */
    rtcRecordingCallId(m: ChatMessageDto): string | null {
        const match = /^rtc:call:(.+):rec:ready$/.exec(m.clientId ?? '');
        return match ? match[1] : null;
    }

    /**
     * Fetch a finished group call's recording (participant-gated, G8f) as a
     * Bearer-authorised blob and trigger a browser download -- same pattern as
     * {@link downloadAttachment} (a plain `<a href>` can't carry the token). The object
     * URL is revoked after the synthetic click so we don't leak it.
     */
    downloadRtcRecording(callId: string): void {
        this.rtcCall.downloadRecording(callId).subscribe({
            next: blob => {
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `recording-${callId}.mp4`;
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 0);
            },
            error: () => this.toast.error(`Couldn't download the recording.`),
        });
    }

    /** Human-readable byte size for a file chip (e.g. "1.2 MB"). */
    humanSize(bytes: number): string {
        if (bytes < 1024) {
            return `${bytes} B`;
        }
        const units = ['KB', 'MB', 'GB'];
        let n = bytes / 1024;
        let i = 0;
        while (n >= 1024 && i < units.length - 1) {
            n /= 1024;
            i++;
        }
        return `${n < 10 ? n.toFixed(1) : Math.round(n)} ${units[i]}`;
    }

    private loadThread(): void {
        const id = this.selectedId();
        if (!id) {
            return;
        }
        this.loadingThread.set(true);
        this.hasMoreOlder.set(false);
        // Open on the NEWEST page (not the head), so a long thread shows recent
        // messages immediately; older pages load on scroll-up.
        this.api.listLatest(id, this.PAGE).subscribe({
            next: list => {
                this.applyMessages(list);
                this.loadingThread.set(false);
                this.hasMoreOlder.set(list.length >= this.PAGE);
            },
            error: () => { this.failIn(id, 'Could not load this conversation.'); this.loadingThread.set(false); },
        });
    }

    /**
     * Scroll-driven lazy load: near the top + more to fetch + not already
     * loading -> pull the previous page and prepend it, preserving the viewport
     * anchor so the message under the cursor stays put.
     */
    onThreadScroll(): void {
        const el = this.threadScroll()?.nativeElement;
        if (!el || el.scrollTop > 48) {
            return;
        }
        if (this.hasMoreOlder() && !this.loadingOlder() && !this.loadingThread()) {
            this.loadOlder();
        }
    }

    private loadOlder(): void {
        const id = this.selectedId();
        const msgs = this.messages();
        if (!id || msgs.length === 0) {
            return;
        }
        const oldestSeq = msgs[0].seq;
        const el = this.threadScroll()?.nativeElement;
        // Capture the pre-prepend scroll metrics BEFORE toggling the loading hint,
        // so the restored offset reflects only the height the page itself adds.
        const prevHeight = el?.scrollHeight ?? 0;
        const prevTop = el?.scrollTop ?? 0;
        this.loadingOlder.set(true);
        this.api.listBefore(id, oldestSeq, this.PAGE).subscribe({
            next: list => {
                const added = this.mergeMessages(list);
                this.loadingOlder.set(false);
                this.hasMoreOlder.set(list.length >= this.PAGE && added > 0);
                if (added > 0 && el) {
                    // Keep the same message under the cursor: shift scrollTop by
                    // exactly the height the prepended page introduced.
                    setTimeout(() => { el.scrollTop = prevTop + (el.scrollHeight - prevHeight); }, 0);
                }
            },
            error: () => { this.loadingOlder.set(false); },
        });
    }

    /**
     * Reconcile-poll tick -- a NO-OP while the realtime WS engine is
     * connected (room nudges are the live path then); only does the catch-up
     * fetch when push is unavailable, so polling is a true fallback rather than
     * a parallel path. The timer keeps ticking cheaply; the work is gated.
     */
    private poll(): void {
        if (this.live.isConnected()) {
            return;
        }
        this.catchUp();
    }

    /**
     * Pull anything past our local high-water `lastSeq` for the open thread
     * (afterSeq cursor) and merge it. Shared by the debounced realtime
     * {@link roomCatchUp$}, the WS-(re)connect catch-up, and the no-WS fallback
     * {@link poll} -- so every "fetch newer messages" path funnels through one
     * dedupe-by-id merge. No-op when nothing is selected.
     */
    private catchUp(): void {
        const id = this.selectedId();
        if (!id) {
            return;
        }
        this.api.listMessages(id, this.lastSeq, 100).subscribe({
            next: list => { if (this.selectedId() === id) { this.applyMessages(list); } },
            error: () => { /* transient — the next nudge or poll tick retries */ },
        });
    }

    /**
     * Merge incoming messages into the thread (dedupe by id, re-sort by seq),
     * advancing `lastSeq`. Returns how many were NEW -- the pure state update,
     * with no scroll/read side-effects (so a backward "load earlier" page can
     * reuse it without yanking the viewport to the bottom).
     */
    private mergeMessages(incoming: ChatMessageDto[]): number {
        if (!incoming.length) {
            return 0;
        }
        // Only the open conversation's messages join its feed: an answer that comes after another one was opened
        // belongs to the conversation it was sent in.
        const open = this.selectedId();
        const seen = new Set(this.messages().map(m => m.id));
        const fresh = incoming.filter(m => m.conversationId === open && !seen.has(m.id));
        if (!fresh.length) {
            return 0;
        }
        const merged = [...this.messages(), ...fresh].sort((a, b) => a.seq - b.seq);
        this.messages.set(merged);
        // Whoever wrote one of these is no longer typing it.
        let typing = this.typing();
        for (const m of fresh) {
            if (m.senderParticipantId) {
                typing = stoppedTyping(typing, m.senderParticipantId);
            }
        }
        if (typing !== this.typing()) {
            this.typing.set(typing);
            this.readTypingAgain(Date.now());
        }
        this.lastSeq = merged.reduce((max, m) => Math.max(max, m.seq), this.lastSeq);
        return fresh.length;
    }

    /** Append/initial merge: scroll to the latest + mark the thread read. */
    private applyMessages(incoming: ChatMessageDto[]): void {
        if (this.mergeMessages(incoming) === 0) {
            return;
        }
        this.scrollSoon();
        // The conversation is open + on-screen -> what just ARRIVED counts as read
        // (: `this.lastSeq` is what we hold, not what the server has). An
        // excluded viewer is read-only; the server refuses their mark-read, so
        // do not ask.
        const open = this.selectedId();
        if (open !== null && mayMarkRead(this.selected(), this.lastSeq)) {
            this.markConversationRead(open, this.lastSeq);
        }
    }

    private startPolling(): void {
        if (!this.pollTimer) {
            this.pollTimer = setInterval(() => this.poll(), this.POLL_MS);
        }
    }

    private stopPolling(): void {
        if (this.pollTimer) {
            clearInterval(this.pollTimer);
            this.pollTimer = null;
        }
    }

    private scrollSoon(): void {
        setTimeout(() => {
            const el = this.threadScroll()?.nativeElement;
            if (el) {
                el.scrollTop = el.scrollHeight;
            }
        }, 0);
    }

    private uuid(): string {
        try {
            if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
                return crypto.randomUUID();
            }
        } catch { /* fall through */ }
        return `cid-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
    }
}
