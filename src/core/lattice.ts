import type {
  BravaisMillerIndices,
  LatticeData,
  Mat3,
  MillerIndices,
  PlaneGeometry,
  UnitCellParams,
  Vec3,
} from './types';

/** Коэффициент перевода градусов в радианы (`π / 180`). */
const DEG_TO_RAD = Math.PI / 180;

/** Коэффициент перевода радиан в градусы (`180 / π`). */
const RAD_TO_DEG = 180 / Math.PI;

/** Порог положительности углового инварианта `S` для невырожденной ячейки. */
const NON_DEGENERACY_EPS = 1e-12;

/** Нормализует `-0` в `+0` для детерминированной сериализации и сравнений. */
function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

/** Вычисляет косинус угла в градусах с точным нулём на `90°`. */
function cosDeg(angleDeg: number): number {
  if (angleDeg === 90) {
    return 0;
  }
  return normalizeZero(Math.cos(angleDeg * DEG_TO_RAD));
}

/** Вычисляет синус угла в градусах с точной единицей на `90°`. */
function sinDeg(angleDeg: number): number {
  if (angleDeg === 90) {
    return 1;
  }
  return normalizeZero(Math.sin(angleDeg * DEG_TO_RAD));
}

/** Вычисляет угловой детерминантный фактор `S` элементарной ячейки. */
function computeAngularFactor(
  cosAlpha: number,
  cosBeta: number,
  cosGamma: number,
): number {
  return (
    1 -
    cosAlpha * cosAlpha -
    cosBeta * cosBeta -
    cosGamma * cosGamma +
    2 * cosAlpha * cosBeta * cosGamma
  );
}

/** Находит наибольший общий делитель двух неотрицательных целых чисел. */
function gcd2(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const remainder = x % y;
    x = y;
    y = remainder;
  }
  return x;
}

/** Проверяет корректность тройки индексов Миллера `(h, k, l)`. */
function assertValidMillerIndices(hkl: MillerIndices): void {
  const [h, k, l] = hkl;
  if (!Number.isInteger(h) || !Number.isInteger(k) || !Number.isInteger(l)) {
    throw new Error(
      `Индексы Миллера должны быть целыми числами, получено: (${String(h)}, ${String(k)}, ${String(l)}).`,
    );
  }
  if (h === 0 && k === 0 && l === 0) {
    throw new Error('Нулевые индексы Миллера (0, 0, 0) не задают плоскость.');
  }
}

/** Транспонирует матрицу размера 3×3. */
function transposeMat3(m: Mat3): Mat3 {
  return [
    [m[0][0], m[1][0], m[2][0]],
    [m[0][1], m[1][1], m[2][1]],
    [m[0][2], m[1][2], m[2][2]],
  ];
}

/** Обращает невырожденную матрицу размера 3×3 методом алгебраических дополнений. */
function invertMat3(m: Mat3): Mat3 {
  const [[m00, m01, m02], [m10, m11, m12], [m20, m21, m22]] = m;

  const c00 = m11 * m22 - m12 * m21;
  const c01 = -(m10 * m22 - m12 * m20);
  const c02 = m10 * m21 - m11 * m20;

  const c10 = -(m01 * m22 - m02 * m21);
  const c11 = m00 * m22 - m02 * m20;
  const c12 = -(m00 * m21 - m01 * m20);

  const c20 = m01 * m12 - m02 * m11;
  const c21 = -(m00 * m12 - m02 * m10);
  const c22 = m00 * m11 - m01 * m10;

  const det = m00 * c00 + m01 * c01 + m02 * c02;
  if (!Number.isFinite(det) || Math.abs(det) <= 1e-30) {
    throw new Error('Вырожденная матрица 3×3 не подлежит обращению.');
  }

  return [
    [
      normalizeZero(c00 / det),
      normalizeZero(c10 / det),
      normalizeZero(c20 / det),
    ],
    [
      normalizeZero(c01 / det),
      normalizeZero(c11 / det),
      normalizeZero(c21 / det),
    ],
    [
      normalizeZero(c02 / det),
      normalizeZero(c12 / det),
      normalizeZero(c22 / det),
    ],
  ];
}

