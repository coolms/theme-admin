import {
    ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';

import { UserAvatarComponent } from '@coolms/ui-angular';
import { avatarUserFor, ChatAvatarUser } from '../messages/chat-avatar.util';
import { sortQueue } from './agent-queue.util';
import { ConversationStateComponent } from './conversation-state.component';
import { AgentConversationDto, QueueAgentDto } from './dynamic-chat.types';
import { personLabel } from '../identity/person-label';
import { VisitorQueueService } from './visitor-queue.service';

/**
 * DynamicChat quick-panel, Slice C) -- the right-drawer content for
 * the topbar agent-queue launcher ({@link DynamicChatQuickAccessComponent}),
 * mirroring the Messages quick-panel pattern ([]). A compact PREVIEW of the
 * visitor queue, the ones a visitor waits in on top, each row
 * showing its state, an unread mark, an unclaimed hint, and the [] handling-
 * agent avatars so a manager sees at a glance "who needs answering / who's on it".
 *
 * Tapping a row jumps to the full agent workspace at `/dynamic-chat?c=<id>`
 * (the rich two-pane queue + thread + composer live there; the page reads `?c=`
 * and selects = claims it). The {@link DrawerService} auto-closes on
 * `NavigationEnd`, so the jump closes the drawer for free. A footer link opens
 * the workspace without preselecting.
 *
 * The list is the shared one of {@link VisitorQueueService}, asked for anew as the drawer opens.
 */
@Component({
    selector: 'app-dynamic-chat-quick-panel',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ConversationStateComponent, UserAvatarComponent],
    template: `
        <div class="dcqp">
            @if (loading() && conversations().length === 0) {
                <p class="dcqp__hint">Loading the visitor queue…</p>
            } @else if (conversations().length === 0) {
                <div class="dcqp__empty">
                    <i class="bi bi-inbox"></i>
                    <span>{{ failed() ? 'The conversations could not be loaded' : 'No open conversations' }}</span>
                </div>
            } @else {
                <div class="dcqp__list">
                    @for (conv of sorted(); track conv.id) {
                        <button type="button" class="dcqp__row" (click)="open(conv)">
                            <div class="dcqp__row-top">
                                @if (conv.unread) {
                                    <span class="dcqp__unread" role="img" aria-label="Unread" title="You have not read the last message"></span>
                                }
                                <span class="dcqp__title">{{ conv.title || 'Visitor' }}</span>
                                <app-conversation-state [conversation]="conv" />
                            </div>
                            <div class="dcqp__row-meta">
                                @if (conv.agents?.length) {
                                    <span class="dcqp__agents" [title]="agentsTitle(conv)">
                                        @for (a of displayedAgents(conv); track a.userId) {
                                            <app-user-avatar size="sm" [user]="avatarFor(a)" [status]="a.presenceStatus ?? null" />
                                        }
                                        @if (extraAgentCount(conv); as extra) {
                                            <span class="dcqp__more">+{{ extra }}</span>
                                        }
                                    </span>
                                } @else {
                                    <span class="dcqp__unclaimed"><i class="bi bi-person-dash"></i> Unclaimed</span>
                                }
                                @if (conv.assignedToMe) {
                                    <span class="dcqp__mine"><i class="bi bi-person-check"></i> Mine</span>
                                }
                            </div>
                        </button>
                    }
                </div>
            }

            <button type="button" class="dcqp__open" (click)="openWorkspace()">
                <i class="bi bi-box-arrow-up-right"></i> Open Visitor Chat
            </button>
        </div>
    `,
    styles: [`
        .dcqp { display: flex; flex-direction: column; height: 100%; min-height: 0; }
        .dcqp__hint { padding: 16px; color: var(--cms-text-muted); font-size: .875rem; }
        .dcqp__empty {
            display: flex; flex-direction: column; align-items: center; justify-content: center;
            gap: 8px; padding: 32px 16px; color: var(--cms-text-muted); text-align: center;
        }
        .dcqp__empty .bi { font-size: 1.75rem; opacity: .7; }

        .dcqp__list { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; }
        .dcqp__row {
            display: flex; flex-direction: column; gap: 6px; width: 100%;
            text-align: left; padding: 10px 14px; border: 0;
            border-bottom: 1px solid var(--cms-border-light); background: transparent;
            cursor: pointer; font: inherit; color: var(--cms-text);
        }
        .dcqp__row:hover { background: var(--cms-bg); }
        .dcqp__row-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
        .dcqp__title { flex: 1; min-width: 0; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .dcqp__row-meta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

        .dcqp__unread { flex-shrink: 0; width: 8px; height: 8px; border-radius: 50%; background: var(--cms-accent-text); }

        .dcqp__agents { display: inline-flex; align-items: center; }
        .dcqp__agents app-user-avatar:not(:first-child) { margin-left: -6px; }
        .dcqp__more { margin-left: 3px; font-size: .625rem; font-weight: 600; color: var(--cms-text-secondary); }

        .dcqp__unclaimed, .dcqp__mine {
            display: inline-flex; align-items: center; gap: 4px;
            font-size: .6875rem; font-weight: 600; padding: 1px 7px; border-radius: 999px;
        }
        .dcqp__unclaimed { color: var(--cms-text-secondary); background: var(--cms-border-light); }
        .dcqp__mine      { color: var(--cms-info-text);      background: var(--cms-info-light); }

        .dcqp__open {
            flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
            width: 100%; padding: 10px; border: 0; border-top: 1px solid var(--cms-border);
            background: var(--cms-surface); color: var(--cms-accent-text);
            cursor: pointer; font: inherit; font-weight: 600;
        }
        .dcqp__open:hover { background: var(--cms-bg); }
    `],
})
export class DynamicChatQuickPanelComponent implements OnInit {
    private readonly queue      = inject(VisitorQueueService);
    private readonly router     = inject(Router);
    private readonly destroyRef = inject(DestroyRef);

    readonly conversations = this.queue.conversations;
    readonly loading       = computed(() => !this.queue.settled());
    readonly failed        = this.queue.failed;
    /** The ones a visitor waits in first, then the last active. */
    readonly sorted        = computed(() => sortQueue(this.conversations()));

    /** Cap on handling-agent avatars per row before collapsing to "+N". */
    private static readonly MAX_AGENTS = 2;

    ngOnInit(): void {
        this.queue.refresh();
        this.queue.watch().pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
    }

    open(conv: AgentConversationDto): void {
        // Deep-link into the full workspace, preselecting (= the page claims it).
        this.router.navigate(['/dynamic-chat'], { queryParams: { c: conv.id } });
    }

    openWorkspace(): void {
        this.router.navigate(['/dynamic-chat']);
    }

    displayedAgents(conv: AgentConversationDto): readonly QueueAgentDto[] {
        return (conv.agents ?? []).slice(0, DynamicChatQuickPanelComponent.MAX_AGENTS);
    }

    extraAgentCount(conv: AgentConversationDto): number {
        return Math.max(0, (conv.agents?.length ?? 0) - DynamicChatQuickPanelComponent.MAX_AGENTS);
    }

    avatarFor(agent: QueueAgentDto): ChatAvatarUser {
        return avatarUserFor(agent.displayName, agent.userId, agent.avatarUrl);
    }

    agentsTitle(conv: AgentConversationDto): string {
        const names = (conv.agents ?? []).map(a => personLabel(a.displayName));
        return names.length ? `Handled by ${names.join(', ')}` : '';
    }
}
