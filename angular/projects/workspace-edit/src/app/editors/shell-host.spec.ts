import { signal, type Signal } from '@angular/core';
import { openEditor, switchMode, type EditorShellState } from '@coolms/ui-client';
import type { HostedCommand, HostedEditor } from '@coolms/ui-angular';
import { shellEditorHost } from './shell-host';

/**
 * A hosted kit editor follows the page's shell: read-only unless editing, its changes make the shell dirty, its refusal
 * turns the shell to view with the editor's sentence, and the editor it registers is the one the page saves through.
 */
describe('the editors page hosts a kit editor through its shell', () => {
    const opened = (): EditorShellState => openEditor({
        path: '/home/u/Offer.docx', name: 'Offer.docx', rights: { read: true, write: true },
        opensWith: { editor: 'document', viewer: null }, version: 'h1',
    });

    const free = signal(false);

    it('is read-only while the page is busy with the file, though the shell edits', () => {
        const busy = signal(true);
        const host = shellEditorHost(signal<EditorShellState | null>(opened()), busy, () => undefined, () => undefined);
        expect(host.readOnly()).toBe(true);
        busy.set(false);
        expect(host.readOnly()).toBe(false);
    });

    it('is read-only until the shell is in edit mode', () => {
        const state = signal<EditorShellState | null>(opened());
        const host = shellEditorHost(state, free, () => undefined, () => undefined);
        state.set({ ...state()!, mode: 'view' });
        expect(host.readOnly()).toBe(true);
        state.set(switchMode(state()!, 'edit')[0]);
        expect(state()!.mode).toBe('edit');
        expect(host.readOnly()).toBe(false);
    });

    it('marks the shell dirty when the editor says it changed', () => {
        const state = signal<EditorShellState | null>(opened());
        shellEditorHost(state, free, () => undefined, () => undefined).changed();
        expect(state()!.dirty).toBe(true);
    });

    it('turns the shell to view with the editor\'s sentence when the editor refuses', () => {
        const state = signal<EditorShellState | null>(opened());
        shellEditorHost(state, free, () => undefined, () => undefined).refused('Floating objects are not editable yet.');
        expect(state()).toMatchObject({ mode: 'view', canEdit: false, reason: 'Floating objects are not editable yet.' });
    });

    it('hands the page the editor it saves through', () => {
        let got: HostedEditor | null = null;
        const editor = { save: async () => 'h2' } as unknown as HostedEditor;
        shellEditorHost(signal<EditorShellState | null>(opened()), free, (e) => (got = e), () => undefined).register(editor);
        expect(got).toBe(editor);
    });

    it('hands the bar the commands the editor offers', () => {
        let got: Signal<readonly HostedCommand[]> | null = null;
        const commands = signal<readonly HostedCommand[]>([]);
        shellEditorHost(signal<EditorShellState | null>(opened()), free, () => undefined, (c) => (got = c)).offer!(commands);
        expect(got).toBe(commands);
    });

    it('does nothing once the page has no file open', () => {
        const state = signal<EditorShellState | null>(null);
        const host = shellEditorHost(state, free, () => undefined, () => undefined);
        host.changed();
        host.refused('x');
        expect(state()).toBeNull();
        expect(host.readOnly()).toBe(true);
    });
});