/** Умножает матрицу 3×3 на трёхмерный вектор-столбец (`M · v`). */
function mat3MulVec3(m: Mat3, v: Vec3): Vec3 {
  const [vx, vy, vz] = v;
  return [
    normalizeZero(m[0][0] * vx + m[0][1] * vy + m[0][2] * vz),
    normalizeZero(m[1][0] * vx + m[1][1] * vy + m[1][2] * vz),
    normalizeZero(m[2][0] * vx + m[2][1] * vy + m[2][2] * vz),
  ];
}

/**
 * Проверяет физическую реализуемость и корректность параметров элементарной ячейки.
 *
 * Проверяются конечность всех параметров, положительность длин `a, b, c > 0`,
 * допустимый интервал углов `0 < alpha, beta, gamma < 180` (в градусах)
 * и условие невырожденности трёхгранного угла `S > 1e-12`.
 *
 * @param params Параметры элементарной ячейки (длины в Å, углы в градусах).
 * @throws {Error} Если хотя бы один параметр некорректен или ячейка вырождена.
 */
export function validateUnitCell(params: UnitCellParams): void {
  const { a, b, c, alpha, beta, gamma } = params;

  const entries: readonly (readonly [string, number])[] = [
    ['a', a],
    ['b', b],
    ['c', c],
    ['alpha', alpha],
    ['beta', beta],
    ['gamma', gamma],
  ];

  for (const [name, val] of entries) {
    if (!Number.isFinite(val)) {
      throw new Error(
        `Параметр ячейки "${name}" должен быть конечным числом, получено: ${String(val)}.`,
      );
    }
  }

  if (a <= 0 || b <= 0 || c <= 0) {
    throw new Error(
      `Линейные параметры ячейки должны быть строго положительными (a=${a}, b=${b}, c=${c}).`,
    );
  }

  if (
    alpha <= 0 ||
    alpha >= 180 ||
    beta <= 0 ||
    beta >= 180 ||
    gamma <= 0 ||
    gamma >= 180
  ) {
    throw new Error(
      `Углы ячейки должны лежать строго в интервале (0°, 180°): alpha=${alpha}, beta=${beta}, gamma=${gamma}.`,
    );
  }

  const cosAlpha = cosDeg(alpha);
  const cosBeta = cosDeg(beta);
  const cosGamma = cosDeg(gamma);
  const sFactor = computeAngularFactor(cosAlpha, cosBeta, cosGamma);

  if (sFactor <= NON_DEGENERACY_EPS) {
    throw new Error(
      `Невозможная комбинация углов ячейки (alpha=${alpha}, beta=${beta}, gamma=${gamma}): инвариант невырожденности S=${sFactor} <= ${NON_DEGENERACY_EPS}.`,
    );
  }
}

/**
 * Строит полную кристаллографическую метрику и матрицы ортогонализации ячейки.
 *
 * Используется стандартная правая кристаллографическая установка (`c` вдоль `+Z`,
 * вектор `a` в полуплоскости `X > 0, Y = 0`), согласованная с `pymatgen` (`vesta=False`).
 * Базисные векторы прямой (`M`) и обратной (`M*`, без `2π`) решёток хранятся в столбцах.
 *
 * @param params Параметры элементарной ячейки (длины в Å, углы в градусах).
 * @returns Предвычисленные данные решётки `LatticeData`.
 * @throws {Error} Если параметры ячейки не проходят валидацию `validateUnitCell`.
 */
