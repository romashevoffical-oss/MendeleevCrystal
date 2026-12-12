import { computePlane, reduceMillerIndices, validateUnitCell } from './lattice';
import type {
  CellConstraints,
  CrystalSystem,
  LatticeData,
  Mat3,
  MillerIndices,
  PlaneGeometry,
  PointGroupData,
  PointGroupSymbol,
  SymmetryOperation,
  SymmetrySetting,
  UnitCellParams,
} from './types';

/** Опции генерации симметрийной орбиты индексов Миллера `{hkl}`. */
export interface MillerOrbitOptions {
  /** Приводить ли исходный индекс `(h, k, l)` к взаимно простой тройке (по умолчанию `false`). */
  readonly reduce?: boolean;
}

/** Допуск по умолчанию при проверке совместимости параметров элементарной ячейки с сингонией. */
const DEFAULT_CELL_COMPATIBILITY_TOL = 1e-3;

/** Максимально возможный порядок кристаллографической точечной группы (`m-3m`). */
const MAX_POINT_GROUP_ORDER = 48;

/** Тождественная матрица `I`: `(x, y, z) -> (x, y, z)`. */
const IDENTITY_MAT3: Mat3 = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];

/** Матрица инверсии `-I`: `(x, y, z) -> (-x, -y, -z)`. */
const INVERSION_MAT3: Mat3 = [
  [-1, 0, 0],
  [0, -1, 0],
  [0, 0, -1],
];

/** Поворот 2-го порядка вокруг оси `a` (`[100]`): `(x, y, z) -> (x, -y, -z)`. */
const C2_X: Mat3 = [
  [1, 0, 0],
  [0, -1, 0],
  [0, 0, -1],
];

/** Поворот 2-го порядка вокруг оси `b` (`[010]`): `(x, y, z) -> (-x, y, -z)`. */
const C2_Y: Mat3 = [
  [-1, 0, 0],
  [0, 1, 0],
  [0, 0, -1],
];

/** Поворот 2-го порядка вокруг оси `c` (`[001]`): `(x, y, z) -> (-x, -y, z)`. */
const C2_Z: Mat3 = [
  [-1, 0, 0],
  [0, -1, 0],
  [0, 0, 1],
];

/** Зеркальное отражение в плоскости, перпендикулярной оси `a`: `(x, y, z) -> (-x, y, z)`. */
const MIRROR_X: Mat3 = [
  [-1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];

/** Зеркальное отражение в плоскости, перпендикулярной оси `b`: `(x, y, z) -> (x, -y, z)`. */
const MIRROR_Y: Mat3 = [
  [1, 0, 0],
  [0, -1, 0],
  [0, 0, 1],
];

/** Зеркальное отражение в плоскости, перпендикулярной оси `c`: `(x, y, z) -> (x, y, -z)`. */
const MIRROR_Z: Mat3 = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, -1],
];

/** Поворот 4-го порядка `4+` вокруг оси `c`: `(x, y, z) -> (-y, x, z)`. */
const C4_Z: Mat3 = [
  [0, -1, 0],
  [1, 0, 0],
  [0, 0, 1],
];

/** Инверсионный поворот `-4+` вокруг оси `c`: `(x, y, z) -> (y, -x, -z)`. */
const S4_Z: Mat3 = [
  [0, 1, 0],
  [-1, 0, 0],
  [0, 0, -1],
];

/** Поворот 3-го порядка `3+` вокруг оси `c` в гексагональном базисе (`gamma = 120°`). */
const C3_HEX: Mat3 = [
  [0, -1, 0],
  [1, -1, 0],
  [0, 0, 1],
];

/** Поворот 6-го порядка `6+` вокруг оси `c` в гексагональном базисе (`gamma = 120°`). */
const C6_HEX: Mat3 = [
  [1, -1, 0],
  [1, 0, 0],
  [0, 0, 1],
];

/** Ось 2-го порядка для тригональной установки `321` (#150 `P321`). */
const C2_HEX_321: Mat3 = [
  [0, 1, 0],
  [1, 0, 0],
  [0, 0, -1],
];

/** Ось 2-го порядка для тригональной установки `312` (#149 `P312`). */
const C2_HEX_312: Mat3 = [
  [0, -1, 0],
  [-1, 0, 0],
  [0, 0, -1],
];

/** Зеркальная плоскость для тригональной установки `3m1` (#156 `P3m1`, #160 `R3m`). */
const MIRROR_HEX_3M1: Mat3 = [
  [0, -1, 0],
  [-1, 0, 0],
  [0, 0, 1],
];

/** Зеркальная плоскость для тригональной установки `31m` (#157 `P31m`). */
const MIRROR_HEX_31M: Mat3 = [
  [0, 1, 0],
  [1, 0, 0],
  [0, 0, 1],
];

/** Поворот 3-го порядка `3+` вокруг пространственной диагонали `[111]` кубической решётки. */
const C3_CUBIC_111: Mat3 = [
  [0, 0, 1],
  [1, 0, 0],
  [0, 1, 0],
];

