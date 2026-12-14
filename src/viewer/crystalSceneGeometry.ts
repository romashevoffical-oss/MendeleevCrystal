import { Color } from 'three';
import type {
  CrystalMesh,
  LatticeData,
  StereoPole,
  Vec3,
} from '../core/index';
import type { CameraPresetView, ViewerHighlightState } from './types';

/** Относительная длина отрезка внешней нормали грани от масштаба сцены. */
const FACE_NORMAL_LENGTH_FACTOR = 0.35;

/** Относительный сдвиг контура выделенной грани вдоль внешней нормали (защита от z-fighting). */
const FACE_OUTLINE_OFFSET_FACTOR = 0.004;

/** Относительная длина положительного луча кристаллографической оси от масштаба сцены. */
const AXIS_LENGTH_FACTOR = 1.45;

/** Относительная длина отрицательного хвоста кристаллографической оси от `axisLength`. */
const AXIS_NEGATIVE_TAIL_FACTOR = -0.3;

/** Относительное положение 3D-подписи кристаллографической оси от `axisLength`. */
const AXIS_LABEL_POSITION_FACTOR = 1.14;

/** Множитель расстояния камеры до центра кристалла `(0, 0, 0)` от масштаба сцены. */
const CAMERA_DISTANCE_FACTOR = 3.8;

/** Множитель полуразмера видимой области ортографической камеры от масштаба сцены. */
const CAMERA_ORTHO_HALF_SIZE_FACTOR = 1.65;

/** Минимально допустимая длина вектора при нормировке к единичной длине. */
const MIN_VECTOR_NORM = 1e-12;

/** Направление луча из центра сцены к камере в изометрическом пресете (`Z-up`). */
const ISOMETRIC_CAMERA_RAW_DIRECTION: Vec3 = [1.35, 1.15, 0.95];

/** Коэффициент линейного смешивания базового цвета с акцентом для активной грани. */
const DIRECT_HIGHLIGHT_LERP_ALPHA = 0.55;

/** Коэффициент линейного смешивания базового цвета с белым для эквивалентных граней формы. */
const EQUIVALENT_FORM_LERP_ALPHA = 0.32;

/** Акцентный цвет прямой подсветки выбранной/наведённой грани (`#fde047`, линейное пространство). */
const DIRECT_HIGHLIGHT_ACCENT_COLOR = new Color('#fde047');

/** Белый цвет мягкой подсветки симметрийно-эквивалентной простой формы (`#ffffff`). */
const EQUIVALENT_FORM_WHITE_COLOR = new Color('#ffffff');

/** Метаданные трёх кристаллографических базисных осей в порядке столбцов `lattice.directMatrix`. */
const CRYSTALLOGRAPHIC_AXIS_CHANNELS: readonly {
  readonly col: 0 | 1 | 2;
  readonly axis: 'a' | 'b' | 'c';
  readonly color: string;
}[] = [
  { col: 0, axis: 'a', color: '#ef4444' },
  { col: 1, axis: 'b', color: '#22c55e' },
  { col: 2, axis: 'c', color: '#3b82f6' },
];

/**
 * Предвычисленные типизированные буферы геометрии кристалла для прямой загрузки
 * в `THREE.BufferGeometry` и `THREE.LineSegments` (система координат `Z-up`, `1:1` с `src/core/`).
 */
export interface CrystalGeometryBuffers {
  /** Координаты вершин треугольников (`triangleCount * 9` чисел, неиндексированный обход CCW снаружи). */
  readonly positions: Float32Array;
  /** Плоская внешняя нормаль `face.normal`, повторенная для 3 вершин каждого треугольника (`triangleCount * 9` чисел). */
  readonly normals: Float32Array;
  /** Суммарное число треугольников по всем граням многогранника. */
  readonly triangleCount: number;
  /** Таблица соответствия `triangleIndex -> face.faceIndex` для `THREE.Raycaster`. */
  readonly triangleToFaceIndex: Int32Array;
  /** Таблица соответствия `triangleIndex -> pole.poleIndex` (`-1`, если полюс не сопоставлен). */
  readonly triangleToPoleIndex: Int32Array;
  /** Отрезки всех уникальных рёбер `mesh.edges` (`mesh.edges.length * 6` чисел для `LineSegments`). */
  readonly edgePositions: Float32Array;
  /** Отрезки внешних нормалей из центроидов граней (`mesh.faces.length * 6` чисел для `showFaceNormals`). */
  readonly normalPositions: Float32Array;
}

