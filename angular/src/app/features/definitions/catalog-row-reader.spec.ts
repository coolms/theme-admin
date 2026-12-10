import { DestroyRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject, throwError } from 'rxjs';
import { CatalogRowReader } from './catalog-row-reader';
import type { DefinitionCatalogDto } from './definitions.types';

/** One read at a time: an earlier read answering late never replaces a later one. */
describe('CatalogRowReader', () => {
    const afterSave: DefinitionCatalogDto = { definitionKey: 'k', draftState: 'changes_not_deployed', latestVersion: 3 };
    const afterDeploy: DefinitionCatalogDto = { definitionKey: 'k', draftState: 'none', latestVersion: 4 };
    let reader: CatalogRowReader;

    beforeEach(() => { reader = new CatalogRowReader(TestBed.inject(DestroyRef)); });

    it('two reads answering in reverse order: the later read stands', () => {
        const first = new Subject<DefinitionCatalogDto | null>();
        const second = new Subject<DefinitionCatalogDto | null>();
        reader.read(first);
        reader.read(second);

        second.next(afterDeploy);
        first.next(afterSave);

        expect(reader.row()).toEqual(afterDeploy);
    });

    it('the control: two reads answering in order end on the second', () => {
        const first = new Subject<DefinitionCatalogDto | null>();
        const second = new Subject<DefinitionCatalogDto | null>();
        reader.read(first);
        first.next(afterSave);
        reader.read(second);
        second.next(afterDeploy);

        expect(reader.row()).toEqual(afterDeploy);
    });

    it('a fresh read answers the row and sets it; a failed read leaves none', async () => {
        const read = new Subject<DefinitionCatalogDto | null>();
        const answer = reader.fresh(read);
        read.next(afterDeploy);
        read.complete();
        expect(await answer).toEqual(afterDeploy);
        expect(reader.row()).toEqual(afterDeploy);

        reader.read(throwError(() => new Error('refused')));
        expect(reader.row()).toBeNull();
    });
});