/** Внутренняя спецификация одной установки точечной группы. */
interface PointGroupSettingSpec {
  readonly setting: SymmetrySetting;
  readonly generators: readonly Mat3[];
}

/** Внутренние метаданные канонической точечной группы. */
interface PointGroupMeta {
  readonly symbol: PointGroupSymbol;
  readonly system: CrystalSystem;
  readonly schoenflies: string;
  readonly laueClass: PointGroupSymbol;
  readonly expectedOrder: number;
  readonly isPolar: boolean;
  readonly settings: readonly PointGroupSettingSpec[];
}

/** Полный реестр всех 32 кристаллографических точечных групп и их 42 установок. */
const POINT_GROUP_SPECS: Readonly<Record<PointGroupSymbol, PointGroupMeta>> = {
  // Триклинная сингония
  '1': {
    symbol: '1',
    system: 'triclinic',
    schoenflies: 'C1',
    laueClass: '-1',
    expectedOrder: 1,
    isPolar: true,
    settings: [{ setting: 'standard', generators: [] }],
  },
  '-1': {
    symbol: '-1',
    system: 'triclinic',
    schoenflies: 'Ci',
    laueClass: '-1',
    expectedOrder: 2,
    isPolar: false,
    settings: [{ setting: 'standard', generators: [INVERSION_MAT3] }],
  },

  // Моноклинная сингония
  '2': {
    symbol: '2',
    system: 'monoclinic',
    schoenflies: 'C2',
    laueClass: '2/m',
    expectedOrder: 2,
    isPolar: true,
    settings: [
      { setting: 'unique_b', generators: [C2_Y] },
      { setting: 'unique_c', generators: [C2_Z] },
    ],
  },
  m: {
    symbol: 'm',
    system: 'monoclinic',
    schoenflies: 'Cs',
    laueClass: '2/m',
    expectedOrder: 2,
    isPolar: true,
    settings: [
      { setting: 'unique_b', generators: [MIRROR_Y] },
      { setting: 'unique_c', generators: [MIRROR_Z] },
    ],
  },
  '2/m': {
    symbol: '2/m',
    system: 'monoclinic',
    schoenflies: 'C2h',
    laueClass: '2/m',
    expectedOrder: 4,
    isPolar: false,
    settings: [
      { setting: 'unique_b', generators: [C2_Y, INVERSION_MAT3] },
      { setting: 'unique_c', generators: [C2_Z, INVERSION_MAT3] },
    ],
  },

  // Орторомбическая (ромбическая) сингония
  '222': {
    symbol: '222',
    system: 'orthorhombic',
    schoenflies: 'D2',
    laueClass: 'mmm',
    expectedOrder: 4,
    isPolar: false,
    settings: [{ setting: 'standard', generators: [C2_Z, C2_X] }],
  },
  mm2: {
    symbol: 'mm2',
    system: 'orthorhombic',
    schoenflies: 'C2v',
    laueClass: 'mmm',
    expectedOrder: 4,
    isPolar: true,
    settings: [
      { setting: 'mm2', generators: [MIRROR_X, MIRROR_Y] },
      { setting: 'm2m', generators: [MIRROR_X, MIRROR_Z] },
      { setting: '2mm', generators: [MIRROR_Y, MIRROR_Z] },
    ],
  },
  mmm: {
    symbol: 'mmm',
    system: 'orthorhombic',
    schoenflies: 'D2h',
    laueClass: 'mmm',
    expectedOrder: 8,
    isPolar: false,
    settings: [{ setting: 'standard', generators: [C2_Z, C2_X, INVERSION_MAT3] }],
  },

  // Тетрагональная сингония
  '4': {
    symbol: '4',
    system: 'tetragonal',
    schoenflies: 'C4',
    laueClass: '4/m',
    expectedOrder: 4,
    isPolar: true,
    settings: [{ setting: 'standard', generators: [C4_Z] }],
  },
  '-4': {
    symbol: '-4',
    system: 'tetragonal',
    schoenflies: 'S4',
    laueClass: '4/m',
    expectedOrder: 4,
    isPolar: false,
    settings: [{ setting: 'standard', generators: [S4_Z] }],
  },
  '4/m': {
    symbol: '4/m',
    system: 'tetragonal',
    schoenflies: 'C4h',
    laueClass: '4/m',
    expectedOrder: 8,
    isPolar: false,
    settings: [{ setting: 'standard', generators: [C4_Z, INVERSION_MAT3] }],
  },
  '422': {
    symbol: '422',
    system: 'tetragonal',
    schoenflies: 'D4',
    laueClass: '4/mmm',
    expectedOrder: 8,
    isPolar: false,
    settings: [{ setting: 'standard', generators: [C4_Z, C2_X] }],
  },
  '4mm': {
    symbol: '4mm',
    system: 'tetragonal',
    schoenflies: 'C4v',
    laueClass: '4/mmm',
    expectedOrder: 8,
    isPolar: true,
    settings: [{ setting: 'standard', generators: [C4_Z, MIRROR_X] }],
  },
  '-42m': {
    symbol: '-42m',
    system: 'tetragonal',
    schoenflies: 'D2d',
    laueClass: '4/mmm',
    expectedOrder: 8,
    isPolar: false,
    settings: [
      { setting: '-42m', generators: [S4_Z, C2_X] },
      { setting: '-4m2', generators: [S4_Z, MIRROR_X] },
    ],
  },
  '4/mmm': {
    symbol: '4/mmm',
    system: 'tetragonal',
    schoenflies: 'D4h',
    laueClass: '4/mmm',
    expectedOrder: 16,
    isPolar: false,
    settings: [{ setting: 'standard', generators: [C4_Z, C2_X, INVERSION_MAT3] }],
  },

  // Тригональная сингония (в гексагональном базисе gamma = 120°)
  '3': {
    symbol: '3',
    system: 'trigonal',
    schoenflies: 'C3',
    laueClass: '-3',
    expectedOrder: 3,
    isPolar: true,
    settings: [{ setting: 'standard', generators: [C3_HEX] }],
  },
  '-3': {
    symbol: '-3',
    system: 'trigonal',
    schoenflies: 'C3i',
    laueClass: '-3',
    expectedOrder: 6,
    isPolar: false,
    settings: [{ setting: 'standard', generators: [C3_HEX, INVERSION_MAT3] }],
  },
  '32': {
    symbol: '32',
    system: 'trigonal',
    schoenflies: 'D3',
    laueClass: '-3m',
    expectedOrder: 6,
    isPolar: false,
    settings: [
      { setting: '321', generators: [C3_HEX, C2_HEX_321] },
      { setting: '312', generators: [C3_HEX, C2_HEX_312] },
    ],
  },
  '3m': {
    symbol: '3m',
    system: 'trigonal',
    schoenflies: 'C3v',
    laueClass: '-3m',
    expectedOrder: 6,
    isPolar: true,
    settings: [
      { setting: '3m1', generators: [C3_HEX, MIRROR_HEX_3M1] },
      { setting: '31m', generators: [C3_HEX, MIRROR_HEX_31M] },
    ],
  },
  '-3m': {
    symbol: '-3m',
    system: 'trigonal',
    schoenflies: 'D3d',
    laueClass: '-3m',
    expectedOrder: 12,
    isPolar: false,
    settings: [
      { setting: '-3m1', generators: [C3_HEX, MIRROR_HEX_3M1, INVERSION_MAT3] },
      { setting: '-31m', generators: [C3_HEX, MIRROR_HEX_31M, INVERSION_MAT3] },
    ],
  },

  // Гексагональная сингония
  '6': {
    symbol: '6',
    system: 'hexagonal',
    schoenflies: 'C6',
    laueClass: '6/m',
    expectedOrder: 6,
    isPolar: true,
    settings: [{ setting: 'standard', generators: [C6_HEX] }],
  },
  '-6': {
    symbol: '-6',
    system: 'hexagonal',
    schoenflies: 'C3h',
    laueClass: '6/m',
    expectedOrder: 6,
    isPolar: false,
    settings: [{ setting: 'standard', generators: [C3_HEX, MIRROR_Z] }],
  },
  '6/m': {
    symbol: '6/m',
    system: 'hexagonal',
    schoenflies: 'C6h',
    laueClass: '6/m',
    expectedOrder: 12,
    isPolar: false,
    settings: [{ setting: 'standard', generators: [C6_HEX, INVERSION_MAT3] }],
  },
  '622': {
    symbol: '622',
    system: 'hexagonal',
    schoenflies: 'D6',
    laueClass: '6/mmm',
    expectedOrder: 12,
    isPolar: false,
    settings: [{ setting: 'standard', generators: [C6_HEX, C2_HEX_321] }],
  },
  '6mm': {
    symbol: '6mm',
    system: 'hexagonal',
    schoenflies: 'C6v',
    laueClass: '6/mmm',
    expectedOrder: 12,
    isPolar: true,
    settings: [{ setting: 'standard', generators: [C6_HEX, MIRROR_HEX_3M1] }],
  },
  '-6m2': {
    symbol: '-6m2',
    system: 'hexagonal',
    schoenflies: 'D3h',
    laueClass: '6/mmm',
    expectedOrder: 12,
    isPolar: false,
    settings: [
      { setting: '-6m2', generators: [C3_HEX, MIRROR_HEX_3M1, MIRROR_Z] },
      { setting: '-62m', generators: [C3_HEX, MIRROR_HEX_31M, MIRROR_Z] },
    ],
  },
  '6/mmm': {
    symbol: '6/mmm',
    system: 'hexagonal',
    schoenflies: 'D6h',
    laueClass: '6/mmm',
    expectedOrder: 24,
    isPolar: false,
    settings: [{ setting: 'standard', generators: [C6_HEX, MIRROR_HEX_3M1, INVERSION_MAT3] }],
  },

  // Кубическая сингония
  '23': {
    symbol: '23',
    system: 'cubic',
    schoenflies: 'T',
    laueClass: 'm-3',
    expectedOrder: 12,
    isPolar: false,
    settings: [{ setting: 'standard', generators: [C2_Z, C3_CUBIC_111] }],
  },
  'm-3': {
    symbol: 'm-3',
    system: 'cubic',
    schoenflies: 'Th',
    laueClass: 'm-3',
    expectedOrder: 24,
    isPolar: false,
    settings: [{ setting: 'standard', generators: [C2_Z, C3_CUBIC_111, INVERSION_MAT3] }],
  },
  '432': {
    symbol: '432',
    system: 'cubic',
    schoenflies: 'O',
    laueClass: 'm-3m',
    expectedOrder: 24,
    isPolar: false,
    settings: [{ setting: 'standard', generators: [C4_Z, C3_CUBIC_111] }],
  },
  '-43m': {
    symbol: '-43m',
    system: 'cubic',
    schoenflies: 'Td',
    laueClass: 'm-3m',
    expectedOrder: 24,
    isPolar: false,
    settings: [{ setting: 'standard', generators: [S4_Z, C3_CUBIC_111] }],
  },
  'm-3m': {
    symbol: 'm-3m',
    system: 'cubic',
    schoenflies: 'Oh',
    laueClass: 'm-3m',
    expectedOrder: 48,
    isPolar: false,
    settings: [{ setting: 'standard', generators: [C4_Z, C3_CUBIC_111, INVERSION_MAT3] }],
  },
};