/** Геометрическое и цветовое описание одной кристаллографической базисной оси (`a`, `b` или `c`). */
export interface CrystallographicAxisSpec {
  /** Обозначение кристаллографической оси. */
  readonly axis: 'a' | 'b' | 'c';
  /** HEX-цвет линии и подписи оси (`#ef4444` для `a`, `#22c55e` для `b`, `#3b82f6` для `c`). */
  readonly color: string;
  /** Единичный декартов вектор направления оси из соответствующего столбца `lattice.directMatrix`. */
  readonly direction: Vec3;
  /** Начальная точка отрицательного хвоста оси (`-0.3 * axisLength * direction`). */
  readonly start: Vec3;
  /** Конечная положительная точка оси (`+axisLength * direction`). */
  readonly end: Vec3;
  /** Декартова позиция 3D-подписи оси (`+1.14 * axisLength * direction`). */
  readonly labelPosition: Vec3;
}

/** Параметры установки виртуальной камеры Three.js для предустановленного ракурса. */
export interface CameraPresetPose {
  /** Декартова позиция камеры в правой системе координат `Z-up`. */
  readonly position: Vec3;
  /** Точка фокусировки камеры (`[0, 0, 0]`). */
  readonly target: Vec3;
  /** Вектор ориентации верха камеры `camera.up`. */
  readonly up: Vec3;
  /** Полуразмер видимой области ортографической камеры (`Math.max(boundingRadius, 1) * 1.65`). */
  readonly orthoHalfSize: number;
}

/** Нормализует знаковый нуль `-0` в `+0` для детерминированных векторов и сравнений. */
function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

/** Вычисляет базовый масштабный радиус сцены `Math.max(boundingRadius, 1)`. */
function resolveSceneScale(boundingRadius: number): number {
  if (!Number.isFinite(boundingRadius)) {
    throw new Error(
      `Параметр boundingRadius должен быть конечным числом, получено: ${String(boundingRadius)}.`,
    );
  }
  return Math.max(boundingRadius, 1);
}

/** Нормирует трёхмерный вектор к единичной длине без знакового нуля `-0`. */
function normalizeVec3(v: Vec3, label: string): Vec3 {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (!Number.isFinite(len) || len <= MIN_VECTOR_NORM) {
    throw new Error(
      `Невозможно нормировать вырожденный вектор ${label}: ||v|| = ${String(len)}.`,
    );
  }
  return [
    normalizeZero(v[0] / len),
    normalizeZero(v[1] / len),
    normalizeZero(v[2] / len),
  ];
}

/** Масштабирует трёхмерный вектор на скалярный множитель с очисткой `-0`. */
function scaleVec3(v: Vec3, factor: number): Vec3 {
  return [
    normalizeZero(v[0] * factor),
    normalizeZero(v[1] * factor),
    normalizeZero(v[2] * factor),
  ];
}

/** Подсчитывает суммарное число треугольников веерной триангуляции всех граней меша. */
function countMeshTriangles(mesh: CrystalMesh): number {
  let total = 0;
  for (const face of mesh.faces) {
    if (face.vertexIndices.length >= 3) {
      total += face.vertexIndices.length - 2;
    }
  }
  return total;
}

/**
 * Формирует плоские типизированные буферы треугольников, нормалей, таблиц пикинга (`Raycaster`),
 * уникальных рёбер и отрезков внешних нормалей из полиэдра Вульфа `CrystalMesh`.
 *
 * Веерная триангуляция `(v0, v_i, v_{i+1})` сохраняет внешний обход вершин против часовой
 * стрелки (CCW), обеспечивая корректный `FrontSide`-рендер и плоское затенение граней в Three.js.
 *
 * @param mesh Выпуклый 3D-многогранник кристалла `CrystalMesh` из математического ядра.
 * @param poles Массив полюсов гномостереографической проекции `StereoPole` для связки `3D ↔ 2D`.
 * @returns Структура типизированных буферов `CrystalGeometryBuffers`.
 */
