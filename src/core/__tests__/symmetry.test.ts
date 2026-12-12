import { describe, expect, it } from 'vitest';
import referenceData from '../../../oracle/reference_cases.json';
import {
  POINT_GROUP_LIST,
  buildLattice,
  checkCellCompatibility,
  generateMillerOrbit,
  generateSimpleFormPlanes,
  getAvailableSettings,
  getCellConstraints,
  getDefaultSetting,
  getPointGroup,
} from '../index';
import type {
  CrystalSystem,
  Mat3,
  MillerIndices,
  PointGroupSymbol,
  SymmetrySetting,
  UnitCellParams,
} from '../index';

interface OracleLatticeCase {
  readonly name: string;
  readonly system: CrystalSystem;
  readonly cell: UnitCellParams;
}

interface OracleSymmetryCase {
  readonly pointGroup: PointGroupSymbol;
  readonly setting: SymmetrySetting;
  readonly system: CrystalSystem;
  readonly order: number;
  readonly isCentrosymmetric: boolean;
  readonly representativeSpaceGroup: number;
  readonly orbits: Readonly<Record<string, readonly (readonly number[])[]>>;
}

interface OracleMineralForm {
  readonly hkl: readonly number[];
  readonly multiplicity: number;
  readonly orbit: readonly (readonly number[])[];
}

interface OracleMineralRegressionCase {
  readonly name: string;
  readonly spaceGroupNumber: number;
  readonly spaceGroupSymbol: string;
  readonly pointGroup: PointGroupSymbol;
  readonly setting: SymmetrySetting;
  readonly system: CrystalSystem;
  readonly forms: readonly OracleMineralForm[];
  readonly orbits: Readonly<Record<string, readonly (readonly number[])[]>>;
}

interface OracleReferenceV2 {
  readonly schemaVersion: number;
  readonly latticeCases: readonly OracleLatticeCase[];
  readonly symmetryCases: readonly OracleSymmetryCase[];
  readonly mineralRegressionCases: readonly OracleMineralRegressionCase[];
}

const IDENTITY_MAT3: Mat3 = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];

const EXPECTED_POLAR_GROUPS: ReadonlySet<PointGroupSymbol> = new Set([
  '1',
  '2',
  'm',
  'mm2',
  '4',
  '4mm',
  '3',
  '3m',
  '6',
  '6mm',
]);

const DSPACING_INVARIANT_TOL = 1e-9;

function mat3Key(m: Mat3): string {
  return `${m[0][0]},${m[0][1]},${m[0][2]};${m[1][0]},${m[1][1]},${m[1][2]};${m[2][0]},${m[2][1]},${m[2][2]}`;
}

function transposeMat3(m: Mat3): Mat3 {
  return [
    [m[0][0], m[1][0], m[2][0]],
    [m[0][1], m[1][1], m[2][1]],
    [m[0][2], m[1][2], m[2][2]],
  ];
}

function mulMat3(a: Mat3, b: Mat3): Mat3 {
  const rows: [number, number, number][] = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (let i = 0; i < 3; i += 1) {
    for (let j = 0; j < 3; j += 1) {
      const val = a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j];
      rows[i][j] = val === 0 ? 0 : val;
    }
  }
  return [rows[0], rows[1], rows[2]];
}

function powMat3(m: Mat3, exp: number): Mat3 {
  let acc: Mat3 = IDENTITY_MAT3;
  for (let k = 0; k < exp; k += 1) {
    acc = mulMat3(acc, m);
  }
  return acc;
}

function detMat3(m: Mat3): number {
  return (
    m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) -
    m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) +
    m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
  );
}

/**
 * Проверяет наличие ненулевого инвариантного вектора `R·v = v` через проектор Рейнольдса:
 * подпространство неподвижных векторов нетривиально тогда и только тогда, когда сумма всех матриц `R` не равна нулю.
 */
function hasInvariantPolarDirection(matrices: readonly Mat3[]): boolean {
  for (let r = 0; r < 3; r += 1) {
    for (let c = 0; c < 3; c += 1) {
      let sum = 0;
      for (const m of matrices) {
        sum += m[r][c];
      }
      if (sum !== 0) {
        return true;
      }
    }
  }
  return false;
}