/** Допустимые кристаллографические установки для каждой из 7 сингоний (первая — по умолчанию). */
const SYSTEM_ALLOWED_SETTINGS: Readonly<Record<CrystalSystem, readonly SymmetrySetting[]>> = {
  triclinic: ['standard'],
  monoclinic: ['unique_b', 'unique_c'],
  orthorhombic: ['standard', 'mm2', 'm2m', '2mm'],
  tetragonal: ['standard', '-42m', '-4m2'],
  trigonal: ['standard', '321', '312', '3m1', '31m', '-3m1', '-31m'],
  hexagonal: ['standard', '-6m2', '-62m'],
  cubic: ['standard'],
};

/**
 * Упорядоченный канонический список всех 32 кристаллографических точечных групп
 * по Герману — Могену (от триклинной `'1'` до кубической `'m-3m'`).
 */
export const POINT_GROUP_LIST: readonly PointGroupSymbol[] = [
  '1',
  '-1',
  '2',
  'm',
  '2/m',
  '222',
  'mm2',
  'mmm',
  '4',
  '-4',
  '4/m',
  '422',
  '4mm',
  '-42m',
  '4/mmm',
  '3',
  '-3',
  '32',
  '3m',
  '-3m',
  '6',
  '-6',
  '6/m',
  '622',
  '6mm',
  '-6m2',
  '6/mmm',
  '23',
  'm-3',
  '432',
  '-43m',
  'm-3m',
];

