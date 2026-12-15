import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { Store } from '@ngxs/store';
import { actionsFrom, actionsTo, FormBuilderPageComponent } from './form-builder.page';

/**
 * The form builder edits a form's declared actions, each with who may run it and a menu of further actions (a split
 * button), and keeps every key it does not surface; and it builds a Dual Listbox field's data source without the
 * select's Multiple and Widget, with its limit, keeping what YAML declared beyond the editor (lazy loading, search).
 */
describe('FormBuilderPageComponent: actions with menus, and the Dual Listbox field', () => {
    const DECLARED = [
        {
            type: 'submit', label: 'Save', name: '_save', variant: 'primary', icon: 'save',
            menu: [
                { id: 'save_close', label: 'Save and close' },
                { id: 'save_as', label: 'Save as', security: { run: ['ROLE_EDITOR'] } },
            ],
        },
        { type: 'button', label: 'Publish', name: '_publish', variant: 'secondary', security: { run: 'ROLE_EDITOR' } },
    ];

    it('reads the declared actions and writes them back unchanged, unsurfaced keys and roles kept', () => {
        const models = actionsFrom(DECLARED);
        expect(models.map((a) => [a.name, a.run, a.menu.length])).toEqual([['_save', '', 2], ['_publish', 'ROLE_EDITOR', 0]]);
        expect(models[0]!.menu[1]!.run).toBe('ROLE_EDITOR');

        expect(actionsTo(models)).toEqual([
            {
                type: 'submit', label: 'Save', name: '_save', variant: 'primary', icon: 'save',
                menu: [
                    { id: 'save_close', label: 'Save and close' },
                    { id: 'save_as', label: 'Save as', security: { run: ['ROLE_EDITOR'] } },
                ],
            },
            { type: 'button', label: 'Publish', name: '_publish', variant: 'secondary', security: { run: ['ROLE_EDITOR'] } },
        ]);
    });

    it('roles typed with commas become a list; none means anyone; an item without an id is left out', () => {
        const [save] = actionsFrom(DECLARED);
        const edited = { ...save!, run: ' ROLE_A ,ROLE_B,, ', menu: [...save!.menu, { id: '  ', label: 'Nameless', run: '', extra: {} }] };
        const [out] = actionsTo([edited]);
        expect(out!['security']).toEqual({ run: ['ROLE_A', 'ROLE_B'] });
        expect((out!['menu'] as unknown[]).length).toBe(2);

        const [open] = actionsTo([{ ...edited, run: '' }]);
        expect(open).not.toHaveProperty('security');
    });

    function builder(): FormBuilderPageComponent {
        TestBed.configureTestingModule({
            imports: [FormBuilderPageComponent],
            providers: [
                provideHttpClient(withXhr()),
                provideHttpClientTesting(),
                provideRouter([]),
                { provide: Store, useValue: { selectSnapshot: () => ({ apiBase: '/api/v1' }) } },
                { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 'new' }) } } },
            ],
        });
        const page = TestBed.createComponent(FormBuilderPageComponent).componentInstance;
        // The palette as the server lists it: both choose from a data source.
        (page as unknown as Internals).types.set([
            { type: 'select', label: 'Select', hasOptions: true, defaults: {} },
            { type: 'dual_listbox', label: 'Dual listbox', hasOptions: true, defaults: {} },
        ]);
        return page;
    }

    type Internals = {
        deserialize(key: string, entry: unknown): Record<string, unknown>;
        serializeAll(): Record<string, { options: Record<string, unknown> }>;
        fields: { set(v: Record<string, unknown>[]): void };
        types: { set(v: unknown[]): void };
        buildFormOptions(): Record<string, unknown>;
        orderable(f: Record<string, unknown>): boolean;
        setOrderable(i: number, on: boolean): void;
        makeField(typeId: string): Record<string, unknown> | null;
    };

    it('a Dual Listbox keeps its lazy loading and search, gains its limit, and never says multiple or widget', () => {
        const b = builder() as unknown as Internals;
        const field = b.deserialize('groups', {
            type: 'dual_listbox',
            options: {
                label: 'Groups',
                dataSource: {
                    type: 'static', maxItems: 2, loading: 'lazy', widgetOptions: { search: true, pageSize: 50 },
                    options: [{ value: 'sales', label: 'Sales' }],
                },
            },
        });
        expect(field['dsMaxItems']).toBe('2');

        b.fields.set([{ ...field, dsMultiple: true, dsWidget: 'select-search', dsMaxItems: '3' }]);
        const ds = b.serializeAll()['groups']!.options['dataSource'] as Record<string, unknown>;
        expect(ds).toEqual({
            type: 'static', loading: 'lazy', widgetOptions: { search: true, pageSize: 50 }, maxItems: 3,
            options: [{ value: 'sales', label: 'Sales' }],
        });

        b.fields.set([{ ...field, dsMaxItems: '' }]);
        expect(b.serializeAll()['groups']!.options['dataSource']).not.toHaveProperty('maxItems');
    });

    it('a Dual Listbox starts not orderable, from the palette; the Orderable box sets it, and it is saved with the field', () => {
        const b = builder() as unknown as Internals;
        b.types.set([{ type: 'dual_listbox', label: 'Dual Listbox', hasOptions: true, defaults: { orderable: false } }]);
        const fresh = b.makeField('dual_listbox')!;
        expect(b.orderable(fresh)).toBe(false);
        b.fields.set([fresh]);
        const name = String(fresh['name']);
        expect(b.serializeAll()[name]!.options['orderable']).toBe(false);

        b.setOrderable(0, true);
        expect(b.serializeAll()[name]!.options['orderable']).toBe(true);

        const declared = b.deserialize('skills', { type: 'dual_listbox', options: { label: 'Skills', orderable: true, dataSource: { type: 'static', options: [] } } });
        expect(b.orderable(declared)).toBe(true);
    });

    it('a select keeps a data-source key the editor does not show (it used to be dropped on save)', () => {
        const b = builder() as unknown as Internals;
        const field = b.deserialize('country', {
            type: 'select',
            options: { label: 'Country', dataSource: { type: 'static', loading: 'lazy', options: [{ value: 'de', label: 'Germany' }] } },
        });
        b.fields.set([field]);
        expect(b.serializeAll()['country']!.options['dataSource']).toEqual(expect.objectContaining({ loading: 'lazy' }));
    });

    it('no action declared: the form options carry no actions key, so the default Submit stays', () => {
        const page = builder();
        expect((page as unknown as Internals).buildFormOptions()).not.toHaveProperty('actions');
        page.addAction();
        const opts = (page as unknown as Internals).buildFormOptions();
        expect(opts['actions']).toEqual([{ type: 'submit', label: 'Save', name: '_save', variant: 'primary' }]);
    });
});
