import { describe, expect, it } from 'vitest';
import referenceData from '../../../oracle/reference_cases.json';
import { buildCrystal } from '../index';
import type {
  MillerIndices,
  SimpleFormInput,
  StereoHemisphere,
  StereoPole,
  UnitCellParams,
} from '../index';

interface OracleCrystalForm {
  readonly id: string;
  readonly hkl: readonly number[];
  readonly distance: number;
}

interface OracleCrystalPole {
  readonly formId: string;
  readonly hkl: readonly number[];
  readonly x: number;
  readonly y: number;
  readonly rho: number;
  readonly phi: number;
  readonly hemisphere: StereoHemisphere;
  readonly faceArea: number;
}

interface OracleCrystalExpected {
  readonly isClosed: boolean;
  readonly vertexCount: number;
  readonly faceCount: number;
  readonly volume: number;
  readonly surfaceArea: number;
  readonly boundingRadius: number;
  readonly poles: readonly OracleCrystalPole[];
}

interface OracleCrystalCase {
  readonly name: string;
  readonly spaceGroupNumber: number;
  readonly cell: UnitCellParams;
  readonly forms: readonly OracleCrystalForm[];
  readonly expected: OracleCrystalExpected;
}

interface OracleReferenceV3 {
  readonly schemaVersion: number;
  readonly crystalCases: readonly OracleCrystalCase[];
}

const ORACLE_TOL = 1e-5;

function toMiller(arr: readonly number[]): MillerIndices {
  if (arr.length !== 3) {
    throw new Error(`Ожидалось 3 индекса Миллера, получено: ${arr.length}.`);
  }
  return [arr[0], arr[1], arr[2]];
}

function angularDiffDeg(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return Math.min(diff, 360 - diff);
}

function poleKey(formId: string, hkl: readonly number[]): string {
  return `${formId}:${hkl[0]},${hkl[1]},${hkl[2]}`;
}

describe('src/core/crystal — независимая геометрическая сверка с Python-оракулом (scipy + pymatgen)', () => {
  const oracle = referenceData as unknown as OracleReferenceV3;

  it('загружает схему оракула версии >= 3 и содержит ровно 6 эталонных кристаллов', () => {
    expect(oracle.schemaVersion).toBeGreaterThanOrEqual(3);
    expect(oracle.crystalCases).toHaveLength(6);
  });

  for (const testCase of oracle.crystalCases) {
    describe(`${testCase.name} (#${testCase.spaceGroupNumber})`, () => {
      const forms: readonly SimpleFormInput[] = testCase.forms.map((form) => ({
        id: form.id,
        hkl: toMiller(form.hkl),
        distance: form.distance,
        color: '#3b82f6',
        visible: true,
      }));

      const result = buildCrystal({
        cell: testCase.cell,
        symmetry: testCase.spaceGroupNumber,
        forms,
      });

      it('совпадает с scipy.spatial по топологии Эйлера, объёму, площади поверхности и радиусу описанной сферы', () => {
        expect(result.mesh.isClosed).toBe(true);
        expect(result.mesh.isClosed).toBe(testCase.expected.isClosed);
        expect(result.mesh.vertices).toHaveLength(testCase.expected.vertexCount);
        expect(result.mesh.faces).toHaveLength(testCase.expected.faceCount);
        expect(
          result.mesh.vertices.length -
            result.mesh.edges.length +
            result.mesh.faces.length,
        ).toBe(2);

        expect(result.mesh.volume).not.toBeNull();
        expect(result.mesh.surfaceArea).not.toBeNull();
        if (result.mesh.volume === null || result.mesh.surfaceArea === null) {
          throw new Error(
            `Ожидались ненулевые volume и surfaceArea для замкнутого кристалла "${testCase.name}".`,
          );
        }

        expect(
          Math.abs(result.mesh.volume - testCase.expected.volume),
        ).toBeLessThanOrEqual(ORACLE_TOL);
        expect(
          Math.abs(result.mesh.surfaceArea - testCase.expected.surfaceArea),
        ).toBeLessThanOrEqual(ORACLE_TOL);
        expect(
          Math.abs(
            result.mesh.boundingRadius - testCase.expected.boundingRadius,
          ),
        ).toBeLessThanOrEqual(ORACLE_TOL);

        expect(result.diagnostics.cellWarnings).toEqual([]);
        expect(result.diagnostics.degenerateFormIds).toEqual([]);
        expect(result.diagnostics.suggestedClosingForms).toEqual([]);
        expect(result.diagnostics.warnings).toEqual([]);
      });

      it('совпадает с эталоном по координатам стереопроекции (x, y, rho, phi), полусферам и площадям всех граней', () => {
        expect(result.projection.poles).toHaveLength(
          testCase.expected.poles.length,
        );

        const poleMap = new Map<string, StereoPole>();
        for (const pole of result.projection.poles) {
          poleMap.set(poleKey(pole.formId, pole.hkl), pole);
        }
        expect(poleMap.size).toBe(result.projection.poles.length);

        for (const expPole of testCase.expected.poles) {
          const key = poleKey(expPole.formId, expPole.hkl);
          const actualPole = poleMap.get(key);
          expect(actualPole, key).toBeDefined();
          if (actualPole === undefined) {
            throw new Error(`Полюс ${key} отсутствует в projection.poles.`);
          }

          expect(actualPole.hemisphere, key).toBe(expPole.hemisphere);
          expect(actualPole.isPresentOnMesh, key).toBe(expPole.faceArea > 1e-7);
          expect(
            Math.abs(actualPole.x - expPole.x),
            key,
          ).toBeLessThanOrEqual(ORACLE_TOL);
          expect(
            Math.abs(actualPole.y - expPole.y),
            key,
          ).toBeLessThanOrEqual(ORACLE_TOL);
          expect(
            Math.abs(actualPole.rho - expPole.rho),
            key,
          ).toBeLessThanOrEqual(ORACLE_TOL);
          expect(
            angularDiffDeg(actualPole.phi, expPole.phi),
            key,
          ).toBeLessThanOrEqual(ORACLE_TOL);
          expect(
            Math.abs(actualPole.faceArea - expPole.faceArea),
            key,
          ).toBeLessThanOrEqual(ORACLE_TOL);
        }
      });
    });
  }
});