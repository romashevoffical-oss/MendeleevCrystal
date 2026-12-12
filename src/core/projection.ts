import { directToCartesian, reduceMillerIndices } from './lattice';
import type {
  CrystalFace,
  CrystalMesh,
  GreatCircleTrace,
  HalfSpacePlane,
  LatticeData,
  Mat3,
  MillerIndices,
  MirrorPlaneProjection,
  PointGroupData,
  ProjectedPoint,
  StereoDisplaySymbol,
  StereoHemisphere,
  StereoPole,
  StereoProjectionData,
  SymmetryAxisProjection,
  Vec3,
} from './types';

/** Коэффициент перевода радиан в градусы (`180 / π`). */
const RAD_TO_DEG = 180 / Math.PI;

/** Минимально допустимая евклидова норма входного вектора нормали или направления. */
const MIN_VECTOR_LENGTH = 1e-9;

/** Порог по `|n_z|` для разделения верхней/нижней полусфер и экватора проекции. */
const HEMISPHERE_EPS = 1e-6;

/** Порог классификации горизонтальных, вертикальных и наклонных больших кругов. */
const TRACE_EPS = 1e-6;

/** Допуск коллинеарности единичных векторов при дедупликации элементов симметрии. */
const SYM_DEDUP_EPS = 1e-6;

/** Максимальное 2D-расстояние на единичном круге для спаривания верхнего и нижнего полюсов в `⊙`. */
const POLE_PAIR_EPS = 1e-5;

/** Квадрат порога близости к полюсу `±Z`, внутри которого азимут `phi` полагается равным `0`. */
const PHI_POLE_SQ_EPS = 1e-12;

/** Допуск округления азимута `360° -> 0°` для устранения машинного шума около `+Y`. */
const PHI_WRAP_EPS = 1e-12;

/** Допуск сравнения 2D-координат при детерминированной сортировке выходов осей симметрии. */
const COORD_SORT_EPS = 1e-9;

/** Нормализует знаковый нуль `-0` в `+0` для детерминированной сериализации. */
function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

/** Очищает компоненты трёхмерного вектора от знакового нуля `-0`. */
function cleanVec3(v: Vec3): Vec3 {
  return [normalizeZero(v[0]), normalizeZero(v[1]), normalizeZero(v[2])];
}

/** Вычисляет скалярное произведение двух 3D-векторов (`a · b`). */
function dotVec3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** Вычисляет векторное произведение двух 3D-векторов (`a × b`). */
function crossVec3(a: Vec3, b: Vec3): Vec3 {
  return [
    normalizeZero(a[1] * b[2] - a[2] * b[1]),
    normalizeZero(a[2] * b[0] - a[0] * b[2]),
    normalizeZero(a[0] * b[1] - a[1] * b[0]),
  ];
}

/** Умножает матрицу 3×3 на трёхмерный вектор-столбец (`M · v`). */
function mat3MulVec3(m: Mat3, v: Vec3): Vec3 {
  return [
    normalizeZero(m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2]),
    normalizeZero(m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2]),
    normalizeZero(m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2]),
  ];
}

/** Вычисляет след матрицы 3×3 (`m[0][0] + m[1][1] + m[2][2]`). */
function traceMat3(m: Mat3): number {
  return m[0][0] + m[1][1] + m[2][2];
}

/** Возвращает матрицу `M + I` для целочисленной матрицы операции симметрии. */
function addIdentityMat3(m: Mat3): Mat3 {
  return [
    [m[0][0] + 1, m[0][1], m[0][2]],
    [m[1][0], m[1][1] + 1, m[1][2]],
    [m[2][0], m[2][1], m[2][2] + 1],
  ];
}

/** Возвращает матрицу `M - I` для целочисленной матрицы операции симметрии. */
function subIdentityMat3(m: Mat3): Mat3 {
  return [
    [m[0][0] - 1, m[0][1], m[0][2]],
    [m[1][0], m[1][1] - 1, m[1][2]],
    [m[2][0], m[2][1], m[2][2] - 1],
  ];
}