function assertCleanIntegerMat3(m: Mat3): void {
  for (let r = 0; r < 3; r += 1) {
    for (let c = 0; c < 3; c += 1) {
      const val = m[r][c];
      expect(Number.isInteger(val)).toBe(true);
      if (val === 0) {
        expect(Object.is(val, 0)).toBe(true);
      }
    }
  }
}

function parseSeedKey(key: string): MillerIndices {
  const parts = key.split(',').map(Number);
  if (parts.length !== 3) {
    throw new Error(`Некорректный ключ тестовой грани: "${key}".`);
  }
  return [parts[0], parts[1], parts[2]];
}

function toMiller(arr: readonly number[]): MillerIndices {
  if (arr.length !== 3) {
    throw new Error(`Ожидалось 3 индекса Миллера, получено: ${arr.length}.`);
  }
  return [arr[0], arr[1], arr[2]];
}

describe('src/core/symmetry — 32 точечные группы, 42 установки и групповые аксиомы', () => {
  const oracle = referenceData as unknown as OracleReferenceV2;

  it('содержит ровно 32 канонических класса и разворачивает ровно 42 установки', () => {
    expect(POINT_GROUP_LIST).toHaveLength(32);
    expect(new Set(POINT_GROUP_LIST).size).toBe(32);
    expect(POINT_GROUP_LIST[0]).toBe('1');
    expect(POINT_GROUP_LIST[POINT_GROUP_LIST.length - 1]).toBe('m-3m');

    expect(getAvailableSettings('3m')).toEqual(['3m1', '31m']);
    expect(getAvailableSettings('-3m')).toEqual(['-3m1', '-31m']);
    expect(getAvailableSettings('32')).toEqual(['321', '312']);
    expect(getAvailableSettings('2')).toEqual(['unique_b', 'unique_c']);
    expect(getAvailableSettings('m')).toEqual(['unique_b', 'unique_c']);
    expect(getAvailableSettings('2/m')).toEqual(['unique_b', 'unique_c']);
    expect(getAvailableSettings('mm2')).toEqual(['mm2', 'm2m', '2mm']);
    expect(getAvailableSettings('-42m')).toEqual(['-42m', '-4m2']);
    expect(getAvailableSettings('-6m2')).toEqual(['-6m2', '-62m']);
    expect(getAvailableSettings('mmm')).toEqual(['standard']);

    const defaultSettings = new Set(
      POINT_GROUP_LIST.map((sym) => getDefaultSetting(sym)),
    );
    expect(defaultSettings).toEqual(
      new Set([
        'standard',
        'unique_b',
        'mm2',
        '-42m',
        '321',
        '3m1',
        '-3m1',
        '-6m2',
      ]),
    );

    const allPairs: string[] = [];
    for (const symbol of POINT_GROUP_LIST) {
      const settings = getAvailableSettings(symbol);
      expect(settings[0]).toBe(getDefaultSetting(symbol));
      for (const setting of settings) {
        allPairs.push(`${symbol}:${setting}`);
      }
    }
    expect(allPairs).toHaveLength(42);
  });

  it('кэширует PointGroupData и выделяет ровно 10 полярных классов', () => {
    const polarFound: PointGroupSymbol[] = [];

    for (const symbol of POINT_GROUP_LIST) {
      const pgDefault = getPointGroup(symbol);
      const pgExplicit = getPointGroup(symbol, getDefaultSetting(symbol));
      expect(pgDefault).toBe(pgExplicit);
      expect(pgDefault.schoenflies.length).toBeGreaterThan(0);
      expect(POINT_GROUP_LIST).toContain(pgDefault.laueClass);

      if (pgDefault.isPolar) {
        polarFound.push(symbol);
      }

      for (const setting of getAvailableSettings(symbol)) {
        const pg = getPointGroup(symbol, setting);
        const directMatrices = pg.operations.map((op) => op.directMatrix);
        expect(pg.isPolar).toBe(EXPECTED_POLAR_GROUPS.has(symbol));
        expect(hasInvariantPolarDirection(directMatrices)).toBe(pg.isPolar);
      }
    }

    expect(polarFound).toHaveLength(10);
    expect(new Set(polarFound)).toEqual(EXPECTED_POLAR_GROUPS);
  });

  it('выполняет групповые аксиомы (единица I первой, замкнутость, обратный элемент, det=±1, (R⁻¹)ᵀ) для всех 42 установок', () => {
    for (const symbol of POINT_GROUP_LIST) {
      for (const setting of getAvailableSettings(symbol)) {
        const pg = getPointGroup(symbol, setting);
        expect(pg.operations.length).toBe(pg.order);
        expect(pg.operations[0].directMatrix).toEqual(IDENTITY_MAT3);
        expect(pg.operations[0].millerMatrix).toEqual(IDENTITY_MAT3);
        expect(pg.operations[0].det).toBe(1);
        expect(pg.operations[0].order).toBe(1);

        const keySet = new Set<string>(
          pg.operations.map((op) => mat3Key(op.directMatrix)),
        );
        expect(keySet.size).toBe(pg.order);

        for (const op of pg.operations) {
          assertCleanIntegerMat3(op.directMatrix);
          assertCleanIntegerMat3(op.millerMatrix);

          const det = detMat3(op.directMatrix);
          expect(op.det).toBe(det);
          expect(op.det === 1 || op.det === -1).toBe(true);

          // Проверка тождества Rᵀ · (R⁻¹)ᵀ = I
          expect(mulMat3(transposeMat3(op.directMatrix), op.millerMatrix)).toEqual(
            IDENTITY_MAT3,
          );

          // Обратная матрица R⁻¹ = ((R⁻¹)ᵀ)ᵀ обязана принадлежать группе
          const rInverse = transposeMat3(op.millerMatrix);
          expect(keySet.has(mat3Key(rInverse))).toBe(true);
          expect(mulMat3(op.directMatrix, rInverse)).toEqual(IDENTITY_MAT3);

          // Проверка минимального порядка операции R^order = I
          expect([1, 2, 3, 4, 6]).toContain(op.order);
          expect(powMat3(op.directMatrix, op.order)).toEqual(IDENTITY_MAT3);
          for (let k = 1; k < op.order; k += 1) {
            expect(powMat3(op.directMatrix, k)).not.toEqual(IDENTITY_MAT3);
          }
        }

        // Полная замкнутость таблицы умножения Кэли
        for (const opA of pg.operations) {
          for (const opB of pg.operations) {
            const product = mulMat3(opA.directMatrix, opB.directMatrix);
            expect(keySet.has(mat3Key(product))).toBe(true);
          }
        }
      }
    }
  });

  it('полностью совпадает со всеми 42 эталонными конфигурациями из oracle/reference_cases.json', () => {
    expect(oracle.schemaVersion).toBeGreaterThanOrEqual(2);
    expect(oracle.symmetryCases).toHaveLength(42);

    for (const refCase of oracle.symmetryCases) {
      const pg = getPointGroup(refCase.pointGroup, refCase.setting);
      expect(pg.symbol).toBe(refCase.pointGroup);
      expect(pg.setting).toBe(refCase.setting);
      expect(pg.system).toBe(refCase.system);
      expect(pg.order).toBe(refCase.order);
      expect(pg.isCentrosymmetric).toBe(refCase.isCentrosymmetric);

      const orbitEntries = Object.entries(refCase.orbits);
      expect(orbitEntries).toHaveLength(9);

      for (const [seedKey, expectedOrbit] of orbitEntries) {
        const seedHkl = parseSeedKey(seedKey);
        const actualOrbit = generateMillerOrbit(pg, seedHkl);
        expect(actualOrbit).toEqual(expectedOrbit);

        for (const face of actualOrbit) {
          for (const idx of face) {
            if (idx === 0) {
              expect(Object.is(idx, 0)).toBe(true);
            }
          }
        }
      }
    }
  });
});