export function buildCrystalGeometryBuffers(
  mesh: CrystalMesh,
  poles: readonly StereoPole[],
): CrystalGeometryBuffers {
  if (mesh.faces.length === 0) {
    return {
      positions: new Float32Array(0),
      normals: new Float32Array(0),
      triangleCount: 0,
      triangleToFaceIndex: new Int32Array(0),
      triangleToPoleIndex: new Int32Array(0),
      edgePositions: new Float32Array(0),
      normalPositions: new Float32Array(0),
    };
  }

  const faceToPoleIndex = new Map<number, number>();
  for (const pole of poles) {
    if (pole.faceIndex !== null && !faceToPoleIndex.has(pole.faceIndex)) {
      faceToPoleIndex.set(pole.faceIndex, pole.poleIndex);
    }
  }

  const triangleCount = countMeshTriangles(mesh);
  const positions = new Float32Array(triangleCount * 9);
  const normals = new Float32Array(triangleCount * 9);
  const triangleToFaceIndex = new Int32Array(triangleCount);
  const triangleToPoleIndex = new Int32Array(triangleCount);
  const edgePositions = new Float32Array(mesh.edges.length * 6);
  const normalPositions = new Float32Array(mesh.faces.length * 6);

  const normalLength =
    FACE_NORMAL_LENGTH_FACTOR * resolveSceneScale(mesh.boundingRadius);

  let triIdx = 0;
  for (let fIdx = 0; fIdx < mesh.faces.length; fIdx += 1) {
    const face = mesh.faces[fIdx];
    const [nx, ny, nz] = face.normal;
    const [cx, cy, cz] = face.centroid;

    const nOffset = fIdx * 6;
    normalPositions[nOffset] = cx;
    normalPositions[nOffset + 1] = cy;
    normalPositions[nOffset + 2] = cz;
    normalPositions[nOffset + 3] = cx + normalLength * nx;
    normalPositions[nOffset + 4] = cy + normalLength * ny;
    normalPositions[nOffset + 5] = cz + normalLength * nz;

    const vIdxs = face.vertexIndices;
    const m = vIdxs.length;
    if (m < 3) {
      continue;
    }

    const poleIndex = faceToPoleIndex.get(face.faceIndex) ?? -1;
    const v0 = mesh.vertices[vIdxs[0]];

    for (let i = 1; i < m - 1; i += 1) {
      const vi = mesh.vertices[vIdxs[i]];
      const viNext = mesh.vertices[vIdxs[i + 1]];
      const posOffset = triIdx * 9;

      positions[posOffset] = v0[0];
      positions[posOffset + 1] = v0[1];
      positions[posOffset + 2] = v0[2];
      positions[posOffset + 3] = vi[0];
      positions[posOffset + 4] = vi[1];
      positions[posOffset + 5] = vi[2];
      positions[posOffset + 6] = viNext[0];
      positions[posOffset + 7] = viNext[1];
      positions[posOffset + 8] = viNext[2];

      normals[posOffset] = nx;
      normals[posOffset + 1] = ny;
      normals[posOffset + 2] = nz;
      normals[posOffset + 3] = nx;
      normals[posOffset + 4] = ny;
      normals[posOffset + 5] = nz;
      normals[posOffset + 6] = nx;
      normals[posOffset + 7] = ny;
      normals[posOffset + 8] = nz;

      triangleToFaceIndex[triIdx] = face.faceIndex;
      triangleToPoleIndex[triIdx] = poleIndex;
      triIdx += 1;
    }
  }

  for (let eIdx = 0; eIdx < mesh.edges.length; eIdx += 1) {
    const [idx0, idx1] = mesh.edges[eIdx];
    const p0 = mesh.vertices[idx0];
    const p1 = mesh.vertices[idx1];
    const eOffset = eIdx * 6;

    edgePositions[eOffset] = p0[0];
    edgePositions[eOffset + 1] = p0[1];
    edgePositions[eOffset + 2] = p0[2];
    edgePositions[eOffset + 3] = p1[0];
    edgePositions[eOffset + 4] = p1[1];
    edgePositions[eOffset + 5] = p1[2];
  }

  return {
    positions,
    normals,
    triangleCount,
    triangleToFaceIndex,
    triangleToPoleIndex,
    edgePositions,
    normalPositions,
  };
}