/** Находит наибольший общий делитель двух неотрицательных целых чисел. */
function gcd2(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const rem = x % y;
    x = y;
    y = rem;
  }
  return x;
}

/**
 * Точно находит ненулевой целочисленный вектор из 1D-ядра матрицы `A` ранга 2 (`A · v = 0`)
 * как наибольшее по евклидовой норме векторное произведение пар её строк.
 */
function findRank2IntegerKernel(mat: Mat3): Vec3 {
  const [r0, r1, r2] = mat;
  const candidates: readonly Vec3[] = [
    crossVec3(r0, r1),
    crossVec3(r0, r2),
    crossVec3(r1, r2),
  ];

  let best: Vec3 = [0, 0, 0];
  let bestNormSq = 0;

  for (const cand of candidates) {
    const normSq = cand[0] * cand[0] + cand[1] * cand[1] + cand[2] * cand[2];
    if (normSq > bestNormSq) {
      bestNormSq = normSq;
      best = cand;
    }
  }

  if (bestNormSq === 0) {
    throw new Error(
      'Невозможно извлечь 1D-ядро операции симметрии: ранг матрицы меньше 2.',
    );
  }

  const check = mat3MulVec3(mat, best);
  if (check[0] !== 0 || check[1] !== 0 || check[2] !== 0) {
    throw new Error(
      'Невозможно извлечь 1D-ядро операции симметрии: ранг матрицы равен 3.',
    );
  }

  const divisor = gcd2(gcd2(best[0], best[1]), best[2]);
  return [
    normalizeZero(best[0] / divisor),
    normalizeZero(best[1] / divisor),
    normalizeZero(best[2] / divisor),
  ];
}

/** Валидирует конечность и ненулевую длину 3D-вектора и нормирует его к единичной длине. */
function validateAndNormalizeVector(vec: Vec3, contextLabel: string): Vec3 {
  if (
    !Array.isArray(vec) ||
    vec.length !== 3 ||
    !Number.isFinite(vec[0]) ||
    !Number.isFinite(vec[1]) ||
    !Number.isFinite(vec[2])
  ) {
    throw new Error(
      `Вектор ${contextLabel} должен состоять из трёх конечных чисел.`,
    );
  }

  const len = Math.hypot(vec[0], vec[1], vec[2]);
  if (!Number.isFinite(len) || len <= MIN_VECTOR_LENGTH) {
    throw new Error(
      `Вектор ${contextLabel} вырожден: ||v|| = ${String(len)} <= ${MIN_VECTOR_LENGTH}.`,
    );
  }

  return [
    normalizeZero(vec[0] / len),
    normalizeZero(vec[1] / len),
    normalizeZero(vec[2] / len),
  ];
}

/**
 * Приводит единичную нормаль плоскости симметрии `n` к каноническому знаку:
 * `n_z > 1e-6`, либо `|n_z| <= 1e-6` и `n_y > 1e-6`, либо `n_x > 0`.
 */
function canonicalizeMirrorNormal(n: Vec3): Vec3 {
  if (n[2] > HEMISPHERE_EPS) {
    return cleanVec3(n);
  }
  if (n[2] < -HEMISPHERE_EPS) {
    return cleanVec3([-n[0], -n[1], -n[2]]);
  }
  if (n[1] > HEMISPHERE_EPS) {
    return cleanVec3(n);
  }
  if (n[1] < -HEMISPHERE_EPS) {
    return cleanVec3([-n[0], -n[1], -n[2]]);
  }
  if (n[0] < 0) {
    return cleanVec3([-n[0], -n[1], -n[2]]);
  }
  return cleanVec3(n);
}

/**
 * Возвращает числовой приоритет оси симметрии вдоль одной прямой по кристаллографической иерархии:
 * `6 (7) > -6 (6) > 4 (5) > -4 (4) > -3 (3) > 3 (2) > 2 (1)`.
 */
