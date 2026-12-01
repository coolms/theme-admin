import { decisionSurfaceOf } from './decision-surface.util';

const NS = 'xmlns="https://www.omg.org/spec/DMN/20191111/MODEL/"';

describe('decisionSurfaceOf', () => {
    it('a decision with a decision table opens in the table editor', () => {
        const xml = `<definitions ${NS}><decision id="approve"><decisionTable hitPolicy="UNIQUE"><input id="i"/></decisionTable></decision></definitions>`;
        expect(decisionSurfaceOf(xml)).toBe('dmn-table');
    });

    it('a decision without one is a requirements diagram, opened in the diagram editor', () => {
        const xml = `<definitions ${NS}><decision id="smoke"/><inputData id="applicant"/><decision id="other"><informationRequirement/></decision></definitions>`;
        expect(decisionSurfaceOf(xml)).toBe('dmn-drd');
    });

    it('a namespace prefix makes no difference', () => {
        const table = '<dmn:definitions xmlns:dmn="https://www.omg.org/spec/DMN/20191111/MODEL/"><dmn:decision id="d"><dmn:decisionTable/></dmn:decision></dmn:definitions>';
        const drd = '<dmn:definitions xmlns:dmn="https://www.omg.org/spec/DMN/20191111/MODEL/"><dmn:decision id="d"/></dmn:definitions>';
        expect(decisionSurfaceOf(table)).toBe('dmn-table');
        expect(decisionSurfaceOf(drd)).toBe('dmn-drd');
    });

    it('a body that cannot be read opens in the table editor, which says what is wrong', () => {
        expect(decisionSurfaceOf('')).toBe('dmn-table');
        expect(decisionSurfaceOf('<definitions><decision')).toBe('dmn-table');
        expect(decisionSurfaceOf(`<definitions ${NS}/>`)).toBe('dmn-table');
    });
});
