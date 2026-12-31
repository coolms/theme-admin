import type { ActionOutput, ActionSetting, DeclaredAction } from '@coolms/designer/bpmn-lite';
import type { WorkflowHandlerEntry } from '../designer.service';

/** The actions that declare a form. One that declares nothing stays a line in the list of implementations. */
export function declaredActionsOf(entries: ReadonlyArray<WorkflowHandlerEntry>): DeclaredAction[] {
    return entries.filter((entry) => entry.settings !== undefined).map((entry) => ({
        key: entry.key,
        label: entry.label,
        ...(entry.description ? { description: entry.description } : {}),
        ...(entry.group ? { group: entry.group } : {}),
        ...(entry.icon && /^bi-[a-z0-9-]+$/.test(entry.icon) ? { iconClass: `bi ${entry.icon}` } : {}),
        settings: named<ActionSetting>(entry.settings),
        outputs: named<ActionOutput>(entry.outputs),
    }));
}

function named<T extends { readonly name: string }>(rows: ReadonlyArray<T> | undefined): T[] {
    return (rows ?? []).filter((row) => typeof row.name === 'string' && row.name !== '');
}

/** One step that a deploy refused, and why, in the server's words. */
export interface StepRefusal {
    readonly elementId: string;
    readonly message: string;
}

/** The steps a refused deploy names, or null when it was refused for another reason. */
export function stepRefusalsOf(error: unknown): StepRefusal[] | null {
    const body = (error as { status?: unknown; error?: { type?: unknown; refusals?: unknown } } | null);
    if (body?.status !== 422 || body.error?.type !== '/errors/workflow/step-refused') return null;
    const rows = Array.isArray(body.error.refusals) ? (body.error.refusals as ReadonlyArray<Partial<StepRefusal>>) : [];
    const refusals = rows.filter((row): row is StepRefusal =>
        typeof row?.elementId === 'string' && typeof row.message === 'string' && row.message !== '');
    return refusals.length === 0 ? null : refusals;
}
