import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { Store } from '@ngxs/store';
import { of, Subject, throwError } from 'rxjs';
import { FormBuilderPageComponent } from './form-builder.page';
import { FormService } from './form.service';

/**
 * The form builder's Save has Save and close beside it: saved, Save and close goes back to the forms; Save stays on
 * the form; a save that is refused stays with the edits, whichever was pressed.
 */
describe('the form builder\'s Save and close', () => {
    let fixture: ComponentFixture<FormBuilderPageComponent>;
    let createForm: ReturnType<typeof vi.spyOn>;
    let navigate: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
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
        createForm = vi.spyOn(TestBed.inject(FormService), 'createForm').mockReturnValue(of({ source: 'database' }) as never);
        navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        fixture = TestBed.createComponent(FormBuilderPageComponent);
        fixture.detectChanges();
        fixture.componentInstance.setFormId('contact_us');
        // A form that may be saved: one named field.
        fixture.componentInstance.fields.set([{ name: 'email', type: 'text' } as never]);
        fixture.detectChanges();
    });

    it('Save and close saves, then goes back to the forms', () => {
        expect(fixture.componentInstance.canSave()).toBe(true);
        fixture.componentInstance.onHeaderAction('save_close');
        expect(createForm).toHaveBeenCalledTimes(1);
        expect(navigate).toHaveBeenCalledWith(['/forms']);
    });

    it('Save saves and stays on the form', () => {
        fixture.componentInstance.onHeaderAction('save');
        expect(createForm).toHaveBeenCalledTimes(1);
        expect(navigate).not.toHaveBeenCalledWith(['/forms']);
    });

    it('a refused save stays with the edits', () => {
        createForm.mockReturnValueOnce(throwError(() => new Error('refused')) as never);
        fixture.componentInstance.onHeaderAction('save_close');
        expect(navigate).not.toHaveBeenCalled();
    });

    it('a field added while the save ran stays unsaved: nothing closes, and the next save replaces the form just made', () => {
        const page = fixture.componentInstance;
        const answer = new Subject<{ source: string }>();
        createForm.mockReturnValueOnce(answer as never);
        const updateForm = vi.spyOn(TestBed.inject(FormService), 'updateForm').mockReturnValue(of({ source: 'database' }) as never);

        page.onHeaderAction('save_close');
        page.fields.set([...page.fields(), { name: 'phone', type: 'text' } as never]);
        answer.next({ source: 'database' });
        answer.complete();

        expect(page.dirty()).toBe(true);
        expect(navigate).not.toHaveBeenCalled();

        page.onHeaderAction('save_close');
        expect(createForm, 'the form is not made a second time').toHaveBeenCalledTimes(1);
        expect(updateForm).toHaveBeenCalledExactlyOnceWith('contact_us', expect.objectContaining({ replace: true }));
        expect(JSON.stringify(updateForm.mock.calls[0]![1])).toContain('phone');
        expect(page.dirty()).toBe(false);
        expect(navigate).toHaveBeenCalledExactlyOnceWith(['/forms']);
    });
});