/** Модульный кэш предвычисленных объектов `PointGroupData` по ключу `symbol:setting`. */
const pointGroupCache = new Map<string, PointGroupData>();

/** Кэш списков доступных установок для каждой точечной группы. */
const availableSettingsCache = new Map<PointGroupSymbol, readonly SymmetrySetting[]>();

/** Нормализует `-0` в `0` для строгих целочисленных и матричных сравнений. */
function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

/** Формирует строковый ключ целочисленной матрицы 3×3. */
function mat3Key(m: Mat3): string {
  return `${m[0][0]},${m[0][1]},${m[0][2]};${m[1][0]},${m[1][1]},${m[1][2]};${m[2][0]},${m[2][1]},${m[2][2]}`;
}

/** Проверяет поэлементное равенство двух матриц 3×3. */
function isMat3Equal(a: Mat3, b: Mat3): boolean {
  return (
    a[0][0] === b[0][0] &&
    a[0][1] === b[0][1] &&
    a[0][2] === b[0][2] &&
    a[1][0] === b[1][0] &&
    a[1][1] === b[1][1] &&
    a[1][2] === b[1][2] &&
    a[2][0] === b[2][0] &&
    a[2][1] === b[2][1] &&
    a[2][2] === b[2][2]
  );
}

/** Лексикографическое сравнение двух целочисленных матриц 3×3 по строкам. */
function compareMat3(a: Mat3, b: Mat3): number {
  for (let r = 0; r < 3; r += 1) {
    for (let c = 0; c < 3; c += 1) {
      if (a[r][c] !== b[r][c]) {
        return a[r][c] - b[r][c];
      }
    }
  }
  return 0;
}

