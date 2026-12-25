import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Dialog } from '@angular/cdk/dialog';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { ConfirmDialogService, NOTIFICATION_STREAM, ToastService } from '@coolms/ui-angular';
import { DocumentInstanceService } from '@coolms/document-angular';
import { DocumentsApiService } from '../documents-api.service';
import type { DocumentGenerationDto } from '../documents.types';
import { WordTemplateService } from '../word/word-template.service';
import { DocumentGenerationDetailPageComponent } from './document-generation-detail-page.component';

/** What the page of a generation says about the folder its documents went to. */
describe('DocumentGenerationDetailPageComponent', () => {
    function folderSaid(outputBasePath: string | null): string {
        const generation: DocumentGenerationDto = {
            id: 'g1', templateId: 't1', outputFormat: 'pdf', mode: 'single', status: 'completed', totalCount: 1,
            completedCount: 1, failedCount: 0, errorMessage: null, createdAt: '2026-01-05T10:00:00+00:00',
            completedAt: '2026-01-05T10:00:01+00:00', audienceCriteria: {}, plainVariables: {}, outputBasePath,
            filenamePattern: '{name}', failedInstanceIds: [],
        };
        TestBed.configureTestingModule({
            providers: [
                { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 'g1' }) } } },
                { provide: DocumentsApiService, useValue: {
                    getDocumentGeneration: () => of(generation),
                    listDocumentInstances: () => of({ items: [] }),
                } },
                { provide: WordTemplateService, useValue: { get: () => of({ name: 'Letter' }) } },
                { provide: DocumentInstanceService, useValue: {} },
                { provide: ToastService, useValue: {} },
                { provide: ConfirmDialogService, useValue: {} },
                { provide: Dialog, useValue: {} },
                { provide: NOTIFICATION_STREAM, useValue: { watch: () => of(null) } },
            ],
        });
        TestBed.overrideComponent(DocumentGenerationDetailPageComponent, { set: { imports: [], schemas: [NO_ERRORS_SCHEMA] } });
        const fixture: ComponentFixture<DocumentGenerationDetailPageComponent> = TestBed.createComponent(DocumentGenerationDetailPageComponent);
        fixture.detectChanges();

        return (fixture.nativeElement as HTMLElement).querySelector('[data-test="output-folder"]')?.textContent?.trim() ?? 'not drawn';
    }

    it('names the folder that was chosen', () => {
        expect(folderSaid('/docs/letters/')).toBe('/docs/letters/');
    });

    it('says that none was chosen', () => {
        expect(folderSaid('')).toBe('None chosen');
    });

    it('claims nothing where the server does not say it', () => {
        expect(folderSaid(null)).toBe('—');
    });
});