describe('src/core/symmetry — регрессия реальных минералов и построение простых форм', () => {
  const oracle = referenceData as unknown as OracleReferenceV2;

  it('воспроизводит эталонные кратности и орбиты простых форм Турмалина (3m1), Корунда (-3m1) и Кордиерита (mmm)', () => {
    expect(oracle.mineralRegressionCases).toHaveLength(3);

    for (const mineral of oracle.mineralRegressionCases) {
      const pg = getPointGroup(mineral.pointGroup, mineral.setting);
      expect(pg.system).toBe(mineral.system);

      for (const form of mineral.forms) {
        const seed = toMiller(form.hkl);
        const orbit = generateMillerOrbit(pg, seed);
        expect(orbit).toHaveLength(form.multiplicity);
        expect(orbit).toEqual(form.orbit);
      }
    }

    // Явная проверка исправления ошибки класса 3m: в 3m1 у {2,0,-1} ровно 3 грани, а в 31m — 6 граней
    const tourmaline3m1 = getPointGroup('3m', '3m1');
    const trigonal31m = getPointGroup('3m', '31m');
    expect(generateMillerOrbit(tourmaline3m1, [2, 0, -1])).toHaveLength(3);
    expect(generateMillerOrbit(tourmaline3m1, [1, 1, 0])).toHaveLength(6);
    expect(generateMillerOrbit(tourmaline3m1, [2, 1, -2])).toHaveLength(6);
    expect(generateMillerOrbit(trigonal31m, [2, 0, -1])).toHaveLength(6);

    const corundum = getPointGroup('-3m', '-3m1');
    expect(generateMillerOrbit(corundum, [1, 0, 4])).toHaveLength(6);
    expect(generateMillerOrbit(corundum, [1, 1, 6])).toHaveLength(12);
    expect(generateMillerOrbit(corundum, [2, 1, 4])).toHaveLength(12);

    const cordierite = getPointGroup('mmm', 'standard');
    expect(generateMillerOrbit(cordierite, [1, 0, 0])).toHaveLength(2);
    expect(generateMillerOrbit(cordierite, [1, 1, 0])).toHaveLength(4);
    expect(generateMillerOrbit(cordierite, [1, 1, 2])).toHaveLength(8);
  });

  it('гарантирует одинаковое межплоскостное расстояние dSpacing у всех граней простой формы на реальных минералах', () => {
    const mineralSpecs: readonly {
      readonly latticeName: string;
      readonly pointGroup: PointGroupSymbol;
      readonly setting: SymmetrySetting;
      readonly testForms: readonly MillerIndices[];
    }[] = [
      {
        latticeName: 'Кордиерит',
        pointGroup: 'mmm',
        setting: 'standard',
        testForms: [
          [1, 0, 0],
          [1, 1, 0],
          [1, 1, 2],
        ],
      },
      {
        latticeName: 'Корунд (Al2O3)',
        pointGroup: '-3m',
        setting: '-3m1',
        testForms: [
          [1, 0, 4],
          [1, 1, 6],
          [2, 1, 4],
        ],
      },
      {
        latticeName: 'Турмалин',
        pointGroup: '3m',
        setting: '3m1',
        testForms: [
          [2, 0, -1],
          [4, 0, -2],
          [2, 1, -2],
        ],
      },
      {
        latticeName: 'Гипс',
        pointGroup: '2/m',
        setting: 'unique_b',
        testForms: [
          [0, 1, 0],
          [1, 1, 0],
          [-1, 1, 1],
          [2, 0, -4],
        ],
      },
      {
        latticeName: 'Альбит',
        pointGroup: '-1',
        setting: 'standard',
        testForms: [
          [1, 1, 0],
          [-2, 0, 1],
          [2, 2, -2],
        ],
      },
    ];

    for (const spec of mineralSpecs) {
      const latticeRef = oracle.latticeCases.find(
        (item) => item.name === spec.latticeName,
      );
      expect(latticeRef).toBeDefined();
      const lattice = buildLattice(latticeRef!.cell);
      const pg = getPointGroup(spec.pointGroup, spec.setting);

      for (const hkl of spec.testForms) {
        const planes = generateSimpleFormPlanes(lattice, pg, hkl);
        expect(planes.length).toBeGreaterThan(0);

        const refDSpacing = planes[0].dSpacing;
        for (const plane of planes) {
          expect(plane.hkl).toEqual(plane.primitiveHkl);
          expect(Math.abs(plane.dSpacing - refDSpacing)).toBeLessThanOrEqual(
            DSPACING_INVARIANT_TOL,
          );
          const normalLen = Math.hypot(
            plane.normal[0],
            plane.normal[1],
            plane.normal[2],
          );
          expect(Math.abs(normalLen - 1)).toBeLessThanOrEqual(
            DSPACING_INVARIANT_TOL,
          );
        }
      }
    }

    // Проверка опции reduce в generateMillerOrbit
    const tourmalinePg = getPointGroup('3m', '3m1');
    expect(generateMillerOrbit(tourmalinePg, [4, 0, -2])).toEqual([
      [-4, 4, -2],
      [0, -4, -2],
      [4, 0, -2],
    ]);
    expect(
      generateMillerOrbit(tourmalinePg, [4, 0, -2], { reduce: true }),
    ).toEqual([
      [-2, 2, -1],
      [0, -2, -1],
      [2, 0, -1],
    ]);
  });
});