/** Точно перемножает две целочисленные матрицы 3×3 (`A · B`) без появления `-0`. */
function mulIntMat3(a: Mat3, b: Mat3): Mat3 {
  return [
    [
      normalizeZero(a[0][0] * b[0][0] + a[0][1] * b[1][0] + a[0][2] * b[2][0]),
      normalizeZero(a[0][0] * b[0][1] + a[0][1] * b[1][1] + a[0][2] * b[2][1]),
      normalizeZero(a[0][0] * b[0][2] + a[0][1] * b[1][2] + a[0][2] * b[2][2]),
    ],
    [
      normalizeZero(a[1][0] * b[0][0] + a[1][1] * b[1][0] + a[1][2] * b[2][0]),
      normalizeZero(a[1][0] * b[0][1] + a[1][1] * b[1][1] + a[1][2] * b[2][1]),
      normalizeZero(a[1][0] * b[0][2] + a[1][1] * b[1][2] + a[1][2] * b[2][2]),
    ],
    [
      normalizeZero(a[2][0] * b[0][0] + a[2][1] * b[1][0] + a[2][2] * b[2][0]),
      normalizeZero(a[2][0] * b[0][1] + a[2][1] * b[1][1] + a[2][2] * b[2][1]),
      normalizeZero(a[2][0] * b[0][2] + a[2][1] * b[1][2] + a[2][2] * b[2][2]),
    ],
  ];
}

/**
 * Вычисляет точный определитель `det(R) ∈ {1, -1}` и целочисленную матрицу
 * преобразования индексов Миллера `(R⁻¹)ᵀ = C / det(R)` через алгебраические дополнения.
 */
function computeMillerMatrixAndDet(r: Mat3): {
  readonly millerMatrix: Mat3;
  readonly det: 1 | -1;
} {
  const [[m00, m01, m02], [m10, m11, m12], [m20, m21, m22]] = r;

  const c00 = m11 * m22 - m12 * m21;
  const c01 = -(m10 * m22 - m12 * m20);
  const c02 = m10 * m21 - m11 * m20;

  const c10 = -(m01 * m22 - m02 * m21);
  const c11 = m00 * m22 - m02 * m20;
  const c12 = -(m00 * m21 - m01 * m20);

  const c20 = m01 * m12 - m02 * m11;
  const c21 = -(m00 * m12 - m02 * m10);
  const c22 = m00 * m11 - m01 * m10;

  const detRaw = m00 * c00 + m01 * c01 + m02 * c02;
  if (detRaw !== 1 && detRaw !== -1) {
    throw new Error(
      `Определитель кристаллографической матрицы операции должен быть ±1, получено: ${detRaw}.`,
    );
  }

  const millerMatrix: Mat3 = [
    [
      normalizeZero(c00 * detRaw),
      normalizeZero(c01 * detRaw),
      normalizeZero(c02 * detRaw),
    ],
    [
      normalizeZero(c10 * detRaw),
      normalizeZero(c11 * detRaw),
      normalizeZero(c12 * detRaw),
    ],
    [
      normalizeZero(c20 * detRaw),
      normalizeZero(c21 * detRaw),
      normalizeZero(c22 * detRaw),
    ],
  ];

  return { millerMatrix, det: detRaw };
}

/** Определяет порядок элемента симметрии `order ∈ {1, 2, 3, 4, 6}`, при котором `R^order = I`. */
function computeElementOrder(r: Mat3): 1 | 2 | 3 | 4 | 6 {
  let power: Mat3 = r;
  for (let step = 1; step <= 6; step += 1) {
    if (isMat3Equal(power, IDENTITY_MAT3)) {
      if (step === 1 || step === 2 || step === 3 || step === 4 || step === 6) {
        return step;
      }
      throw new Error(`Некристаллографический порядок операции: ${step}.`);
    }
    power = mulIntMat3(power, r);
  }
  throw new Error('Матрица симметрии не достигает единичной за 6 степеней.');
}

/** Строит полный объект операции симметрии `SymmetryOperation` по матрице прямой решётки `R`. */
function buildSymmetryOperation(directMatrix: Mat3): SymmetryOperation {
  const { millerMatrix, det } = computeMillerMatrixAndDet(directMatrix);
  const order = computeElementOrder(directMatrix);
  return {
    directMatrix,
    millerMatrix,
    det,
    order,
  };
}

/** Строит групповое замыкание набора целочисленных генераторов, сохраняя `I` первой операцией. */
function generateMatrixGroupClosure(
  generators: readonly Mat3[],
  expectedOrder: number,
): {
  readonly matrices: readonly Mat3[];
  readonly isCentrosymmetric: boolean;
} {
  const discovered: Mat3[] = [IDENTITY_MAT3];
  const seen = new Set<string>([mat3Key(IDENTITY_MAT3)]);

  for (let idx = 0; idx < discovered.length; idx += 1) {
    const current = discovered[idx];
    for (const gen of generators) {
      const nextMat = mulIntMat3(current, gen);
      const key = mat3Key(nextMat);
      if (!seen.has(key)) {
        seen.add(key);
        discovered.push(nextMat);
        if (discovered.length > MAX_POINT_GROUP_ORDER) {
          throw new Error(
            `Превышен максимальный порядок точечной группы (${MAX_POINT_GROUP_ORDER}) при групповом замыкании.`,
          );
        }
      }
    }
  }

  if (discovered.length !== expectedOrder) {
    throw new Error(
      `Несовпадение порядка точечной группы при замыкании: ожидалось ${expectedOrder}, получено ${discovered.length}.`,
    );
  }

  const tailSorted = discovered.slice(1).sort(compareMat3);
  const matrices: readonly Mat3[] = [IDENTITY_MAT3, ...tailSorted];

  return {
    matrices,
    isCentrosymmetric: seen.has(mat3Key(INVERSION_MAT3)),
  };
}