export function buildLattice(params: UnitCellParams): LatticeData {
  validateUnitCell(params);

  const { a, b, c, alpha, beta, gamma } = params;
  const cosAlpha = cosDeg(alpha);
  const cosBeta = cosDeg(beta);
  const cosGamma = cosDeg(gamma);
  const sinBeta = sinDeg(beta);

  const sFactor = computeAngularFactor(cosAlpha, cosBeta, cosGamma);
  const volume = a * b * c * Math.sqrt(sFactor);

  const g00 = a * a;
  const g11 = b * b;
  const g22 = c * c;
  const g01 = normalizeZero(a * b * cosGamma);
  const g02 = normalizeZero(a * c * cosBeta);
  const g12 = normalizeZero(b * c * cosAlpha);

  const metricTensor: Mat3 = [
    [g00, g01, g02],
    [g01, g11, g12],
    [g02, g12, g22],
  ];

  const reciprocalMetricTensor = invertMat3(metricTensor);

  const ax = normalizeZero(a * sinBeta);
  const az = normalizeZero(a * cosBeta);

  const bx = normalizeZero((b * (cosGamma - cosAlpha * cosBeta)) / sinBeta);
  const by = normalizeZero(volume / (a * c * sinBeta));
  const bz = normalizeZero(b * cosAlpha);

  const directMatrix: Mat3 = [
    [ax, bx, 0],
    [0, by, 0],
    [az, bz, c],
  ];

  const reciprocalMatrix = transposeMat3(invertMat3(directMatrix));

  return {
    params: { a, b, c, alpha, beta, gamma },
    volume,
    metricTensor,
    reciprocalMetricTensor,
    directMatrix,
    reciprocalMatrix,
  };
}

/**
 * Приводит целочисленные индексы Миллера `(h, k, l)` к взаимно простой тройке
 * с сохранением исходного знака (ориентации внешней нормали).
 *
 * @param hkl Тройка целых индексов Миллера `(h, k, l)`.
 * @returns Сокращённая тройка `(h / g, k / g, l / g)`, где `g = gcd(|h|, |k|, |l|)`.
 * @throws {Error} Если индексы не являются целыми числами или равны `(0, 0, 0)`.
 */
export function reduceMillerIndices(hkl: MillerIndices): MillerIndices {
  assertValidMillerIndices(hkl);
  const [h, k, l] = hkl;
  const divisor = gcd2(gcd2(h, k), l);
  return [
    normalizeZero(h / divisor),
    normalizeZero(k / divisor),
    normalizeZero(l / divisor),
  ];
}

/**
 * Преобразует трёхиндексный символ Миллера `(h, k, l)` в четырёхиндексный
 * символ Бравэ — Миллера `(h, k, i, l)` для тригональной и гексагональной сингоний.
 *
 * Третий индекс вычисляется по тождеству `i = -(h + k)`.
 *
 * @param hkl Тройка целых индексов Миллера `(h, k, l)`.
 * @returns Четвёрка индексов Бравэ — Миллера `[h, k, -(h + k), l]`.
 * @throws {Error} Если индексы не являются целыми числами или равны `(0, 0, 0)`.
 */
export function toBravaisMiller(hkl: MillerIndices): BravaisMillerIndices {
  assertValidMillerIndices(hkl);
  const [h, k, l] = hkl;
  return [
    normalizeZero(h),
    normalizeZero(k),
    normalizeZero(-(h + k)),
    normalizeZero(l),
  ];
}

/**
 * Вычисляет геометрические характеристики кристаллографической плоскости `(hkl)`:
 * вектор обратной решётки `g_hkl`, межплоскостное расстояние `d_hkl` для исходного
 * порядка отражения, единичную внешнюю нормаль `n_hkl` и примитивный индекс `primitiveHkl`.
 *
 * @param lattice Предвычисленные данные кристаллической решётки.
 * @param hkl Целочисленные индексы Миллера `(h, k, l)`.
 * @returns Структура `PlaneGeometry` с рассчитанными характеристиками плоскости.
 * @throws {Error} Если индексы Миллера некорректны или равны `(0, 0, 0)`.
 */