function getAxisPriority(order: 2 | 3 | 4 | 6, isRotoinversion: boolean): number {
  switch (order) {
    case 6:
      return isRotoinversion ? 6 : 7;
    case 4:
      return isRotoinversion ? 4 : 5;
    case 3:
      return isRotoinversion ? 3 : 2;
    case 2:
      return 1;
  }
}

/** Формирует строковый ключ сопоставления грани меша и полупространства `${formId}:${h},${k},${l}`. */
function makeFaceLookupKey(formId: string, hkl: MillerIndices): string {
  return `${formId}:${normalizeZero(hkl[0])},${normalizeZero(hkl[1])},${normalizeZero(hkl[2])}`;
}

/**
 * Проецирует трёхмерную внешнюю нормаль грани на единичный круг гномостереографической проекции
 * в стандартной кристаллографической установке (`+Z` в центре, `+X` вниз, `+Y` вправо).
 *
 * Полюсы верхней (`n_z > 1e-6`) и нижней (`n_z < -1e-6`) полусфер проецируются внутрь единичного круга
 * по формуле `x = n_y / (1 + |n_z|)`, `y = n_x / (1 + |n_z|)`, так что радиус-вектор равен
 * `r = tan(rho / 2)` для верхней полусферы и `r = tan((180° - rho) / 2)` для нижней.
 *
 * @param normal Трёхмерный ненулевой вектор внешней нормали грани в декартовых координатах.
 * @returns Сферические (`rho`, `phi` в градусах) и плоские (`x`, `y`) координаты полюса `ProjectedPoint`.
 * @throws {Error} Если вектор содержит неконечные компоненты или его длина не превышает `1e-9`.
 */
export function projectNormalToStereo(normal: Vec3): ProjectedPoint {
  const [nx, ny, nz] = validateAndNormalizeVector(normal, 'нормали полюса');

  const horizLen = Math.hypot(nx, ny);
  const rho = normalizeZero(Math.atan2(horizLen, nz) * RAD_TO_DEG);

  let phi = 0;
  if (nx * nx + ny * ny >= PHI_POLE_SQ_EPS) {
    const rawPhi = ((Math.atan2(nx, ny) * RAD_TO_DEG) % 360 + 360) % 360;
    phi =
      rawPhi >= 360 - PHI_WRAP_EPS || rawPhi <= PHI_WRAP_EPS
        ? 0
        : normalizeZero(rawPhi);
  }

  const denom = 1 + Math.abs(nz);
  const x = normalizeZero(ny / denom);
  const y = normalizeZero(nx / denom);

  let hemisphere: StereoHemisphere = 'equator';
  if (nz > HEMISPHERE_EPS) {
    hemisphere = 'upper';
  } else if (nz < -HEMISPHERE_EPS) {
    hemisphere = 'lower';
  }

  return {
    x,
    y,
    rho,
    phi,
    hemisphere,
  };
}

/**
 * Вычисляет геометрический след большого круга `m · v = 0` на верхней полусфере
 * единичного круга гномостереографической проекции для прямой отрисовки в SVG.
 *
 * В зависимости от наклона нормали `m` возвращает:
 * - `kind: 'circle'` — полную окружность проекций радиуса `1` для горизонтальной плоскости (`m ∥ Z`);
 * - `kind: 'diameter'` — диаметр единичного круга для вертикальной плоскости (`m ⊥ Z`);
 * - `kind: 'arc'` — круговую дугу большого круга на верхней полусфере с параметрами SVG `A`.
 *
 * @param normal Трёхмерный ненулевой вектор нормали плоскости большого круга в декартовых координатах.
 * @returns Дискриминированное описание следа большого круга `GreatCircleTrace`.
 * @throws {Error} Если вектор нормали неконечен или его длина не превышает `1e-9`.
 */