/** Возвращает метаданные точечной группы или выбрасывает понятную ошибку на неизвестном символе. */
function getPointGroupMeta(symbol: PointGroupSymbol): PointGroupMeta {
  if (!Object.prototype.hasOwnProperty.call(POINT_GROUP_SPECS, symbol)) {
    throw new Error(`Неизвестный символ точечной группы: "${String(symbol)}".`);
  }
  return POINT_GROUP_SPECS[symbol];
}

/** Проверяет корректность тройки целочисленных ненулевых индексов Миллера `(h, k, l)`. */
function validateSeedMillerIndices(
  hkl: MillerIndices,
  reduce: boolean,
): MillerIndices {
  if (reduce) {
    return reduceMillerIndices(hkl);
  }
  // Валидация целочисленности и ненулевости без сокращения общего множителя
  reduceMillerIndices(hkl);
  return [
    normalizeZero(hkl[0]),
    normalizeZero(hkl[1]),
    normalizeZero(hkl[2]),
  ];
}

/** Разрешает и валидирует установку для заданной кристаллографической сингонии. */
function resolveSystemSetting(
  system: CrystalSystem,
  setting?: SymmetrySetting,
): SymmetrySetting {
  if (!Object.prototype.hasOwnProperty.call(SYSTEM_ALLOWED_SETTINGS, system)) {
    throw new Error(`Неизвестная кристаллографическая сингония: "${String(system)}".`);
  }
  const allowed = SYSTEM_ALLOWED_SETTINGS[system];
  const resolved = setting ?? allowed[0];
  if (!allowed.includes(resolved)) {
    throw new Error(
      `Несовместимая установка "${String(resolved)}" для сингонии "${system}". Допустимые установки: ${allowed.join(', ')}.`,
    );
  }
  return resolved;
}

/**
 * Возвращает список допустимых кристаллографических установок для заданной точечной группы.
 *
 * Первым элементом массива всегда идёт установка по умолчанию (например,
 * `'3m'` → `['3m1', '31m']`, `'2/m'` → `['unique_b', 'unique_c']`, `'mm2'` → `['mm2', 'm2m', '2mm']`).
 *
 * @param symbol Канонический символ точечной группы по Герману — Могену (`PointGroupSymbol`).
 * @returns Неизменяемый массив допустимых установок `SymmetrySetting`.
 * @throws {Error} Если передан неизвестный символ точечной группы.
 */
export function getAvailableSettings(
  symbol: PointGroupSymbol,
): readonly SymmetrySetting[] {
  const cached = availableSettingsCache.get(symbol);
  if (cached !== undefined) {
    return cached;
  }
  const meta = getPointGroupMeta(symbol);
  const settings = meta.settings.map((item) => item.setting);
  availableSettingsCache.set(symbol, settings);
  return settings;
}

/**
 * Возвращает установку по умолчанию для заданной точечной группы.
 *
 * Возвращает `'unique_b'` для моноклинных групп (`'2'`, `'m'`, `'2/m'`), `'mm2'` для `'mm2'`,
 * `'-42m'` для `'-42m'`, `'321'` для `'32'`, `'3m1'` для `'3m'`, `'-3m1'` для `'-3m'`,
 * `'-6m2'` для `'-6m2'` и `'standard'` для остальных 23 групп.
 *
 * @param symbol Канонический символ точечной группы по Герману — Могену (`PointGroupSymbol`).
 * @returns Установка по умолчанию (`SymmetrySetting`).
 * @throws {Error} Если передан неизвестный символ точечной группы.
 */
export function getDefaultSetting(symbol: PointGroupSymbol): SymmetrySetting {
  return getAvailableSettings(symbol)[0];
}

/**
 * Строит (или возвращает из кэша) полное описание точечной группы `PointGroupData`
 * с целочисленными матрицами операций прямой (`R`) и обратной (`(R⁻¹)ᵀ`) решётки.
 *
 * Групповое замыкание выполняется из минимального набора генераторов, начиная с единичной
 * матрицы `I` (`operations[0]`). Для всех тригональных и гексагональных групп используется
 * стандартный гексагональный базис (`alpha = 90°`, `beta = 90°`, `gamma = 120°`).
 *
 * @param symbol Канонический символ точечной группы по Герману — Могену (`1..m-3m`).
 * @param setting Кристаллографическая установка (если не указана, берётся `getDefaultSetting(symbol)`).
 * @returns Полная структура `PointGroupData` с предвычисленными операциями симметрии.
 * @throws {Error} Если символ неизвестен или пара `(symbol, setting)` несовместима.
 */