describe('src/core/symmetry — ограничения ячейки, совместимость и обработка ошибок', () => {
  it('возвращает точные симметрийные ограничения getCellConstraints для всех 7 сингоний', () => {
    expect(getCellConstraints('triclinic')).toEqual({
      system: 'triclinic',
      setting: 'standard',
      equalLengths: [],
      fixedAngles: {},
    });

    expect(getCellConstraints('monoclinic')).toEqual({
      system: 'monoclinic',
      setting: 'unique_b',
      equalLengths: [],
      fixedAngles: { alpha: 90, gamma: 90 },
    });

    expect(getCellConstraints('monoclinic', 'unique_c')).toEqual({
      system: 'monoclinic',
      setting: 'unique_c',
      equalLengths: [],
      fixedAngles: { alpha: 90, beta: 90 },
    });

    expect(getCellConstraints('orthorhombic')).toEqual({
      system: 'orthorhombic',
      setting: 'standard',
      equalLengths: [],
      fixedAngles: { alpha: 90, beta: 90, gamma: 90 },
    });

    expect(getCellConstraints('tetragonal')).toEqual({
      system: 'tetragonal',
      setting: 'standard',
      equalLengths: [['a', 'b']],
      fixedAngles: { alpha: 90, beta: 90, gamma: 90 },
    });

    expect(getCellConstraints('trigonal', '3m1')).toEqual({
      system: 'trigonal',
      setting: '3m1',
      equalLengths: [['a', 'b']],
      fixedAngles: { alpha: 90, beta: 90, gamma: 120 },
    });

    expect(getCellConstraints('hexagonal')).toEqual({
      system: 'hexagonal',
      setting: 'standard',
      equalLengths: [['a', 'b']],
      fixedAngles: { alpha: 90, beta: 90, gamma: 120 },
    });

    expect(getCellConstraints('cubic')).toEqual({
      system: 'cubic',
      setting: 'standard',
      equalLengths: [['a', 'b', 'c']],
      fixedAngles: { alpha: 90, beta: 90, gamma: 90 },
    });
  });

  it('корректно диагностирует совместимые и несовместимые параметры ячейки в checkCellCompatibility', () => {
    expect(
      checkCellCompatibility(
        { a: 4.754, b: 4.754, c: 12.99, alpha: 90, beta: 90, gamma: 120 },
        'trigonal',
        '-3m1',
      ),
    ).toEqual([]);

    expect(
      checkCellCompatibility(
        { a: 5.679, b: 15.202, c: 6.522, alpha: 90, beta: 118.43, gamma: 90 },
        'monoclinic',
        'unique_b',
      ),
    ).toEqual([]);

    expect(
      checkCellCompatibility(
        { a: 5.64, b: 5.64, c: 5.64, alpha: 90, beta: 90, gamma: 90 },
        'cubic',
      ),
    ).toEqual([]);

    // Предупреждение при gamma = 90° в тригональной сингонии
    const trigonalGamma90Warnings = checkCellCompatibility(
      { a: 5, b: 5, c: 12, alpha: 90, beta: 90, gamma: 90 },
      'trigonal',
    );
    expect(trigonalGamma90Warnings.length).toBeGreaterThan(0);
    expect(trigonalGamma90Warnings.some((msg) => msg.includes('gamma'))).toBe(
      true,
    );

    // Предупреждение при a != b в тетрагональной сингонии
    const tetragonalUnequalAB = checkCellCompatibility(
      { a: 4.59, b: 5.12, c: 2.96, alpha: 90, beta: 90, gamma: 90 },
      'tetragonal',
    );
    expect(tetragonalUnequalAB.length).toBeGreaterThan(0);
    expect(tetragonalUnequalAB.some((msg) => msg.includes('a = b'))).toBe(true);

    // Нарушение a = b = c в кубической сингонии и неверная моноклинная ось
    expect(
      checkCellCompatibility(
        { a: 5, b: 5, c: 5.05, alpha: 90, beta: 90, gamma: 90 },
        'cubic',
      ).length,
    ).toBeGreaterThan(0);

    expect(
      checkCellCompatibility(
        { a: 5.679, b: 15.202, c: 6.522, alpha: 90, beta: 118.43, gamma: 90 },
        'monoclinic',
        'unique_c',
      ).length,
    ).toBeGreaterThan(0);

    // Учёт пользовательского допуска tol
    expect(
      checkCellCompatibility(
        { a: 5.0, b: 5.004, c: 8.0, alpha: 90, beta: 90, gamma: 90 },
        'tetragonal',
        'standard',
        0.01,
      ),
    ).toEqual([]);

    // Физически невалидная ячейка возвращает диагностическое предупреждение
    expect(
      checkCellCompatibility(
        { a: -5, b: 5, c: 5, alpha: 90, beta: 90, gamma: 90 },
        'cubic',
      ).length,
    ).toBeGreaterThan(0);
  });

  it('выбрасывает явные ошибки на невалидных установках и нулевых / нецелых индексах Миллера', () => {
    expect(() => getPointGroup('3m', 'standard')).toThrow();
    expect(() => getPointGroup('mmm', 'mm2')).toThrow();
    expect(() => getPointGroup('2/m', 'standard')).toThrow();
    expect(() => getPointGroup('-42m', 'standard')).toThrow();
    expect(() =>
      getPointGroup('invalid' as unknown as PointGroupSymbol),
    ).toThrow();

    expect(() => getCellConstraints('monoclinic', 'standard')).toThrow();
    expect(() => getCellConstraints('cubic', 'unique_b')).toThrow();
    expect(() =>
      checkCellCompatibility(
        { a: 5, b: 5, c: 5, alpha: 90, beta: 90, gamma: 90 },
        'cubic',
        '3m1',
      ),
    ).toThrow();
    expect(() =>
      checkCellCompatibility(
        { a: 5, b: 5, c: 5, alpha: 90, beta: 90, gamma: 90 },
        'cubic',
        'standard',
        -1e-3,
      ),
    ).toThrow();

    const pg = getPointGroup('m-3m');
    const lattice = buildLattice({
      a: 5.64,
      b: 5.64,
      c: 5.64,
      alpha: 90,
      beta: 90,
      gamma: 90,
    });

    expect(() => generateMillerOrbit(pg, [0, 0, 0])).toThrow();
    expect(() =>
      generateMillerOrbit(pg, [0, 0, 0], { reduce: true }),
    ).toThrow();
    expect(() => generateMillerOrbit(pg, [1.5, 0, 0])).toThrow();
    expect(() => generateMillerOrbit(pg, [Number.NaN, 1, 0])).toThrow();
    expect(() =>
      generateSimpleFormPlanes(lattice, pg, [0, 0, 0]),
    ).toThrow();
    expect(() =>
      generateSimpleFormPlanes(lattice, pg, [1, 0.25, 0]),
    ).toThrow();
  });
});