export function computeGreatCircleTrace(normal: Vec3): GreatCircleTrace {
  const unit = validateAndNormalizeVector(normal, 'нормали большого круга');
  const mx = unit[2] < 0 ? normalizeZero(-unit[0]) : unit[0];
  const my = unit[2] < 0 ? normalizeZero(-unit[1]) : unit[1];
  const mz = unit[2] < 0 ? normalizeZero(-unit[2]) : unit[2];

  const h = Math.hypot(mx, my);

  if (1 - mz <= TRACE_EPS || h <= TRACE_EPS) {
    return {
      kind: 'circle',
      cx: 0,
      cy: 0,
      radius: 1,
    };
  }

  if (mz <= TRACE_EPS) {
    let dx = normalizeZero(-mx / h);
    let dy = normalizeZero(my / h);
    const isCanonical =
      dx > TRACE_EPS || (Math.abs(dx) <= TRACE_EPS && dy > 0);
    if (!isCanonical) {
      dx = normalizeZero(-dx);
      dy = normalizeZero(-dy);
    }

    return {
      kind: 'diameter',
      start: [dx, dy],
      end: [normalizeZero(-dx), normalizeZero(-dy)],
    };
  }

  const cx = normalizeZero(my / mz);
  const cy = normalizeZero(mx / mz);
  const radius = normalizeZero(1 / mz);

  const start: readonly [number, number] = [
    normalizeZero(-mx / h),
    normalizeZero(my / h),
  ];
  const end: readonly [number, number] = [
    normalizeZero(mx / h),
    normalizeZero(-my / h),
  ];

  const midDenom = h * (1 + h);
  const midpoint: readonly [number, number] = [
    normalizeZero((-my * mz) / midDenom),
    normalizeZero((-mx * mz) / midDenom),
  ];

  const cross =
    (start[0] - cx) * (end[1] - cy) - (start[1] - cy) * (end[0] - cx);
  const sweepFlag: 0 | 1 = cross >= 0 ? 1 : 0;

  return {
    kind: 'arc',
    cx,
    cy,
    radius,
    start,
    end,
    midpoint,
    largeArcFlag: 0,
    sweepFlag,
  };
}

/**
 * Вычисляет след большого круга кристаллографического пояса `[uvw]` на стереограмме.
 *
 * Все грани `(hkl)`, принадлежащие поясу `[uvw]` (`h·u + k·v + l·w = 0`), имеют нормали,
 * ортогональные декартову вектору оси пояса `t = M · [u, v, w]`, поэтому их полюсы лежат на
 * большом круге с нормалью `t`.
 *
 * @param lattice Предвычисленные метрические данные элементарной ячейки `LatticeData`.
 * @param uvw Целочисленные ненулевые индексы оси кристаллографического пояса `[u, v, w]`.
 * @returns След большого круга пояса `GreatCircleTrace`.
 * @throws {Error} Если индексы `[u, v, w]` не являются целыми числами или равны `[0, 0, 0]`.
 */
export function computeZoneCircle(
  lattice: LatticeData,
  uvw: MillerIndices,
): GreatCircleTrace {
  if (!Array.isArray(uvw) || uvw.length !== 3) {
    throw new Error(
      'Индексы оси пояса [u, v, w] должны быть кортежем из трёх целых чисел.',
    );
  }
  const reducedUvw = reduceMillerIndices(uvw);
  const zoneAxisCartesian = directToCartesian(lattice, reducedUvw);
  return computeGreatCircleTrace(zoneAxisCartesian);
}

/**
 * Точно извлекает все плоскости зеркальной симметрии `m` и собственные / инверсионные оси
 * вращения из целочисленных матриц точечной группы без численного дрейфа.
 *
 * Направления осей и нормали плоскостей находятся аналитически из 1D-ядра целочисленных матриц
 * `R - I`, `R + I` и `(R⁻¹)ᵀ + I` ранга 2. Среди несобственных операций 6-го порядка строго
 * различаются инверсионные оси `-3` (`tr(R) = 0`) и `-6` (`tr(R) = -2`), а вдоль одной прямой
 * выбирается старший элемент по иерархии `6 > -6 > 4 > -4 > -3 > 3 > 2`.
 *
 * @param lattice Предвычисленные метрические данные элементарной ячейки `LatticeData`.
 * @param pointGroup Данные точечной группы симметрии `PointGroupData`.
 * @returns Массивы проекций плоскостей симметрии `mirrorPlanes` и осей вращения `rotationAxes`.
 */
