import { reduceMillerIndices } from './lattice';
import { generateSimpleFormPlanes } from './symmetry';
import type {
  CrystalFace,
  CrystalMesh,
  HalfSpacePlane,
  LatticeData,
  MillerIndices,
  PointGroupData,
  SimpleFormInput,
  Vec3,
} from './types';

/** Дополнительные параметры построения полиэдра Вульфа. */
export interface WulffOptions {
  /**
   * Полный список идентификаторов объявленных форм в порядке их появления.
   * Используется для включения полностью отфильтрованных форм в `degenerateFormIds`.
   */
  readonly declaredFormIds?: readonly string[];
}

/** Безразмерный допуск классификации вершин (`IN` / `ON` / `OUT`) относительно плоскости. */
const EPS = 1e-7;

/** Допуск отбора вершин на новой секущей плоскости (`|n · v - D_norm| <= 2 * EPS`). */
const CAP_ON_PLANE_TOL = 2 * EPS;

/** Безразмерный допуск склейки совпадающих 3D-вершин при финализации меша. */
const VERTEX_MERGE_EPS = 1e-6;

/** Минимальная допустимая безразмерная площадь выжившего полигона грани. */
const AREA_EPS = 1e-9;

/** Порог сонаправленности единичных внешних нормалей (`1 - n1 · n2 <= 1e-9`). */
const COLLINEAR_NORMAL_TOL = 1e-9;

/** Минимально допустимая евклидова норма входного вектора нормали плоскости. */
const MIN_NORMAL_LENGTH = 1e-9;

/** Безразмерный полуразмер стартового ограничивающего куба Прохода 1 (`100 * maxD`). */
const BOUND_RADIUS_PASS1 = 100;

/** Безразмерный полуразмер компактного куба превью Прохода 2 для открытых форм (`2.5 * maxD`). */
const PREVIEW_RADIUS_PASS2 = 2.5;

/** Классификация вершины относительно секущей плоскости: `-1` (IN), `0` (ON), `1` (OUT). */
type VertexSide = -1 | 0 | 1;

/** Внутреннее представление провалидированного и нормированного полупространства. */
interface NormalizedPlane {
  readonly formId: string;
  readonly hkl: MillerIndices;
  readonly normal: Vec3;
  /** Исходное размерное центральное расстояние `D > 0`. */
  readonly rawDistance: number;
  /** Безразмерное центральное расстояние `D / maxD` в интервале `(0, 1]`. */
  readonly normDistance: number;
  readonly color: string;
}

/** Рабочий выпуклый полигон во время 3D-усечения полупространствами. */
interface WorkingPolygon {
  readonly isBoundingBox: boolean;
  readonly plane: NormalizedPlane | null;
  readonly normal: Vec3;
  readonly vertices: readonly Vec3[];
  readonly area: number;
}

/** Проекция 3D-вершины на ортонормированный 2D-базис `(u, w)` секущей плоскости. */
interface ProjectedCapPoint {
  readonly u: number;
  readonly w: number;
  readonly planeError: number;
  readonly point3d: Vec3;
}

/** Геометрические характеристики полигона (площадь и взвешенный центроид). */
interface PolygonMetrics {
  readonly area: number;
  readonly centroid: Vec3;
}

/** Нормализует знаковый нуль `-0` в `0` для чистой сериализации и строгих сравнений. */
function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

/** Очищает компоненты 3D-вектора от знакового нуля `-0`. */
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
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

/** Вычисляет разность двух 3D-векторов (`a - b`). */
function subVec3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

