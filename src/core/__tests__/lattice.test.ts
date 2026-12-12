import { describe, expect, it } from 'vitest';
import referenceData from '../../../oracle/reference_cases.json';
import {
  CORE_VERSION,
  buildLattice,
  computePlane,
  directToCartesian,
  interplanarAngle,
  reduceMillerIndices,
  toBravaisMiller,
  validateUnitCell,
} from '../index';
import type { Mat3, MillerIndices, UnitCellParams, Vec3 } from '../index';

interface OraclePlaneRef {
  readonly hkl: readonly number[];
  readonly primitiveHkl: readonly number[];
  readonly dSpacing: number;
  readonly normal: readonly number[];
}

interface OracleAnglePairRef {
  readonly hkl1: readonly number[];
  readonly hkl2: readonly number[];
  readonly angleDeg: number;
}

interface OracleLatticeCase {
  readonly name: string;
  readonly system: string;
  readonly cell: UnitCellParams;
  readonly volume: number;
  readonly directMatrix: readonly (readonly number[])[];
  readonly reciprocalMatrix: readonly (readonly number[])[];
  readonly planes: readonly OraclePlaneRef[];
  readonly anglePairs: readonly OracleAnglePairRef[];
}

interface OracleReferenceFile {
  readonly schemaVersion: number;
  readonly latticeCases: readonly OracleLatticeCase[];
}

const ORACLE_TOL = 1e-5;
const INVARIANT_TOL = 1e-9;

const IDENTITY_MAT3: Mat3 = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];

function transpose(m: Mat3): Mat3 {
  return [
    [m[0][0], m[1][0], m[2][0]],
    [m[0][1], m[1][1], m[2][1]],
    [m[0][2], m[1][2], m[2][2]],
  ];
}

function matMul(a: Mat3, b: Mat3): Mat3 {
  const rows: [number, number, number][] = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (let i = 0; i < 3; i += 1) {
    for (let j = 0; j < 3; j += 1) {
      rows[i][j] = a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j];
    }
  }
  return [rows[0], rows[1], rows[2]];
}

function expectMat3Close(
  actual: Mat3,
  expected: readonly (readonly number[])[],
  tol: number,
): void {
  for (let r = 0; r < 3; r += 1) {
    for (let c = 0; c < 3; c += 1) {
      expect(Math.abs(actual[r][c] - expected[r][c])).toBeLessThanOrEqual(tol);
    }
  }
}

function expectVec3Close(
  actual: Vec3,
  expected: readonly number[],
  tol: number,
): void {
  for (let i = 0; i < 3; i += 1) {
    expect(Math.abs(actual[i] - expected[i])).toBeLessThanOrEqual(tol);
  }
}

function toMiller(arr: readonly number[]): MillerIndices {
  if (arr.length !== 3) {
    throw new Error(`Ожидалось 3 индекса Миллера, получено ${arr.length}`);
  }
  return [arr[0], arr[1], arr[2]];
}