/**
 * Генерирует вершинный буфер линейных RGB-цветов (`triangleCount * 9` чисел) для мгновенной
 * интерактивной подсветки активной грани и симметрийно-эквивалентной простой формы без пересборки меша.
 *
 * Приоритет активного полюса: `highlight.hoveredPoleIndex ?? highlight.selectedPoleIndex`.
 * Прямо выделенная грань подсвечивается тёплым акцентом `#fde047` (`alpha = 0.55`), остальные грани
 * той же простой формы (если `highlightEquivalentForm !== false`) — мягким осветлением (`alpha = 0.32`).
 *
 * @param mesh Выпуклый 3D-многогранник кристалла `CrystalMesh`.
 * @param poles Массив полюсов стереопроекции `StereoPole`.
 * @param highlight Текущее состояние наведения и выбора `ViewerHighlightState`.
 * @param highlightEquivalentForm Подсвечивать ли эквивалентные грани активной простой формы (по умолчанию `true`).
 * @returns Буфер атрибута `color` (`Float32Array` длины `triangleCount * 9`).
 */
export function buildFaceColorBuffer(
  mesh: CrystalMesh,
  poles: readonly StereoPole[],
  highlight: ViewerHighlightState,
  highlightEquivalentForm?: boolean,
): Float32Array {
  if (mesh.faces.length === 0) {
    return new Float32Array(0);
  }

  const triangleCount = countMeshTriangles(mesh);
  if (triangleCount === 0) {
    return new Float32Array(0);
  }

  const colors = new Float32Array(triangleCount * 9);
  const activePoleIndex =
    highlight.hoveredPoleIndex ?? highlight.selectedPoleIndex;
  const activePole: StereoPole | undefined =
    activePoleIndex !== null &&
    activePoleIndex >= 0 &&
    activePoleIndex < poles.length
      ? poles[activePoleIndex]
      : undefined;
  const shouldHighlightEquivalent = highlightEquivalentForm !== false;

  let triIdx = 0;
  for (const face of mesh.faces) {
    const m = face.vertexIndices.length;
    if (m < 3) {
      continue;
    }

    const faceColor = new Color(face.color);
    if (activePole !== undefined && activePole.faceIndex === face.faceIndex) {
      faceColor.lerp(
        DIRECT_HIGHLIGHT_ACCENT_COLOR,
        DIRECT_HIGHLIGHT_LERP_ALPHA,
      );
    } else if (
      shouldHighlightEquivalent &&
      activePole !== undefined &&
      face.formId === activePole.formId
    ) {
      faceColor.lerp(
        EQUIVALENT_FORM_WHITE_COLOR,
        EQUIVALENT_FORM_LERP_ALPHA,
      );
    }

    const { r, g, b } = faceColor;
    for (let i = 1; i < m - 1; i += 1) {
      const offset = triIdx * 9;
      colors[offset] = r;
      colors[offset + 1] = g;
      colors[offset + 2] = b;
      colors[offset + 3] = r;
      colors[offset + 4] = g;
      colors[offset + 5] = b;
      colors[offset + 6] = r;
      colors[offset + 7] = g;
      colors[offset + 8] = b;
      triIdx += 1;
    }
  }

  return colors;
}

/**
 * Строит буфер отрезков замкнутого контура рёбер выделенной грани (`m * 6` чисел для `LineSegments`),
 * смещённый наружу вдоль `face.normal` для полного устранения z-fighting поверх полигона грани.
 *
 * @param mesh Выпуклый 3D-многогранник кристалла `CrystalMesh`.
 * @param faceIndex Индекс выделенной грани в `mesh.faces` (`null` при отсутствии выделения).
 * @returns Типизированный массив координат отрезков контура (`Float32Array(0)`, если грань не выбрана).
 */