export function extractSymmetryElements(
  lattice: LatticeData,
  pointGroup: PointGroupData,
): {
  readonly mirrorPlanes: readonly MirrorPlaneProjection[];
  readonly rotationAxes: readonly SymmetryAxisProjection[];
} {
  const mirrorPlanes: MirrorPlaneProjection[] = [];
  const rotationAxes: SymmetryAxisProjection[] = [];

  const registerAxisCandidate = (
    rawCartesianDir: Vec3,
    order: 2 | 3 | 4 | 6,
    isRotoinversion: boolean,
  ): void => {
    let dir = validateAndNormalizeVector(
      rawCartesianDir,
      'направления оси симметрии',
    );

    if (dir[2] < -HEMISPHERE_EPS) {
      dir = cleanVec3([-dir[0], -dir[1], -dir[2]]);
    } else if (Math.abs(dir[2]) <= HEMISPHERE_EPS) {
      const probe = projectNormalToStereo(dir);
      const isCanonicalEquator =
        probe.x > HEMISPHERE_EPS ||
        (Math.abs(probe.x) <= HEMISPHERE_EPS && probe.y > 0);
      if (!isCanonicalEquator) {
        dir = cleanVec3([-dir[0], -dir[1], -dir[2]]);
      }
    }

    const proj = projectNormalToStereo(dir);
    const candidate: SymmetryAxisProjection = {
      order,
      isRotoinversion,
      direction: dir,
      x: proj.x,
      y: proj.y,
      isEquatorial: proj.hemisphere === 'equator',
    };

    const candidatePriority = getAxisPriority(order, isRotoinversion);

    let existingIdx = -1;
    for (let i = 0; i < rotationAxes.length; i += 1) {
      if (
        Math.abs(dotVec3(rotationAxes[i].direction, dir)) >
        1 - SYM_DEDUP_EPS
      ) {
        existingIdx = i;
        break;
      }
    }

    if (existingIdx === -1) {
      rotationAxes.push(candidate);
    } else {
      const existing = rotationAxes[existingIdx];
      const existingPriority = getAxisPriority(
        existing.order,
        existing.isRotoinversion,
      );
      if (candidatePriority > existingPriority) {
        rotationAxes[existingIdx] = candidate;
      }
    }
  };

  for (const op of pointGroup.operations) {
    const tr = traceMat3(op.directMatrix);

    // Плоскость зеркальной симметрии m: det(R) = -1, R^2 = I, tr(R) = 1
    if (op.det === -1 && op.order === 2 && tr === 1) {
      const kernelMiller = findRank2IntegerKernel(
        addIdentityMat3(op.millerMatrix),
      );
      const rawNormal = mat3MulVec3(lattice.reciprocalMatrix, kernelMiller);
      const unitNormal = canonicalizeMirrorNormal(
        validateAndNormalizeVector(rawNormal, 'нормали плоскости симметрии'),
      );

      const isDuplicate = mirrorPlanes.some(
        (item) => Math.abs(dotVec3(item.normal, unitNormal)) > 1 - SYM_DEDUP_EPS,
      );
      if (!isDuplicate) {
        mirrorPlanes.push({
          normal: unitNormal,
          trace: computeGreatCircleTrace(unitNormal),
        });
      }
      continue;
    }

    // Собственная ось вращения L_n (n = 2, 3, 4, 6): det(R) = +1, order !== 1
    if (op.det === 1 && op.order !== 1) {
      const kernelDirect = findRank2IntegerKernel(
        subIdentityMat3(op.directMatrix),
      );
      const rawDir = mat3MulVec3(lattice.directMatrix, kernelDirect);
      registerAxisCandidate(rawDir, op.order, false);
      continue;
    }

    // Инверсионная ось -4, -3 или -6: det(R) = -1, order ∈ {4, 6}
    if (op.det === -1 && (op.order === 4 || op.order === 6)) {
      let axisOrder: 3 | 4 | 6;
      if (op.order === 4) {
        axisOrder = 4;
      } else if (tr === 0) {
        axisOrder = 3;
      } else if (tr === -2) {
        axisOrder = 6;
      } else {
        throw new Error(
          `Некорректный след tr(R) = ${tr} для несобственной операции порядка 6.`,
        );
      }

      const kernelDirect = findRank2IntegerKernel(
        addIdentityMat3(op.directMatrix),
      );
      const rawDir = mat3MulVec3(lattice.directMatrix, kernelDirect);
      registerAxisCandidate(rawDir, axisOrder, true);
    }
  }

  rotationAxes.sort((a, b) => {
    const prioDiff =
      getAxisPriority(b.order, b.isRotoinversion) -
      getAxisPriority(a.order, a.isRotoinversion);
    if (prioDiff !== 0) {
      return prioDiff;
    }
    if (Math.abs(a.x - b.x) > COORD_SORT_EPS) {
      return a.x - b.x;
    }
    if (Math.abs(a.y - b.y) > COORD_SORT_EPS) {
      return a.y - b.y;
    }
    if (a.x !== b.x) {
      return a.x - b.x;
    }
    return a.y - b.y;
  });

  return {
    mirrorPlanes,
    rotationAxes,
  };
}