export function getPointGroup(
  symbol: PointGroupSymbol,
  setting?: SymmetrySetting,
): PointGroupData {
  const meta = getPointGroupMeta(symbol);
  const resolvedSetting = setting ?? meta.settings[0].setting;
  const cacheKey = `${symbol}:${resolvedSetting}`;

  const cached = pointGroupCache.get(cacheKey);
  if (cached !== undefined) {
    return cached;
  }

  const settingSpec = meta.settings.find(
    (item) => item.setting === resolvedSetting,
  );
  if (settingSpec === undefined) {
    const allowed = meta.settings.map((item) => item.setting).join(', ');
    throw new Error(
      `Несовместимая установка "${String(resolvedSetting)}" для точечной группы "${symbol}". Допустимые установки: ${allowed}.`,
    );
  }

  const { matrices, isCentrosymmetric } = generateMatrixGroupClosure(
    settingSpec.generators,
    meta.expectedOrder,
  );
  const operations = matrices.map(buildSymmetryOperation);

  const result: PointGroupData = {
    symbol: meta.symbol,
    setting: resolvedSetting,
    system: meta.system,
    schoenflies: meta.schoenflies,
    laueClass: meta.laueClass,
    order: operations.length,
    isCentrosymmetric,
    isPolar: meta.isPolar,
    operations,
  };

  pointGroupCache.set(cacheKey, result);
  return result;
}

/**
 * Генерирует симметрийную орбиту индексов Миллера простой формы `{hkl}` для заданной точечной группы.
 *
 * Каждая операция действует на ковектор обратной решётки матрицей `h' = (R⁻¹)ᵀ · h`.
 * Дубликаты удаляются строго по целым тройкам `(h', k', l')`, `-0` нормализуется в `0`,
 * а итоговый массив сортируется лексикографически по возрастанию `(h, k, l)`.
 *
 * @param pointGroup Данные точечной группы `PointGroupData`.
 * @param hkl Исходные целочисленные индексы Миллера `(h, k, l) ≠ (0, 0, 0)`.
 * @param options Опции генерации (при `reduce: true` входной индекс предварительно сокращается).
 * @returns Отсортированный массив уникальных целочисленных троек `MillerIndices`.
 * @throws {Error} Если индексы `hkl` нецелые, неконечные или равны `(0, 0, 0)`.
 */
export function generateMillerOrbit(
  pointGroup: PointGroupData,
  hkl: MillerIndices,
  options?: MillerOrbitOptions,
): readonly MillerIndices[] {
  const shouldReduce = options?.reduce ?? false;
  const [h, k, l] = validateSeedMillerIndices(hkl, shouldReduce);

  const uniqueFaces = new Map<string, MillerIndices>();
  for (const op of pointGroup.operations) {
    const m = op.millerMatrix;
    const hp = normalizeZero(m[0][0] * h + m[0][1] * k + m[0][2] * l);
    const kp = normalizeZero(m[1][0] * h + m[1][1] * k + m[1][2] * l);
    const lp = normalizeZero(m[2][0] * h + m[2][1] * k + m[2][2] * l);
    const key = `${hp},${kp},${lp}`;
    if (!uniqueFaces.has(key)) {
      uniqueFaces.set(key, [hp, kp, lp]);
    }
  }

  const orbit = Array.from(uniqueFaces.values());
  orbit.sort((a, b) => {
    if (a[0] !== b[0]) {
      return a[0] - b[0];
    }
    if (a[1] !== b[1]) {
      return a[1] - b[1];
    }
    return a[2] - b[2];
  });

  return orbit;
}

/**
 * Генерирует геометрию всех кристаллографических плоскостей простой формы `{hkl}`
 * в заданной кристаллической решётке и точечной группе.
 *
 * Входной индекс приводится к примитивному виду (`{ reduce: true }`), после чего для каждой
 * грани сгенерированной орбиты вычисляются `dSpacing`, вектор обратной решётки и внешняя нормаль.
 *
 * @param lattice Предвычисленные метрические данные элементарной ячейки `LatticeData`.
 * @param pointGroup Данные точечной группы `PointGroupData`.
 * @param hkl Индексы Миллера исходной грани простой формы `(h, k, l)`.
 * @returns Массив рассчитанных характеристик плоскостей `PlaneGeometry`.
 * @throws {Error} Если индексы Миллера нецелые или равны `(0, 0, 0)`.
 */
export function generateSimpleFormPlanes(
  lattice: LatticeData,
  pointGroup: PointGroupData,
  hkl: MillerIndices,
): readonly PlaneGeometry[] {
  const orbit = generateMillerOrbit(pointGroup, hkl, { reduce: true });
  return orbit.map((faceHkl) => computePlane(lattice, faceHkl));
}

