import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, input, output } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { Store } from '@ngxs/store';
import { ErrorHandlerService } from '@coolms/core-angular';
import { ElevationRequiredComponent, UserSearchSelectComponent } from '@coolms/ui-angular';

import { VfsChownDialogComponent } from './vfs-chown-dialog.component';

@Component({ selector: 'cms-elevation-required', template: '' })
class ElevateStub {
    readonly hint = input('');
    readonly elevated = output<void>();
}

@Component({ selector: 'app-user-search-select', template: '' })
class PickerStub {
    readonly apiUrl = input('');
    readonly value = input('');
    readonly entityLabel = input('');
    readonly placeholder = input('');
    readonly valueChange = output<string>();
}

/** The names behind the two lists need an elevated session: the window says so and never shows two empty lists. */
describe('Ownership says what it needs to read the names', () => {
    let fixture: ComponentFixture<VfsChownDialogComponent>;
    let http: HttpTestingController;

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                { provide: Store, useValue: { selectSnapshot: () => ({ auth: { usersApi: '/api/users', groupsApi: '/api/groups' } }) } },
                { provide: ErrorHandlerService, useValue: { humanize: () => 'Said by the server.' } },
                { provide: DialogRef, useValue: { close: () => undefined } },
                { provide: DIALOG_DATA, useValue: { nodeName: 'a.txt', initialUid: 'u1', initialGid: 'g1', isDirectory: true } },
            ],
        });
        TestBed.overrideComponent(VfsChownDialogComponent, {
            remove: { imports: [ElevationRequiredComponent, UserSearchSelectComponent] },
            add: { imports: [ElevateStub, PickerStub] },
        });
        fixture = TestBed.createComponent(VfsChownDialogComponent);
        http = TestBed.inject(HttpTestingController);
        fixture.detectChanges();
    });

    afterEach(() => http.verify());

    const element = (): HTMLElement => fixture.nativeElement as HTMLElement;
    const pickers = (): number => element().querySelectorAll('app-user-search-select').length;
    const apply = (): HTMLButtonElement => element().querySelector<HTMLButtonElement>('.cms-btn-primary')!;
    const refuse = (type: string): void => {
        http.expectOne('/api/groups/g1').flush({ type, status: 403 }, { status: 403, statusText: 'Forbidden' });
        fixture.detectChanges();
    };

    it('shows the two lists once the names can be read', () => {
        expect(pickers(), 'nothing to choose from while it is not known').toBe(0);
        expect(apply().disabled).toBe(true);

        http.expectOne('/api/groups/g1').flush({ id: 'g1', description: null });
        fixture.detectChanges();

        expect(pickers()).toBe(2);
        expect(apply().disabled).toBe(false);
    });

    it('offers to elevate in place of the lists, and reads the names again after it', () => {
        refuse('/errors/elevation-required');
        expect(element().querySelector('[data-test="ownership-elevation-required"]')).not.toBeNull();
        expect(pickers()).toBe(0);
        expect(apply().disabled, 'nothing is changed from a window that shows no names').toBe(true);

        fixture.debugElement.query(node => node.componentInstance instanceof ElevateStub).componentInstance.elevated.emit();
        fixture.detectChanges();
        http.expectOne('/api/groups/g1').flush({ id: 'g1' });
        fixture.detectChanges();

        expect(pickers()).toBe(2);
    });

    it('says the refusal to whoever cannot elevate', () => {
        refuse('/errors/forbidden');

        expect(element().querySelector('[data-test="ownership-refused"]')?.textContent).toContain('Said by the server.');
        expect(pickers()).toBe(0);
    });

    it('still lets another group be chosen where the present one is gone', () => {
        http.expectOne('/api/groups/g1').flush(null, { status: 404, statusText: 'Not Found' });
        fixture.detectChanges();

        expect(pickers()).toBe(2);
    });
});
