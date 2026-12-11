import { vi } from 'vitest';
import { HttpErrorResponse } from '@angular/common/http';
import { type Observable, Subject, of, throwError } from 'rxjs';

import { type FolderJobDto } from './email.types';
import { type MailFolderJobEvent } from './mail-folder-actions';
import { MailFolderJobs, POLL_FIRST_MS, POLL_MAX_MS } from './mail-folder-jobs';

const job = (over: Partial<FolderJobDto> = {}): FolderJobDto => ({
    jobId: 'j1', mailboxId: 'mb1', folder: 'Projects', action: 'mark-read', outcome: 'running', count: 0, reason: null,
    ...over,
});

const heard = (over: Partial<FolderJobDto>): MailFolderJobEvent =>
    ({ ...job(over), type: 'mail.folders.job', outcome: over.outcome === 'failed' ? 'failed' : 'done' });

/** Mark all as read as a job: busy from the 202 to its end, told in realtime, or read while realtime is down. */
describe('MailFolderJobs', () => {
    let started: Array<[string, string]>;
    let reads: string[];
    let readAnswers: Array<() => Observable<FolderJobDto>>;
    let realtime: boolean;
    let ended: Array<[FolderJobDto, boolean]>;
    let lost: FolderJobDto[];
    let refused: unknown[];
    let refusedActions: string[];
    let emptied: Array<[string, string, number, number]>;
    let removed: Array<[string, string]>;
    let startAnswer: () => Observable<FolderJobDto>;
    let reconnects: Subject<void>;

    function jobs(): MailFolderJobs {
        started = [];
        reads = [];
        ended = [];
        lost = [];
        refused = [];
        reconnects = new Subject<void>();
        refusedActions = [];
        emptied = [];
        removed = [];
        return new MailFolderJobs({
            start: (mailboxId, folder) => {
                started.push([mailboxId, folder]);
                return startAnswer();
            },
            read: (_mailboxId, jobId) => {
                reads.push(jobId);
                return (readAnswers.shift() ?? ((): Observable<FolderJobDto> => of(job())))();
            },
            empty: (mailboxId, folder, uidCeiling, uidValidity) => {
                emptied.push([mailboxId, folder, uidCeiling, uidValidity]);
                return startAnswer();
            },
            remove: (mailboxId, folder) => {
                removed.push([mailboxId, folder]);
                return startAnswer();
            },
            realtime: () => realtime,
            reconnects: () => reconnects,
            ended: (j, mine) => ended.push([j, mine]),
            lost: j => lost.push(j),
            refused: (err, _m, _f, action) => {
                refused.push(err);
                refusedActions.push(action);
            },
        });
    }

    beforeEach(() => {
        readAnswers = [];
        realtime = true;
        startAnswer = () => of(job());
    });

    it('posts, shows the folder busy, and ends on mail.folders.job done: nothing more is read', async () => {
        vi.useFakeTimers();
        const j = jobs();
        j.markRead('mb1', 'Projects');

        expect(started).toEqual([['mb1', 'Projects']]);
        expect(j.busyIn('mb1', 'Projects')).toBe('mark-read');
        expect(j.busyIn('mb2', 'Projects'), 'another mailbox').toBeNull();

        j.heard(heard({ outcome: 'done', count: 12 }));

        expect(j.busyIn('mb1', 'Projects')).toBeNull();
        expect(ended.length).toBe(1);
        expect(ended[0][0].outcome).toBe('done');
        expect(ended[0][1], 'started here').toBe(true);
        await vi.advanceTimersByTimeAsync(POLL_MAX_MS * 4);
        expect(reads).toEqual([]);
    });

    it('ends on mail.folders.job failed, with its reason, for each reason', async () => {
        vi.useFakeTimers();
        for (const reason of ['server-failed', 'folder-not-found', 'renumbered']) {
            const j = jobs();
            j.markRead('mb1', 'Projects');
            j.heard(heard({ outcome: 'failed', reason }));

            expect(j.busyIn('mb1', 'Projects'), reason).toBeNull();
            expect(ended.map(([e, mine]) => [e.outcome, e.reason, mine]), reason)
                .toEqual([['failed', reason, true]]);
        }
        await vi.runAllTimersAsync();
    });

    it('a job someone else started is told as theirs', async () => {
        vi.useFakeTimers();
        const j = jobs();
        j.heard(heard({ jobId: 'other', outcome: 'failed', reason: 'server-failed' }));

        expect(ended[0][1]).toBe(false);
    });

    it('without realtime, reads the job with a growing wait, and stops at its end', async () => {
        vi.useFakeTimers();
        realtime = false;
        readAnswers = [() => of(job()), () => of(job()), () => of(job({ outcome: 'done', count: 5 }))];
        const j = jobs();
        j.markRead('mb1', 'Projects');

        await vi.advanceTimersByTimeAsync(POLL_FIRST_MS - 1);
        expect(reads.length, 'not before the first wait').toBe(0);
        await vi.advanceTimersByTimeAsync(1);
        expect(reads.length).toBe(1);
        await vi.advanceTimersByTimeAsync(POLL_FIRST_MS * 2 - 1);
        expect(reads.length, 'the second wait is twice the first').toBe(1);
        await vi.advanceTimersByTimeAsync(1);
        expect(reads.length).toBe(2);
        expect(j.busyIn('mb1', 'Projects')).toBe('mark-read');
        await vi.advanceTimersByTimeAsync(POLL_FIRST_MS * 4);
        expect(reads.length).toBe(3);
        expect(j.busyIn('mb1', 'Projects')).toBeNull();
        expect(ended.map(([e]) => [e.outcome, e.count])).toEqual([['done', 5]]);

        await vi.advanceTimersByTimeAsync(POLL_MAX_MS * 4);
        expect(reads.length, 'nothing read after the end').toBe(3);
    });

    it('with realtime up, the job is read only every POLL_MAX_MS; once realtime is down, at each wait', async () => {
        vi.useFakeTimers();
        const j = jobs();
        j.markRead('mb1', 'Projects');
        await vi.advanceTimersByTimeAsync(POLL_MAX_MS - 1);
        expect(reads, 'realtime up: no read before the longest wait').toEqual([]);
        await vi.advanceTimersByTimeAsync(1);
        expect(reads.length).toBe(1);

        realtime = false;
        await vi.advanceTimersByTimeAsync(POLL_MAX_MS);
        expect(reads.length, 'read within the longest wait once realtime is down').toBe(2);
        j.stop();
        vi.clearAllTimers();
    });

    it('realtime connected but the end event lost: the slow read ends the job', async () => {
        vi.useFakeTimers();
        readAnswers = [() => of(job({ outcome: 'done', count: 4 }))];
        const j = jobs();
        j.markRead('mb1', 'Projects');
        await vi.advanceTimersByTimeAsync(POLL_MAX_MS);

        expect(reads).toEqual(['j1']);
        expect(j.busyIn('mb1', 'Projects')).toBeNull();
        expect(ended.map(([e, mine]) => [e.outcome, mine])).toEqual([['done', true]]);
        await vi.advanceTimersByTimeAsync(POLL_MAX_MS * 4);
        expect(reads.length).toBe(1);
    });

    it('a reconnect reads each followed job once', async () => {
        vi.useFakeTimers();
        const j = jobs();
        j.markRead('mb1', 'Projects');
        await vi.advanceTimersByTimeAsync(POLL_FIRST_MS);
        expect(reads).toEqual([]);

        reconnects.next();
        expect(reads, 'one read on the reconnect').toEqual(['j1']);
        expect(j.busyIn('mb1', 'Projects'), 'still running').toBe('mark-read');

        readAnswers = [() => of(job({ outcome: 'failed', reason: 'server-failed' }))];
        reconnects.next();
        expect(reads.length).toBe(2);
        expect(j.busyIn('mb1', 'Projects')).toBeNull();
        expect(ended[0][0].reason).toBe('server-failed');
        reconnects.next();
        expect(reads.length, 'nothing followed: nothing read').toBe(2);
        await vi.runAllTimersAsync();
    });

    it('an end heard before the 202 answers ends the job at once: done, not busy', async () => {
        vi.useFakeTimers();
        const answer = new Subject<FolderJobDto>();
        startAnswer = () => answer;
        const j = jobs();
        j.markRead('mb1', 'Projects');
        j.heard(heard({ outcome: 'done', count: 2 }));
        answer.next(job());

        expect(j.busyIn('mb1', 'Projects')).toBeNull();
        expect(ended.map(([e, mine]) => [e.outcome, mine])).toEqual([['done', false], ['done', true]]);
        await vi.advanceTimersByTimeAsync(POLL_MAX_MS * 4);
        expect(reads, 'nothing followed').toEqual([]);
    });

    it('a failure heard before the 202 answers ends the job as this page\'s, with its reason', async () => {
        vi.useFakeTimers();
        const answer = new Subject<FolderJobDto>();
        startAnswer = () => answer;
        const j = jobs();
        j.markRead('mb1', 'Projects');
        j.heard(heard({ outcome: 'failed', reason: 'renumbered' }));
        answer.next(job());

        expect(j.busyIn('mb1', 'Projects')).toBeNull();
        expect(ended[1][1], 'mine: its failure is said').toBe(true);
        expect(ended[1][0].outcome).toBe('failed');
        expect(ended[1][0].reason).toBe('renumbered');
        await vi.runAllTimersAsync();
    });

    it('a job the server no longer keeps is let go, and the folders are read again', async () => {
        vi.useFakeTimers();
        realtime = false;
        readAnswers = [() => throwError(() => new HttpErrorResponse({ status: 404 }))];
        const j = jobs();
        j.markRead('mb1', 'Projects');
        await vi.advanceTimersByTimeAsync(POLL_FIRST_MS);

        expect(lost.length).toBe(1);
        expect(j.busyIn('mb1', 'Projects')).toBeNull();
        await vi.advanceTimersByTimeAsync(POLL_MAX_MS * 2);
        expect(reads.length).toBe(1);
    });

    it('a repeated click is answered with the same job, followed once', async () => {
        vi.useFakeTimers();
        realtime = false;
        const j = jobs();
        j.markRead('mb1', 'Projects');
        j.markRead('mb1', 'Projects');

        expect(started.length).toBe(2);
        expect(j.running().size).toBe(1);
        await vi.advanceTimersByTimeAsync(POLL_FIRST_MS);
        expect(reads, 'one job, one read').toEqual(['j1']);
        j.stop();
        await vi.runAllTimersAsync();
    });

    it('a job the server answers already ended is not busy at all', async () => {
        vi.useFakeTimers();
        startAnswer = () => of(job({ outcome: 'done', count: 0 }));
        const j = jobs();
        j.markRead('mb1', 'Projects');

        expect(j.busyIn('mb1', 'Projects')).toBeNull();
        expect(ended.length).toBe(1);
    });

    it('Empty posts the preview\'s numbers and follows its job as Mark all as read\'s', async () => {
        vi.useFakeTimers();
        startAnswer = () => of(job({ folder: 'Trash', action: 'empty' }));
        const j = jobs();
        j.empty('mb1', 'Trash', 4711, 99);

        expect(emptied).toEqual([['mb1', 'Trash', 4711, 99]]);
        expect(j.busyIn('mb1', 'Trash')).toBe('empty');
        j.heard(heard({ folder: 'Trash', action: 'empty', outcome: 'done', count: 30 }));
        expect(j.busyIn('mb1', 'Trash')).toBeNull();
        expect(ended[0][0].action).toBe('empty');
    });

    it('Delete starts its job and follows it as the others: busy as delete until it ends', async () => {
        vi.useFakeTimers();
        startAnswer = () => of(job({ folder: 'Archive', action: 'delete' }));
        const j = jobs();
        j.remove('mb1', 'Archive');

        expect(removed).toEqual([['mb1', 'Archive']]);
        expect(j.busyIn('mb1', 'Archive')).toBe('delete');
        j.heard(heard({ folder: 'Archive', action: 'delete', outcome: 'done', count: 4 }));
        expect(j.busyIn('mb1', 'Archive')).toBeNull();
        expect(ended[0][0].action).toBe('delete');
    });

    it('a refused Empty is handed to the page as Empty\'s', async () => {
        vi.useFakeTimers();
        startAnswer = () => throwError(() => new HttpErrorResponse({ status: 409, error: { type: '/errors/email/folder-renumbered' } }));
        const j = jobs();
        j.empty('mb1', 'Trash', 1, 2);

        expect(refusedActions).toEqual(['empty']);
        expect(j.busyIn('mb1', 'Trash')).toBeNull();
    });

    it('a refusal to start is handed to the page, and nothing is busy', async () => {
        vi.useFakeTimers();
        const busy = new HttpErrorResponse({ status: 409, error: { type: '/errors/email/folder-busy', action: 'empty' } });
        startAnswer = () => throwError(() => busy);
        const j = jobs();
        j.markRead('mb1', 'Projects');

        expect(refused).toEqual([busy]);
        expect(j.busyIn('mb1', 'Projects')).toBeNull();
    });
});