export function computePlane(
  lattice: LatticeData,
  hkl: MillerIndices,
): PlaneGeometry {
  const primitiveHkl = reduceMillerIndices(hkl);
  const cleanHkl: MillerIndices = [
    normalizeZero(hkl[0]),
    normalizeZero(hkl[1]),
    normalizeZero(hkl[2]),
  ];

  const reciprocalVector = mat3MulVec3(lattice.reciprocalMatrix, cleanHkl);
  const [gx, gy, gz] = reciprocalVector;
  const normG = Math.hypot(gx, gy, gz);

  if (!Number.isFinite(normG) || normG <= 0) {
    throw new Error(
      `Невозможно вычислить нормаль плоскости (${cleanHkl.join(', ')}): нулевая длина вектора обратной решётки.`,
    );
  }

  const dSpacing = 1 / normG;
  const normal: Vec3 = [
    normalizeZero(gx / normG),
    normalizeZero(gy / normG),
    normalizeZero(gz / normG),
  ];

  return {
    hkl: cleanHkl,
    primitiveHkl,
    reciprocalVector,
    dSpacing,
    normal,
  };
}

/**
 * Вычисляет угол между внешними нормалями двух кристаллографических плоскостей
 * `(h1, k1, l1)` и `(h2, k2, l2)` в градусах на отрезке `[0, 180]`.
 *
 * Для коллинеарных плоскостей результат определяется точно по приведённым
 * индексам `primitiveHkl` (`0°` или `180°`). Для остальных пар используется
 * численно устойчивая формула `atan2(||n1 × n2||, clamp(n1 · n2, -1, 1))`,
 * исключающая `NaN` и потерю точности `arccos` вблизи `0°` и `180°`.
 *
 * @param lattice Предвычисленные данные кристаллической решётки.
 * @param hkl1 Индексы Миллера первой плоскости.
 * @param hkl2 Индексы Миллера второй плоскости.
 * @returns Угол между нормалями граней в градусах (`[0, 180]`).
 * @throws {Error} Если любой из наборов индексов Миллера некорректен.
 */
export function interplanarAngle(
  lattice: LatticeData,
  hkl1: MillerIndices,
  hkl2: MillerIndices,
): number {
  const plane1 = computePlane(lattice, hkl1);
  const plane2 = computePlane(lattice, hkl2);

  const [h1, k1, l1] = plane1.primitiveHkl;
  const [h2, k2, l2] = plane2.primitiveHkl;
  if (h1 === h2 && k1 === k2 && l1 === l2) {
    return 0;
  }
  if (h1 === -h2 && k1 === -k2 && l1 === -l2) {
    return 180;
  }

  const n1 = plane1.normal;
  const n2 = plane2.normal;

  const dot = n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2];
  const clampedDot = Math.max(-1, Math.min(1, dot));

  const cx = n1[1] * n2[2] - n1[2] * n2[1];
  const cy = n1[2] * n2[0] - n1[0] * n2[2];
  const cz = n1[0] * n2[1] - n1[1] * n2[0];
  const crossNorm = Math.hypot(cx, cy, cz);

  return normalizeZero(Math.atan2(crossNorm, clampedDot) * RAD_TO_DEG);
}

/**
 * Переводит дробные кристаллографические координаты точки или направления `[u, v, w]`
 * в декартовы координаты (в ангстремах) по формуле `r_cart = M · r_frac`.
 *
 * @param lattice Предвычисленные данные кристаллической решётки.
 * @param frac Тройка дробных координат в базисе прямой решётки.
 * @returns Декартов вектор в ангстремах (Å).
 * @throws {Error} Если любая координата вектора `frac` не является конечным числом.
 */
export function directToCartesian(lattice: LatticeData, frac: Vec3): Vec3 {
  if (
    !Number.isFinite(frac[0]) ||
    !Number.isFinite(frac[1]) ||
    !Number.isFinite(frac[2])
  ) {
    throw new Error(
      `Дробные координаты должны быть конечными числами, получено: (${String(frac[0])}, ${String(frac[1])}, ${String(frac[2])}).`,
    );
  }
  return mat3MulVec3(lattice.directMatrix, frac);
}