describe('src/core/lattice — сверка с эталонами Python-оракула (pymatgen)', () => {
  const oracle = referenceData as unknown as OracleReferenceFile;

  it('экспортирует корректную версию ядра и загружает эталоны всех 7 сингоний', () => {
    expect(CORE_VERSION).toBe('0.1.0');
    expect(oracle.schemaVersion).toBeGreaterThanOrEqual(1);
    expect(oracle.latticeCases.length).toBeGreaterThanOrEqual(7);

    const systems = new Set(oracle.latticeCases.map((item) => item.system));
    expect(systems).toEqual(
      new Set([
        'cubic',
        'tetragonal',
        'orthorhombic',
        'trigonal',
        'hexagonal',
        'monoclinic',
        'triclinic',
      ]),
    );
  });

  for (const testCase of oracle.latticeCases) {
    describe(`${testCase.name} (${testCase.system})`, () => {
      const lattice = buildLattice(testCase.cell);

      it('совпадает с pymatgen по объёму, прямой (M) и обратной (M*) матрицам', () => {
        expect(Math.abs(lattice.volume - testCase.volume)).toBeLessThanOrEqual(
          ORACLE_TOL,
        );
        expectMat3Close(lattice.directMatrix, testCase.directMatrix, ORACLE_TOL);
        expectMat3Close(
          lattice.reciprocalMatrix,
          testCase.reciprocalMatrix,
          ORACLE_TOL,
        );
      });

      it('выполняет матричные тождества Mᵀ·M = G, M*ᵀ·M = I, M*ᵀ·M* = G* и G·G* = I', () => {
        const mTransposeM = matMul(
          transpose(lattice.directMatrix),
          lattice.directMatrix,
        );
        expectMat3Close(mTransposeM, lattice.metricTensor, INVARIANT_TOL);

        const mStarTransposeM = matMul(
          transpose(lattice.reciprocalMatrix),
          lattice.directMatrix,
        );
        expectMat3Close(mStarTransposeM, IDENTITY_MAT3, INVARIANT_TOL);

        const mStarTransposeMStar = matMul(
          transpose(lattice.reciprocalMatrix),
          lattice.reciprocalMatrix,
        );
        expectMat3Close(
          mStarTransposeMStar,
          lattice.reciprocalMetricTensor,
          INVARIANT_TOL,
        );

        const gTimesGStar = matMul(
          lattice.metricTensor,
          lattice.reciprocalMetricTensor,
        );
        expectMat3Close(gTimesGStar, IDENTITY_MAT3, INVARIANT_TOL);
      });

      it('переводит базисные и произвольные дробные координаты в декартовы (directToCartesian)', () => {
        const aCart = directToCartesian(lattice, [1, 0, 0]);
        const bCart = directToCartesian(lattice, [0, 1, 0]);
        const cCart = directToCartesian(lattice, [0, 0, 1]);

        expectVec3Close(
          aCart,
          [
            lattice.directMatrix[0][0],
            lattice.directMatrix[1][0],
            lattice.directMatrix[2][0],
          ],
          INVARIANT_TOL,
        );
        expectVec3Close(
          bCart,
          [
            lattice.directMatrix[0][1],
            lattice.directMatrix[1][1],
            lattice.directMatrix[2][1],
          ],
          INVARIANT_TOL,
        );
        expectVec3Close(
          cCart,
          [
            lattice.directMatrix[0][2],
            lattice.directMatrix[1][2],
            lattice.directMatrix[2][2],
          ],
          INVARIANT_TOL,
        );

        const combo = directToCartesian(lattice, [0.5, -0.25, 1.5]);
        expectVec3Close(
          combo,
          [
            0.5 * aCart[0] - 0.25 * bCart[0] + 1.5 * cCart[0],
            0.5 * aCart[1] - 0.25 * bCart[1] + 1.5 * cCart[1],
            0.5 * aCart[2] - 0.25 * bCart[2] + 1.5 * cCart[2],
          ],
          INVARIANT_TOL,
        );
      });

      it('совпадает с pymatgen по dSpacing, внешней нормали и primitiveHkl для всех плоскостей', () => {
        expect(testCase.planes.length).toBeGreaterThanOrEqual(5);

        for (const planeRef of testCase.planes) {
          const hkl = toMiller(planeRef.hkl);
          const geom = computePlane(lattice, hkl);

          expect(geom.hkl).toEqual(hkl);
          expect(geom.primitiveHkl).toEqual(planeRef.primitiveHkl);
          expect(
            Math.abs(geom.dSpacing - planeRef.dSpacing),
          ).toBeLessThanOrEqual(ORACLE_TOL);
          expectVec3Close(geom.normal, planeRef.normal, ORACLE_TOL);

          const normLen = Math.hypot(
            geom.normal[0],
            geom.normal[1],
            geom.normal[2],
          );
          expect(Math.abs(normLen - 1)).toBeLessThanOrEqual(INVARIANT_TOL);
        }
      });

      it('совпадает с pymatgen по углам между нормалями граней (interplanarAngle)', () => {
        expect(testCase.anglePairs.length).toBeGreaterThanOrEqual(2);

        for (const pair of testCase.anglePairs) {
          const angle = interplanarAngle(
            lattice,
            toMiller(pair.hkl1),
            toMiller(pair.hkl2),
          );
          expect(Math.abs(angle - pair.angleDeg)).toBeLessThanOrEqual(
            ORACLE_TOL,
          );
        }
      });
    });
  }
});