export function buildFaceOutlinePositions(
  mesh: CrystalMesh,
  faceIndex: number | null,
): Float32Array {
  if (
    faceIndex === null ||
    !Number.isInteger(faceIndex) ||
    faceIndex < 0 ||
    faceIndex >= mesh.faces.length
  ) {
    return new Float32Array(0);
  }

  const face = mesh.faces[faceIndex];
  const vIdxs = face.vertexIndices;
  const m = vIdxs.length;
  if (m < 3) {
    return new Float32Array(0);
  }

  const offset =
    resolveSceneScale(mesh.boundingRadius) * FACE_OUTLINE_OFFSET_FACTOR;
  const dx = face.normal[0] * offset;
  const dy = face.normal[1] * offset;
  const dz = face.normal[2] * offset;

  const positions = new Float32Array(m * 6);
  for (let i = 0; i < m; i += 1) {
    const p0 = mesh.vertices[vIdxs[i]];
    const p1 = mesh.vertices[vIdxs[(i + 1) % m]];
    const base = i * 6;

    positions[base] = p0[0] + dx;
    positions[base + 1] = p0[1] + dy;
    positions[base + 2] = p0[2] + dz;
    positions[base + 3] = p1[0] + dx;
    positions[base + 4] = p1[1] + dy;
    positions[base + 5] = p1[2] + dz;
  }

  return positions;
}

/**
 * Формирует спецификации трёх кристаллографических базисных осей `a`, `b`, `c` для 3D-сцены
 * строго по столбцам матрицы ортогонализации `lattice.directMatrix` из математического ядра.
 *
 * @param lattice Предвычисленные метрические данные элементарной ячейки `LatticeData`.
 * @param boundingRadius Радиус описанной сферы многогранника (`mesh.boundingRadius`).
 * @returns Неизменяемый массив из трёх спецификаций `CrystallographicAxisSpec` в порядке `['a', 'b', 'c']`.
 */
export function buildCrystallographicAxes(
  lattice: LatticeData,
  boundingRadius: number,
): readonly CrystallographicAxisSpec[] {
  const axisLength = resolveSceneScale(boundingRadius) * AXIS_LENGTH_FACTOR;
  const m = lattice.directMatrix;

  return CRYSTALLOGRAPHIC_AXIS_CHANNELS.map(
    ({ col, axis, color }): CrystallographicAxisSpec => {
      const rawColumn: Vec3 = [m[0][col], m[1][col], m[2][col]];
      const direction = normalizeVec3(
        rawColumn,
        `кристаллографической оси "${axis}"`,
      );
      return {
        axis,
        color,
        direction,
        start: scaleVec3(direction, AXIS_NEGATIVE_TAIL_FACTOR * axisLength),
        end: scaleVec3(direction, axisLength),
        labelPosition: scaleVec3(
          direction,
          AXIS_LABEL_POSITION_FACTOR * axisLength,
        ),
      };
    },
  );
}

/**
 * Вычисляет позицию, точку фокусировки, вектор `up` и ортографический полуразмер камеры
 * для стандартных кристаллографических ракурсов в правой системе координат `Z-up`.
 *
 * Ракурс `'top-z'` (`up = [-1, 0, 0]`) в точности воспроизводит установку гномостереографической
 * проекции ядра: ось `+Z` направлена на зрителя, `+X` — вниз экрана, `+Y` — вправо экрана.
 *
 * @param preset Идентификатор предустановленного ракурса `CameraPresetView`.
 * @param boundingRadius Радиус описанной сферы кристалла (`mesh.boundingRadius`).
 * @returns Параметры позы камеры `CameraPresetPose`.
 */
export function computeCameraPresetPose(
  preset: CameraPresetView,
  boundingRadius: number,
): CameraPresetPose {
  const scale = resolveSceneScale(boundingRadius);
  const dist = normalizeZero(scale * CAMERA_DISTANCE_FACTOR);
  const orthoHalfSize = normalizeZero(scale * CAMERA_ORTHO_HALF_SIZE_FACTOR);
  const target: Vec3 = [0, 0, 0];

  switch (preset) {
    case 'isometric': {
      const isoDir = normalizeVec3(
        ISOMETRIC_CAMERA_RAW_DIRECTION,
        'изометрического ракурса камеры',
      );
      return {
        position: scaleVec3(isoDir, dist),
        target,
        up: [0, 0, 1],
        orthoHalfSize,
      };
    }
    case 'top-z':
      return {
        position: [0, 0, dist],
        target,
        up: [-1, 0, 0],
        orthoHalfSize,
      };
    case 'front-x':
      return {
        position: [dist, 0, 0],
        target,
        up: [0, 0, 1],
        orthoHalfSize,
      };
    case 'side-y':
      return {
        position: [0, dist, 0],
        target,
        up: [0, 0, 1],
        orthoHalfSize,
      };
  }
}