/**
 * Возвращает симметрийные ограничения на длины рёбер (`a, b, c` в Å) и углы
 * (`alpha, beta, gamma` в градусах) элементарной ячейки для заданной сингонии и установки.
 *
 * Для тригональной и гексагональной сингоний используется гексагональная установка
 * (`a = b`, `alpha = 90°`, `beta = 90°`, `gamma = 120°`).
 *
 * @param system Кристаллографическая сингония (`CrystalSystem`).
 * @param setting Кристаллографическая установка (опционально; для моноклинной по умолчанию `'unique_b'`).
 * @returns Структура ограничений элементарной ячейки `CellConstraints`.
 * @throws {Error} Если сингония неизвестна или установка несовместима с данной сингонией.
 */
export function getCellConstraints(
  system: CrystalSystem,
  setting?: SymmetrySetting,
): CellConstraints {
  const resolvedSetting = resolveSystemSetting(system, setting);

  switch (system) {
    case 'triclinic':
      return {
        system,
        setting: resolvedSetting,
        equalLengths: [],
        fixedAngles: {},
      };

    case 'monoclinic':
      return {
        system,
        setting: resolvedSetting,
        equalLengths: [],
        fixedAngles:
          resolvedSetting === 'unique_c'
            ? { alpha: 90, beta: 90 }
            : { alpha: 90, gamma: 90 },
      };

    case 'orthorhombic':
      return {
        system,
        setting: resolvedSetting,
        equalLengths: [],
        fixedAngles: { alpha: 90, beta: 90, gamma: 90 },
      };

    case 'tetragonal':
      return {
        system,
        setting: resolvedSetting,
        equalLengths: [['a', 'b']],
        fixedAngles: { alpha: 90, beta: 90, gamma: 90 },
      };

    case 'trigonal':
    case 'hexagonal':
      return {
        system,
        setting: resolvedSetting,
        equalLengths: [['a', 'b']],
        fixedAngles: { alpha: 90, beta: 90, gamma: 120 },
      };

    case 'cubic':
      return {
        system,
        setting: resolvedSetting,
        equalLengths: [['a', 'b', 'c']],
        fixedAngles: { alpha: 90, beta: 90, gamma: 90 },
      };
  }
}

/**
 * Проверяет физическую корректность параметров ячейки (`validateUnitCell`) и их соответствие
 * симметрийным ограничениям сингонии и установки (`getCellConstraints`).
 *
 * @param cell Параметры элементарной ячейки (длины в Å, углы в градусах).
 * @param system Кристаллографическая сингония (`CrystalSystem`).
 * @param setting Кристаллографическая установка (опционально).
 * @param tol Допустимое численное отклонение для рёбер (Å) и углов (°), по умолчанию `1e-3`.
 * @returns Массив предупреждений на русском языке (пустой массив означает полную совместимость).
 * @throws {Error} Если сингония или установка невалидна, либо допуск `tol` отрицателен / неконечен.
 */
export function checkCellCompatibility(
  cell: UnitCellParams,
  system: CrystalSystem,
  setting?: SymmetrySetting,
  tol: number = DEFAULT_CELL_COMPATIBILITY_TOL,
): readonly string[] {
  if (!Number.isFinite(tol) || tol < 0) {
    throw new Error(
      `Допуск сравнения параметров ячейки должен быть неотрицательным конечным числом, получено: ${String(tol)}.`,
    );
  }

  const constraints = getCellConstraints(system, setting);

  try {
    validateUnitCell(cell);
  } catch (err: unknown) {
    const message =
      err instanceof Error
        ? err.message
        : 'Некорректные параметры элементарной ячейки.';
    return [message];
  }

  const warnings: string[] = [];

  for (const group of constraints.equalLengths) {
    if (group.length >= 2) {
      const values = group.map((axis) => cell[axis]);
      const minVal = Math.min(...values);
      const maxVal = Math.max(...values);
      if (maxVal - minVal > tol) {
        const expectedExpr = group.join(' = ');
        const actualExpr = group
          .map((axis) => `${axis} = ${cell[axis]}`)
          .join(', ');
        warnings.push(
          `Для сингонии "${system}" требуется равенство рёбер ${expectedExpr} (получено: ${actualExpr}).`,
        );
      }
    }
  }

  const angleAxes: readonly ('alpha' | 'beta' | 'gamma')[] = [
    'alpha',
    'beta',
    'gamma',
  ];
  for (const axis of angleAxes) {
    const expectedAngle = constraints.fixedAngles[axis];
    if (
      expectedAngle !== undefined &&
      Math.abs(cell[axis] - expectedAngle) > tol
    ) {
      warnings.push(
        `Для сингонии "${system}" (установка "${constraints.setting}") угол ${axis} должен быть равен ${expectedAngle}° (получено: ${cell[axis]}°).`,
      );
    }
  }

  return warnings;
}

export {
  SPACE_GROUP_LIST,
  getSpaceGroupByNumber,
  getSpaceGroupBySymbol,
  resolveSymmetry,
} from './spaceGroups';