/**
 * Строит полные данные гномостереографической проекции кристалла: полюсы всех граней простых форм,
 * их связь с гранями построенного 3D-многогранника Вульфа, спаривание полюсов верхней и нижней
 * полусфер (`⊙`) и проекции всех элементов симметрии точечной группы.
 *
 * @param lattice Предвычисленные метрические данные элементарной ячейки `LatticeData`.
 * @param pointGroup Данные точечной группы симметрии `PointGroupData`.
 * @param planes Массив полупространств граней простых форм `HalfSpacePlane`.
 * @param mesh Опциональный 3D-многогранник `CrystalMesh` для сопоставления площадей и поглощённых граней.
 * @returns Полная сериализуемая структура `StereoProjectionData` для SVG-стереограммы.
 * @throws {Error} Если хотя бы одна плоскость содержит вырожденный или неконечный вектор нормали.
 */
export function buildStereoProjection(
  lattice: LatticeData,
  pointGroup: PointGroupData,
  planes: readonly HalfSpacePlane[],
  mesh?: CrystalMesh,
): StereoProjectionData {
  let faceLookup: Map<string, CrystalFace> | null = null;
  if (mesh !== undefined) {
    faceLookup = new Map<string, CrystalFace>();
    for (const face of mesh.faces) {
      faceLookup.set(makeFaceLookupKey(face.formId, face.hkl), face);
    }
  }

  interface ProvisionalPole {
    readonly poleIndex: number;
    readonly formId: string;
    readonly hkl: MillerIndices;
    readonly normal: Vec3;
    readonly color: string;
    readonly x: number;
    readonly y: number;
    readonly rho: number;
    readonly phi: number;
    readonly hemisphere: StereoHemisphere;
    readonly isPresentOnMesh: boolean;
    readonly faceIndex: number | null;
    readonly faceArea: number;
  }

  const provisionalPoles: ProvisionalPole[] = planes.map((plane, poleIndex) => {
    const unitNormal = validateAndNormalizeVector(
      plane.normal,
      `нормали грани (${plane.hkl.join(', ')})`,
    );
    const cleanHkl: MillerIndices = [
      normalizeZero(plane.hkl[0]),
      normalizeZero(plane.hkl[1]),
      normalizeZero(plane.hkl[2]),
    ];
    const proj = projectNormalToStereo(unitNormal);

    let isPresentOnMesh = true;
    let faceIndex: number | null = null;
    let faceArea = 0;

    if (faceLookup !== null) {
      const matchedFace = faceLookup.get(
        makeFaceLookupKey(plane.formId, cleanHkl),
      );
      if (matchedFace !== undefined) {
        isPresentOnMesh = true;
        faceIndex = matchedFace.faceIndex;
        faceArea = normalizeZero(matchedFace.area);
      } else {
        isPresentOnMesh = false;
        faceIndex = null;
        faceArea = 0;
      }
    }

    return {
      poleIndex,
      formId: plane.formId,
      hkl: cleanHkl,
      normal: unitNormal,
      color: plane.color,
      x: proj.x,
      y: proj.y,
      rho: proj.rho,
      phi: proj.phi,
      hemisphere: proj.hemisphere,
      isPresentOnMesh,
      faceIndex,
      faceArea,
    };
  });

  // Поиск кандидатных пар (upper, lower) с совпавшими 2D-координатами (dist <= 1e-5)
  interface CandidatePolePair {
    readonly upperIdx: number;
    readonly lowerIdx: number;
    readonly tier: number;
    readonly dist: number;
  }

  const upperIndices: number[] = [];
  const lowerIndices: number[] = [];
  for (let i = 0; i < provisionalPoles.length; i += 1) {
    const hemi = provisionalPoles[i].hemisphere;
    if (hemi === 'upper') {
      upperIndices.push(i);
    } else if (hemi === 'lower') {
      lowerIndices.push(i);
    }
  }

  const candidatePairs: CandidatePolePair[] = [];
  for (const uIdx of upperIndices) {
    const uPole = provisionalPoles[uIdx];
    for (const lIdx of lowerIndices) {
      const lPole = provisionalPoles[lIdx];
      const dist = Math.hypot(uPole.x - lPole.x, uPole.y - lPole.y);
      if (dist <= POLE_PAIR_EPS) {
        let tier = 4;
        if (uPole.isPresentOnMesh && lPole.isPresentOnMesh) {
          tier = uPole.formId === lPole.formId ? 0 : 1;
        } else if (!uPole.isPresentOnMesh && !lPole.isPresentOnMesh) {
          tier = uPole.formId === lPole.formId ? 2 : 3;
        }
        candidatePairs.push({
          upperIdx: uIdx,
          lowerIdx: lIdx,
          tier,
          dist,
        });
      }
    }
  }

  candidatePairs.sort((a, b) => {
    if (a.tier !== b.tier) {
      return a.tier - b.tier;
    }
    if (a.dist !== b.dist) {
      return a.dist - b.dist;
    }
    if (a.upperIdx !== b.upperIdx) {
      return a.upperIdx - b.upperIdx;
    }
    return a.lowerIdx - b.lowerIdx;
  });

  const pairedIndexByPole = new Array<number | null>(
    provisionalPoles.length,
  ).fill(null);

  for (const pair of candidatePairs) {
    if (
      pairedIndexByPole[pair.upperIdx] === null &&
      pairedIndexByPole[pair.lowerIdx] === null
    ) {
      pairedIndexByPole[pair.upperIdx] = pair.lowerIdx;
      pairedIndexByPole[pair.lowerIdx] = pair.upperIdx;
    }
  }

  const poles: StereoPole[] = provisionalPoles.map((p, idx) => {
    const pairedPoleIndex = pairedIndexByPole[idx];
    const displaySymbol: StereoDisplaySymbol =
      pairedPoleIndex !== null ? 'both' : p.hemisphere;

    return {
      poleIndex: p.poleIndex,
      formId: p.formId,
      hkl: p.hkl,
      normal: p.normal,
      color: p.color,
      x: p.x,
      y: p.y,
      rho: p.rho,
      phi: p.phi,
      hemisphere: p.hemisphere,
      displaySymbol,
      pairedPoleIndex,
      isPresentOnMesh: p.isPresentOnMesh,
      faceIndex: p.faceIndex,
      faceArea: p.faceArea,
    };
  });

  const { mirrorPlanes, rotationAxes } = extractSymmetryElements(
    lattice,
    pointGroup,
  );

  return {
    poles,
    mirrorPlanes,
    rotationAxes,
  };
}