describe('src/core/lattice — редукция индексов, Бравэ — Миллер и граничные случаи', () => {
  const monoclinicGypsum = buildLattice({
    a: 5.679,
    b: 15.202,
    c: 6.522,
    alpha: 90,
    beta: 118.43,
    gamma: 90,
  });

  const triclinicAlbite = buildLattice({
    a: 8.138,
    b: 12.789,
    c: 7.156,
    alpha: 94.33,
    beta: 116.57,
    gamma: 87.65,
  });

  it('корректно обрабатывает кратные рефлексы (2,0,0), (2,2,2), (4,0,2), (2,0,-4)', () => {
    const cases: readonly {
      readonly multiple: MillerIndices;
      readonly primitive: MillerIndices;
      readonly order: number;
    }[] = [
      { multiple: [2, 0, 0], primitive: [1, 0, 0], order: 2 },
      { multiple: [2, 2, 2], primitive: [1, 1, 1], order: 2 },
      { multiple: [4, 0, 2], primitive: [2, 0, 1], order: 2 },
      { multiple: [2, 0, -4], primitive: [1, 0, -2], order: 2 },
      { multiple: [-6, 9, -15], primitive: [-2, 3, -5], order: 3 },
    ];

    for (const item of cases) {
      expect(reduceMillerIndices(item.multiple)).toEqual(item.primitive);

      const pMult = computePlane(monoclinicGypsum, item.multiple);
      const pPrim = computePlane(monoclinicGypsum, item.primitive);

      expect(pMult.primitiveHkl).toEqual(item.primitive);
      expect(
        Math.abs(pMult.dSpacing - pPrim.dSpacing / item.order),
      ).toBeLessThanOrEqual(INVARIANT_TOL);
      expectVec3Close(pMult.normal, pPrim.normal, INVARIANT_TOL);
    }
  });

  it('вычисляет четырёхиндексные символы Бравэ — Миллера без знакового нуля (-0)', () => {
    expect(toBravaisMiller([1, 0, 0])).toEqual([1, 0, -1, 0]);
    expect(toBravaisMiller([1, 1, 0])).toEqual([1, 1, -2, 0]);
    expect(toBravaisMiller([2, -1, 3])).toEqual([2, -1, -1, 3]);

    const basal = toBravaisMiller([0, 0, 1]);
    expect(basal).toEqual([0, 0, 0, 1]);
    expect(Object.is(basal[2], 0)).toBe(true);
  });

  it('не возвращает NaN в interplanarAngle на параллельных и антипараллельных плоскостях', () => {
    const parallel1 = interplanarAngle(triclinicAlbite, [1, 0, 0], [2, 0, 0]);
    const parallel2 = interplanarAngle(triclinicAlbite, [1, -2, 3], [3, -6, 9]);
    const anti1 = interplanarAngle(triclinicAlbite, [1, 0, 0], [-1, 0, 0]);
    const anti2 = interplanarAngle(triclinicAlbite, [1, -2, 3], [-2, 4, -6]);

    expect(Number.isNaN(parallel1)).toBe(false);
    expect(Number.isNaN(parallel2)).toBe(false);
    expect(Number.isNaN(anti1)).toBe(false);
    expect(Number.isNaN(anti2)).toBe(false);

    expect(parallel1).toBe(0);
    expect(parallel2).toBeCloseTo(0, 6);
    expect(anti1).toBe(180);
    expect(anti2).toBeCloseTo(180, 6);
  });

  it('выбрасывает явные ошибки на некорректных индексах Миллера и параметрах ячейки', () => {
    expect(() => reduceMillerIndices([0, 0, 0])).toThrow();
    expect(() => toBravaisMiller([0, 0, 0])).toThrow();
    expect(() => computePlane(triclinicAlbite, [0, 0, 0])).toThrow();

    expect(() => reduceMillerIndices([1.5, 0, 0])).toThrow();
    expect(() => reduceMillerIndices([Number.NaN, 1, 0])).toThrow();
    expect(() =>
      reduceMillerIndices([Number.POSITIVE_INFINITY, 0, 1]),
    ).toThrow();

    // Неположительные и неконечные длины рёбер ячейки
    expect(() =>
      validateUnitCell({ a: 0, b: 5, c: 5, alpha: 90, beta: 90, gamma: 90 }),
    ).toThrow();
    expect(() =>
      validateUnitCell({ a: 5, b: -3, c: 5, alpha: 90, beta: 90, gamma: 90 }),
    ).toThrow();
    expect(() =>
      buildLattice({
        a: Number.NaN,
        b: 5,
        c: 5,
        alpha: 90,
        beta: 90,
        gamma: 90,
      }),
    ).toThrow();

    // Углы вне интервала (0°, 180°)
    expect(() =>
      validateUnitCell({ a: 5, b: 5, c: 5, alpha: 0, beta: 90, gamma: 90 }),
    ).toThrow();
    expect(() =>
      validateUnitCell({ a: 5, b: 5, c: 5, alpha: 90, beta: 180, gamma: 90 }),
    ).toThrow();
    expect(() =>
      validateUnitCell({ a: 5, b: 5, c: 5, alpha: 90, beta: 90, gamma: -60 }),
    ).toThrow();

    // Физически невозможные и компланарные трёхгранные углы (S <= 0)
    expect(() =>
      validateUnitCell({ a: 5, b: 5, c: 5, alpha: 150, beta: 150, gamma: 150 }),
    ).toThrow();
    expect(() =>
      validateUnitCell({ a: 5, b: 5, c: 5, alpha: 60, beta: 60, gamma: 120 }),
    ).toThrow();

    // Неконечные координаты в directToCartesian
    expect(() =>
      directToCartesian(triclinicAlbite, [Number.NaN, 0, 0]),
    ).toThrow();
    expect(() =>
      directToCartesian(triclinicAlbite, [0, Number.POSITIVE_INFINITY, 0]),
    ).toThrow();
  });
});