/** Вычисляет евклидово расстояние между двумя 3D-точками. */
function distanceVec3(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/** Проверяет, что тройка индексов Миллера состоит из конечных целых чисел и не равна `(0, 0, 0)`. */
function validateMillerTuple(hkl: MillerIndices, contextLabel: string): MillerIndices {
  if (!Array.isArray(hkl) || hkl.length !== 3) {
    throw new Error(
      `Некорректный формат индексов Миллера для ${contextLabel}: ожидался кортеж из 3 целых чисел.`,
    );
  }
  // reduceMillerIndices проверяет целочисленность и неравенство (0, 0, 0)
  reduceMillerIndices(hkl);
  return [
    normalizeZero(hkl[0]),
    normalizeZero(hkl[1]),
    normalizeZero(hkl[2]),
  ];
}

/**
 * Симметрично вычисляет точку пересечения ребра с плоскостью всегда в направлении от `IN` к `OUT`.
 * Гарантирует бит-в-бит идентичные координаты вершины на смежных гранях с противоположным обходом ребра.
 */
function intersectEdge(
  pIn: Vec3,
  sIn: number,
  pOut: Vec3,
  sOut: number,
): Vec3 {
  const t = -sIn / (sOut - sIn);
  return [
    pIn[0] + t * (pOut[0] - pIn[0]),
    pIn[1] + t * (pOut[1] - pIn[1]),
    pIn[2] + t * (pOut[2] - pIn[2]),
  ];
}

/** Классифицирует знак расстояния `s = n · x - D_norm` с порогом `EPS`. */
function classifyDistance(s: number): VertexSide {
  if (s < -EPS) {
    return -1;
  }
  if (s > EPS) {
    return 1;
  }
  return 0;
}

/**
 * Вычисляет точную площадь и взвешенный по площадям треугольников геометрический центроид
 * плоского выпуклого 3D-полигона с обходом CCW вокруг внешней единичной нормали `normal`.
 */
function computePolygonMetrics(
  vertices: readonly Vec3[],
  normal: Vec3,
): PolygonMetrics {
  if (vertices.length < 3) {
    return { area: 0, centroid: [0, 0, 0] };
  }

  const v0 = vertices[0];
  let totalArea = 0;
  let weightedX = 0;
  let weightedY = 0;
  let weightedZ = 0;

  for (let i = 1; i < vertices.length - 1; i += 1) {
    const v1 = vertices[i];
    const v2 = vertices[i + 1];
    const cross = crossVec3(subVec3(v1, v0), subVec3(v2, v0));
    const triArea = 0.5 * dotVec3(cross, normal);
    if (triArea > 0) {
      totalArea += triArea;
      weightedX += triArea * ((v0[0] + v1[0] + v2[0]) / 3);
      weightedY += triArea * ((v0[1] + v1[1] + v2[1]) / 3);
      weightedZ += triArea * ((v0[2] + v1[2] + v2[2]) / 3);
    }
  }

  if (totalArea <= 0) {
    return { area: 0, centroid: [0, 0, 0] };
  }

  return {
    area: totalArea,
    centroid: [
      weightedX / totalArea,
      weightedY / totalArea,
      weightedZ / totalArea,
    ],
  };
}

/**
 * Строит правый ортонормированный базис `(u, w)` на плоскости с единичной нормалью `normal`,
 * удовлетворяющий условию `u × w = +normal`.
 */
function buildPlaneBasis(normal: Vec3): { readonly u: Vec3; readonly w: Vec3 } {
  const ax = Math.abs(normal[0]);
  const ay = Math.abs(normal[1]);
  const az = Math.abs(normal[2]);

  let refAxis: Vec3;
  if (ax <= ay && ax <= az) {
    refAxis = [1, 0, 0];
  } else if (ay <= az) {
    refAxis = [0, 1, 0];
  } else {
    refAxis = [0, 0, 1];
  }

  const rawU = crossVec3(refAxis, normal);
  const lenU = Math.hypot(rawU[0], rawU[1], rawU[2]);
  const u: Vec3 = [rawU[0] / lenU, rawU[1] / lenU, rawU[2] / lenU];

  const rawW = crossVec3(normal, u);
  const lenW = Math.hypot(rawW[0], rawW[1], rawW[2]);
  const w: Vec3 = [rawW[0] / lenW, rawW[1] / lenW, rawW[2] / lenW];

  return { u, w };
}

/** Ориентированное псевдоскалярное произведение векторов `OA` и `OB` на 2D-плоскости `(u, w)`. */
function cross2D(
  o: ProjectedCapPoint,
  a: ProjectedCapPoint,
  b: ProjectedCapPoint,
): number {
  return (a.u - o.u) * (b.w - o.w) - (a.w - o.w) * (b.u - o.u);
}

/**
 * Проверяет, образует ли тройка `(o, a, b)` правый поворот либо коллинеарную промежуточную точку `a`
 * с отклонением от хорды `ob` не более `EPS`.
 */
function isRightTurnOrCollinear(
  o: ProjectedCapPoint,
  a: ProjectedCapPoint,
  b: ProjectedCapPoint,
): boolean {
  const cross = cross2D(o, a, b);
  if (cross <= 0) {
    return true;
  }
  const chordLen = Math.hypot(b.u - o.u, b.w - o.w);
  return cross <= EPS * chordLen;
}

/**
 * Строит строго выпуклую замыкающую грань (cap face) в обходе CCW вокруг `+plane.normal`
 * из кандидатных 3D-вершин методом монотонной цепи Эндрю (Monotone Chain).
 */
function buildCapPolygon(
  candidates3d: readonly Vec3[],
  plane: NormalizedPlane,
): WorkingPolygon | null {
  if (candidates3d.length < 3) {
    return null;
  }

  const { u, w } = buildPlaneBasis(plane.normal);
  const uniquePoints: ProjectedCapPoint[] = [];

  for (const pt3d of candidates3d) {
    const pu = dotVec3(pt3d, u);
    const pw = dotVec3(pt3d, w);
    const planeError = Math.abs(dotVec3(pt3d, plane.normal) - plane.normDistance);

    let duplicateIdx = -1;
    for (let i = 0; i < uniquePoints.length; i += 1) {
      const existing = uniquePoints[i];
      if (Math.hypot(pu - existing.u, pw - existing.w) <= CAP_ON_PLANE_TOL) {
        duplicateIdx = i;
        break;
      }
    }

    if (duplicateIdx === -1) {
      uniquePoints.push({ u: pu, w: pw, planeError, point3d: pt3d });
    } else if (planeError < uniquePoints[duplicateIdx].planeError) {
      uniquePoints[duplicateIdx] = { u: pu, w: pw, planeError, point3d: pt3d };
    }
  }

  if (uniquePoints.length < 3) {
    return null;
  }

  uniquePoints.sort((a, b) => (a.u !== b.u ? a.u - b.u : a.w - b.w));

  const lower: ProjectedCapPoint[] = [];
  for (const pt of uniquePoints) {
    while (
      lower.length >= 2 &&
      isRightTurnOrCollinear(lower[lower.length - 2], lower[lower.length - 1], pt)
    ) {
      lower.pop();
    }
    lower.push(pt);
  }

  const upper: ProjectedCapPoint[] = [];
  for (let i = uniquePoints.length - 1; i >= 0; i -= 1) {
    const pt = uniquePoints[i];
    while (
      upper.length >= 2 &&
      isRightTurnOrCollinear(upper[upper.length - 2], upper[upper.length - 1], pt)
    ) {
      upper.pop();
    }
    upper.push(pt);
  }

  lower.pop();
  upper.pop();
  const hull = [...lower, ...upper];

  // Дополнительная циклическая зачистка стыков нижней и верхней ветвей оболочки
  let removed = true;
  while (removed && hull.length >= 3) {
    removed = false;
    for (let i = 0; i < hull.length; i += 1) {
      const prev = hull[(i - 1 + hull.length) % hull.length];
      const curr = hull[i];
      const next = hull[(i + 1) % hull.length];
      if (isRightTurnOrCollinear(prev, curr, next)) {
        hull.splice(i, 1);
        removed = true;
        break;
      }
    }
  }

  if (hull.length < 3) {
    return null;
  }

  const hullVertices = hull.map((item) => item.point3d);
  const { area } = computePolygonMetrics(hullVertices, plane.normal);
  if (area <= AREA_EPS) {
    return null;
  }

  return {
    isBoundingBox: false,
    plane,
    normal: plane.normal,
    vertices: hullVertices,
    area,
  };
}

/**
 * Создаёт стартовый ограничивающий куб `[-radius, +radius]^3` из 6 граней
 * с обходом вершин строго против часовой стрелки (CCW) при взгляде снаружи.
 */
function createBoundingCube(radius: number): WorkingPolygon[] {
  const r = radius;
  const v0: Vec3 = [-r, -r, -r];
  const v1: Vec3 = [r, -r, -r];
  const v2: Vec3 = [r, r, -r];
  const v3: Vec3 = [-r, r, -r];
  const v4: Vec3 = [-r, -r, r];
  const v5: Vec3 = [r, -r, r];
  const v6: Vec3 = [r, r, r];
  const v7: Vec3 = [-r, r, r];

  const faceArea = 4 * r * r;
  const specs: readonly { readonly normal: Vec3; readonly vertices: readonly Vec3[] }[] = [
    { normal: [-1, 0, 0], vertices: [v0, v4, v7, v3] },
    { normal: [1, 0, 0], vertices: [v1, v2, v6, v5] },
    { normal: [0, -1, 0], vertices: [v0, v1, v5, v4] },
    { normal: [0, 1, 0], vertices: [v3, v7, v6, v2] },
    { normal: [0, 0, -1], vertices: [v0, v3, v2, v1] },
    { normal: [0, 0, 1], vertices: [v4, v5, v6, v7] },
  ];

  return specs.map((spec) => ({
    isBoundingBox: true,
    plane: null,
    normal: spec.normal,
    vertices: spec.vertices,
    area: faceArea,
  }));
}

/**
 * Отсекает один выпуклый полигон полупространством `n · x - D_norm <= 0`
 * по трёхзначной классификации Сазерленда — Ходжмана (`IN`, `ON`, `OUT`).
 */
function clipPolygonByPlane(
  poly: WorkingPolygon,
  plane: NormalizedPlane,
): WorkingPolygon | null {
  const verts = poly.vertices;
  const count = verts.length;
  const signedDists: number[] = new Array<number>(count);
  const sides: VertexSide[] = new Array<VertexSide>(count);

  let hasIn = false;
  let hasOut = false;

  for (let i = 0; i < count; i += 1) {
    const s = dotVec3(plane.normal, verts[i]) - plane.normDistance;
    const side = classifyDistance(s);
    signedDists[i] = s;
    sides[i] = side;
    if (side === -1) {
      hasIn = true;
    } else if (side === 1) {
      hasOut = true;
    }
  }

  // Полигон без единой строго внутренней вершины (IN) отбрасывается целиком
  if (!hasIn) {
    return null;
  }

  // Все вершины лежат в полупространстве IN/ON — полигон выживает без изменений
  if (!hasOut) {
    return poly;
  }

  const clipped: Vec3[] = [];
  for (let currIdx = 0; currIdx < count; currIdx += 1) {
    const prevIdx = (currIdx - 1 + count) % count;
    const prevSide = sides[prevIdx];
    const currSide = sides[currIdx];
    const vPrev = verts[prevIdx];
    const vCurr = verts[currIdx];

    if (prevSide === -1) {
      if (currSide === 1) {
        clipped.push(
          intersectEdge(vPrev, signedDists[prevIdx], vCurr, signedDists[currIdx]),
        );
      } else {
        clipped.push(vCurr);
      }
    } else if (prevSide === 0) {
      if (currSide !== 1) {
        clipped.push(vCurr);
      }
    } else {
      // prevSide === 1 (OUT)
      if (currSide === -1) {
        clipped.push(
          intersectEdge(vCurr, signedDists[currIdx], vPrev, signedDists[prevIdx]),
        );
        clipped.push(vCurr);
      } else if (currSide === 0) {
        clipped.push(vCurr);
      }
    }
  }

  if (clipped.length < 3) {
    return null;
  }

  const { area } = computePolygonMetrics(clipped, poly.normal);
  if (area <= AREA_EPS) {
    return null;
  }

  return {
    isBoundingBox: poly.isBoundingBox,
    plane: poly.plane,
    normal: poly.normal,
    vertices: clipped,
    area,
  };
}

/** Выполняет последовательное отсечение стартового куба заданного радиуса всеми полупространствами. */
function runHalfSpaceClippingPass(
  planes: readonly NormalizedPlane[],
  boundRadius: number,
): readonly WorkingPolygon[] {
  let polygons = createBoundingCube(boundRadius);

  for (const plane of planes) {
    const nextPolygons: WorkingPolygon[] = [];
    for (const poly of polygons) {
      const clipped = clipPolygonByPlane(poly, plane);
      if (clipped !== null) {
        nextPolygons.push(clipped);
      }
    }

    const capCandidates: Vec3[] = [];
    for (const poly of nextPolygons) {
      for (const v of poly.vertices) {
        if (Math.abs(dotVec3(plane.normal, v) - plane.normDistance) <= CAP_ON_PLANE_TOL) {
          capCandidates.push(v);
        }
      }
    }

    const capPolygon = buildCapPolygon(capCandidates, plane);
    if (capPolygon !== null) {
      nextPolygons.push(capPolygon);
    }

    polygons = nextPolygons;
  }

  return polygons.filter((poly) => poly.area > AREA_EPS);
}

/** Валидирует входные полупространства и нормирует центральные расстояния на `maxD`. */
function validateAndNormalizePlanes(
  planes: readonly HalfSpacePlane[],
): {
  readonly activePlanes: readonly NormalizedPlane[];
  readonly maxD: number;
} {
  const rawList: {
    readonly formId: string;
    readonly hkl: MillerIndices;
    readonly normal: Vec3;
    readonly rawDistance: number;
    readonly color: string;
  }[] = [];

  let maxD = 0;

  for (let idx = 0; idx < planes.length; idx += 1) {
    const plane = planes[idx];
    if (typeof plane.formId !== 'string' || plane.formId.trim().length === 0) {
      throw new Error(
        `Плоскость #${idx} имеет пустой идентификатор простой формы (formId).`,
      );
    }

    const cleanHkl = validateMillerTuple(
      plane.hkl,
      `плоскости #${idx} формы "${plane.formId}"`,
    );

    if (!Number.isFinite(plane.distance) || plane.distance <= 0) {
      throw new Error(
        `Центральное расстояние плоскости (${cleanHkl.join(', ')}) формы "${plane.formId}" должно быть конечным положительным числом (D > 0), получено: ${String(plane.distance)}.`,
      );
    }

    if (
      !Array.isArray(plane.normal) ||
      plane.normal.length !== 3 ||
      !Number.isFinite(plane.normal[0]) ||
      !Number.isFinite(plane.normal[1]) ||
      !Number.isFinite(plane.normal[2])
    ) {
      throw new Error(
        `Вектор нормали плоскости (${cleanHkl.join(', ')}) формы "${plane.formId}" должен состоять из трёх конечных чисел.`,
      );
    }

    const normLen = Math.hypot(
      plane.normal[0],
      plane.normal[1],
      plane.normal[2],
    );
    if (!Number.isFinite(normLen) || normLen <= MIN_NORMAL_LENGTH) {
      throw new Error(
        `Вектор нормали плоскости (${cleanHkl.join(', ')}) формы "${plane.formId}" вырожден (||normal|| = ${String(normLen)} <= ${MIN_NORMAL_LENGTH}).`,
      );
    }

    const unitNormal: Vec3 = [
      normalizeZero(plane.normal[0] / normLen),
      normalizeZero(plane.normal[1] / normLen),
      normalizeZero(plane.normal[2] / normLen),
    ];

    if (plane.distance > maxD) {
      maxD = plane.distance;
    }

    rawList.push({
      formId: plane.formId,
      hkl: cleanHkl,
      normal: unitNormal,
      rawDistance: normalizeZero(plane.distance),
      color: plane.color,
    });
  }

  // Предварительная дедупликация сонаправленных полупространств в безразмерных координатах
  const deduplicated: NormalizedPlane[] = [];
  for (const item of rawList) {
    const candidate: NormalizedPlane = {
      formId: item.formId,
      hkl: item.hkl,
      normal: item.normal,
      rawDistance: item.rawDistance,
      normDistance: item.rawDistance / maxD,
      color: item.color,
    };

    let collinearIdx = -1;
    for (let i = 0; i < deduplicated.length; i += 1) {
      if (1 - dotVec3(deduplicated[i].normal, candidate.normal) <= COLLINEAR_NORMAL_TOL) {
        collinearIdx = i;
        break;
      }
    }

    if (collinearIdx === -1) {
      deduplicated.push(candidate);
    } else if (
      candidate.normDistance < deduplicated[collinearIdx].normDistance - EPS
    ) {
      // Строго меньшее центральное расстояние побеждает; при |D1 - D2| <= EPS сохраняется первая плоскость
      deduplicated[collinearIdx] = candidate;
    }
  }

  return { activePlanes: deduplicated, maxD };
}

/** Очищает цикл индексов вершин полигона от подряд идущих дубликатов и вырожденных возвратных петель. */
function cleanVertexIndexCycle(rawCycle: readonly number[]): readonly number[] {
  const cycle: number[] = [];
  for (const idx of rawCycle) {
    if (cycle.length === 0 || cycle[cycle.length - 1] !== idx) {
      cycle.push(idx);
    }
  }
  while (cycle.length > 1 && cycle[cycle.length - 1] === cycle[0]) {
    cycle.pop();
  }

  // Удаление возможных нулевых ушей вида [..., a, b, a, ...] после склейки близких вершин
  let simplified = true;
  while (simplified && cycle.length >= 3) {
    simplified = false;
    for (let i = 0; i < cycle.length; i += 1) {
      const prev = cycle[(i - 1 + cycle.length) % cycle.length];
      const next = cycle[(i + 1) % cycle.length];
      if (prev === next) {
        cycle.splice(i, 1);
        while (cycle.length > 1 && cycle[cycle.length - 1] === cycle[0]) {
          cycle.pop();
        }
        simplified = true;
        break;
      }
    }
  }

  return cycle;
}

/**
 * Разворачивает список входных простых форм кристалла в массив ориентированных полупространств
 * `HalfSpacePlane` с учётом метрики элементарной ячейки и операций точечной симметрии.
 *
 * Все элементы `forms` (включая скрытые формы с `visible === false`) проходят строгую валидацию
 * непустого `id`, положительного конечного `distance > 0` и целочисленных ненулевых индексов `hkl`.
 * В итоговый массив полупространств разворачиваются только видимые формы (`form.visible === true`).
 *
 * @param lattice Предвычисленные метрические данные элементарной ячейки `LatticeData`.
 * @param pointGroup Данные точечной группы симметрии `PointGroupData`.
 * @param forms Список простых кристаллографических форм `SimpleFormInput`.
 * @returns Массив полупространств `HalfSpacePlane` для построения полиэдра Вульфа.
 * @throws {Error} Если любая форма имеет пустой `id`, некорректное `distance <= 0` или невалидные `hkl`.
 */
export function expandFormsToPlanes(
  lattice: LatticeData,
  pointGroup: PointGroupData,
  forms: readonly SimpleFormInput[],
): readonly HalfSpacePlane[] {
  for (let idx = 0; idx < forms.length; idx += 1) {
    const form = forms[idx];
    if (typeof form.id !== 'string' || form.id.trim().length === 0) {
      throw new Error(
        `Простая форма #${idx} имеет пустой идентификатор (id).`,
      );
    }
    validateMillerTuple(form.hkl, `простой формы "${form.id}"`);
    if (!Number.isFinite(form.distance) || form.distance <= 0) {
      throw new Error(
        `Центральное расстояние простой формы "${form.id}" должно быть конечным положительным числом (D > 0), получено: ${String(form.distance)}.`,
      );
    }
  }

  const planes: HalfSpacePlane[] = [];
  for (const form of forms) {
    if (!form.visible) {
      continue;
    }
    const distance = normalizeZero(form.distance);
    const orbitPlanes = generateSimpleFormPlanes(lattice, pointGroup, form.hkl);
    for (const geom of orbitPlanes) {
      planes.push({
        formId: form.id,
        hkl: geom.hkl,
        normal: geom.normal,
        distance,
        color: form.color,
      });
    }
  }

  return planes;
}

/**
 * Строит выпуклый многогранник кристалла (конструкцию Вульфа) методом прямого отсечения
 * полупространств `n_i · x <= D_i` с масштабной инвариантностью, диагностикой замкнутости
 * и выявлением полностью поглощённых простых форм.
 *
 * Алгоритм нормирует все расстояния на `maxD = max(D_i)`, дедуплицирует сонаправленные плоскости,
 * выполняет Проход 1 на ограничивающем кубе `[-100, +100]^3` для точного определения замкнутости,
 * а для открытых форм (`isClosed === false`) выполняет Проход 2 на компактном кубе превью
 * `[-2.5, +2.5]^3` с удалением искусственных граней куба.
 *
 * @param planes Массив ориентированных полупространств `HalfSpacePlane`.
 * @param options Опциональные параметры (например, `declaredFormIds` для учёта всех объявленных форм).
 * @returns Готовая 3D-структура многогранника `CrystalMesh` с гранями CCW, рёбрами, объёмом и диагностикой.
 * @throws {Error} Если хотя бы одна плоскость содержит невалидные `formId`, `hkl`, `distance <= 0` или нулевую нормаль.
 */
export function buildWulffMesh(
  planes: readonly HalfSpacePlane[],
  options?: WulffOptions,
): CrystalMesh {
  const orderedFormIds: string[] = [];
  const seenFormIds = new Set<string>();

  const registerFormId = (id: string): void => {
    if (!seenFormIds.has(id)) {
      seenFormIds.add(id);
      orderedFormIds.push(id);
    }
  };

  if (options?.declaredFormIds !== undefined) {
    for (const id of options.declaredFormIds) {
      registerFormId(id);
    }
  }

  if (planes.length === 0) {
    return {
      vertices: [],
      faces: [],
      edges: [],
      isClosed: false,
      volume: null,
      surfaceArea: null,
      boundingRadius: 0,
      degenerateFormIds: orderedFormIds,
      openDirections: [],
    };
  }

  const { activePlanes, maxD } = validateAndNormalizePlanes(planes);
  for (const plane of planes) {
    registerFormId(plane.formId);
  }

  // Проход 1: проверка замкнутости на кубе [-100, +100]^3
  const pass1Polygons = runHalfSpaceClippingPass(activePlanes, BOUND_RADIUS_PASS1);
  const survivingBoxFaces = pass1Polygons.filter((poly) => poly.isBoundingBox);
  const isClosed = survivingBoxFaces.length === 0;
  const openDirections: readonly Vec3[] = isClosed
    ? []
    : survivingBoxFaces.map((poly) => cleanVec3(poly.normal));

  // Проход 2 (только для открытых форм): компактное превью [-2.5, +2.5]^3 без крышек куба
  const rawCrystalPolygons = isClosed
    ? pass1Polygons.filter((poly) => !poly.isBoundingBox)
    : runHalfSpaceClippingPass(activePlanes, PREVIEW_RADIUS_PASS2).filter(
        (poly) => !poly.isBoundingBox,
      );

  // Кластеризация безразмерных вершин граней кристалла с допуском VERTEX_MERGE_EPS
  const clusterPool: Vec3[] = [];
  const findOrCreateCluster = (pt: Vec3): number => {
    for (let i = 0; i < clusterPool.length; i += 1) {
      if (distanceVec3(pt, clusterPool[i]) <= VERTEX_MERGE_EPS) {
        return i;
      }
    }
    clusterPool.push(pt);
    return clusterPool.length - 1;
  };

  interface ProvisionalFace {
    readonly plane: NormalizedPlane;
    readonly clusterIndices: readonly number[];
    readonly dimlessArea: number;
    readonly dimlessCentroid: Vec3;
  }

  const provisionalFaces: ProvisionalFace[] = [];
  for (const poly of rawCrystalPolygons) {
    if (poly.plane === null) {
      continue;
    }
    const rawIndices = poly.vertices.map(findOrCreateCluster);
    const cleanedIndices = cleanVertexIndexCycle(rawIndices);
    if (cleanedIndices.length < 3) {
      continue;
    }

    const cyclePoints = cleanedIndices.map((idx) => clusterPool[idx]);
    const metrics = computePolygonMetrics(cyclePoints, poly.plane.normal);
    if (metrics.area <= AREA_EPS) {
      continue;
    }

    provisionalFaces.push({
      plane: poly.plane,
      clusterIndices: cleanedIndices,
      dimlessArea: metrics.area,
      dimlessCentroid: metrics.centroid,
    });
  }

  // Компактная переиндексация только реально используемых вершин и обратное масштабирование на maxD
  const clusterToFinalVertex = new Map<number, number>();
  const finalVerticesDimless: Vec3[] = [];
  const finalVertices: Vec3[] = [];

  const resolveFinalVertex = (clusterIdx: number): number => {
    const existing = clusterToFinalVertex.get(clusterIdx);
    if (existing !== undefined) {
      return existing;
    }
    const dimlessPt = clusterPool[clusterIdx];
    const newIndex = finalVertices.length;
    finalVerticesDimless.push(dimlessPt);
    finalVertices.push([
      normalizeZero(dimlessPt[0] * maxD),
      normalizeZero(dimlessPt[1] * maxD),
      normalizeZero(dimlessPt[2] * maxD),
    ]);
    clusterToFinalVertex.set(clusterIdx, newIndex);
    return newIndex;
  };

  const areaScale = maxD * maxD;
  const volumeScale = areaScale * maxD;

  const faces: CrystalFace[] = provisionalFaces.map((pf, faceIndex) => {
    const vertexIndices = pf.clusterIndices.map(resolveFinalVertex);
    return {
      faceIndex,
      formId: pf.plane.formId,
      hkl: pf.plane.hkl,
      normal: pf.plane.normal,
      distance: pf.plane.rawDistance,
      color: pf.plane.color,
      vertexIndices,
      area: normalizeZero(pf.dimlessArea * areaScale),
      centroid: [
        normalizeZero(pf.dimlessCentroid[0] * maxD),
        normalizeZero(pf.dimlessCentroid[1] * maxD),
        normalizeZero(pf.dimlessCentroid[2] * maxD),
      ],
    };
  });

  // Сборка уникальных отсортированных неориентированных рёбер [v0, v1] (v0 < v1)
  const edgeMap = new Map<string, readonly [number, number]>();
  for (const face of faces) {
    const idxs = face.vertexIndices;
    for (let i = 0; i < idxs.length; i += 1) {
      const a = idxs[i];
      const b = idxs[(i + 1) % idxs.length];
      const v0 = a < b ? a : b;
      const v1 = a < b ? b : a;
      const key = `${v0},${v1}`;
      if (!edgeMap.has(key)) {
        edgeMap.set(key, [v0, v1]);
      }
    }
  }

  const edges = Array.from(edgeMap.values()).sort((e1, e2) =>
    e1[0] !== e2[0] ? e1[0] - e2[0] : e1[1] - e2[1],
  );

  let boundingRadius = 0;
  for (const v of finalVertices) {
    const r = Math.hypot(v[0], v[1], v[2]);
    if (r > boundingRadius) {
      boundingRadius = r;
    }
  }
  boundingRadius = normalizeZero(boundingRadius);

  let surfaceArea: number | null = null;
  let volume: number | null = null;

  if (isClosed) {
    let dimlessSurfaceSum = 0;
    let dimlessSignedSixVolume = 0;

    for (let fIdx = 0; fIdx < provisionalFaces.length; fIdx += 1) {
      dimlessSurfaceSum += provisionalFaces[fIdx].dimlessArea;
      const vIdxs = faces[fIdx].vertexIndices;
      const p0 = finalVerticesDimless[vIdxs[0]];
      for (let i = 1; i < vIdxs.length - 1; i += 1) {
        const p1 = finalVerticesDimless[vIdxs[i]];
        const p2 = finalVerticesDimless[vIdxs[i + 1]];
        dimlessSignedSixVolume += dotVec3(p0, crossVec3(p1, p2));
      }
    }

    surfaceArea = normalizeZero(dimlessSurfaceSum * areaScale);
    volume = normalizeZero((dimlessSignedSixVolume / 6) * volumeScale);
  }

  const survivingFormIds = new Set<string>(faces.map((f) => f.formId));
  const degenerateFormIds = orderedFormIds.filter(
    (id) => !survivingFormIds.has(id),
  );

  return {
    vertices: finalVertices,
    faces,
    edges,
    isClosed,
    volume,
    surfaceArea,
    boundingRadius,
    degenerateFormIds,
    openDirections,
  };
}