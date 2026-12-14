import { buildLattice, computePlane, reduceMillerIndices } from './lattice';
import { buildStereoProjection } from './projection';
import { resolveSymmetry } from './spaceGroups';
import { checkCellCompatibility, generateMillerOrbit } from './symmetry';
import type {
  CrystalDiagnostics,
  CrystalInput,
  CrystalMesh,
  CrystalOutput,
  HalfSpacePlane,
  LatticeData,
  MillerIndices,
  PointGroupData,
  SimpleFormInput,
  Vec3,
} from './types';
import { buildWulffMesh, expandFormsToPlanes } from './wulff';

/** Максимальное число жадных итераций при автоподборе закрывающих простых форм. */
const MAX_CLOSING_STEPS = 6;

/** Минимальная проекция нормали кандидата на открытое направление (`n · d > 0.1`). */
const MIN_OPEN_DIRECTION_PROJECTION = 0.1;

/** Допуск равенства суммарного покрытия открытых направлений при выборе кандидата по приоритету пула. */
const COVERAGE_TIE_EPS = 1e-6;

/** Технический цвет пробных полупространств при проверке замыкания многогранника. */
const PROBE_PLANE_COLOR = '#94a3b8';

/**
 * Приоритетный пул простейших кристаллографически естественных кандидатов `{hkl}`
 * (пинакоиды, моноэдры, призмы, диэдры, пирамиды, дипирамиды, тетраэдры и октаэдры).
 */
const CLOSING_CANDIDATE_POOL: readonly MillerIndices[] = [
  [0, 0, 1],
  [0, 0, -1],
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [1, 1, 0],
  [-1, -1, 0],
  [1, 0, 1],
  [-1, 0, -1],
  [0, 1, 1],
  [0, -1, -1],
  [1, 1, 1],
  [-1, -1, -1],
];

/** Предвычисленный кандидат закрывающей простой формы с орбитой и полупространствами. */
interface ClosingCandidate {
  readonly seed: MillerIndices;
  readonly orbitKeys: readonly string[];
  readonly planes: readonly HalfSpacePlane[];
}

/** Вычисляет скалярное произведение двух 3D-векторов (`a · b`). */
function dotVec3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** Формирует строковый ключ тройки примитивных индексов Миллера `h,k,l`. */
function formatHklKey(hkl: MillerIndices): string {
  return `${hkl[0]},${hkl[1]},${hkl[2]}`;
}

/** Форматирует индексы простой формы `{h, k, l}` для диагностических сообщений. */
function formatFormSymbol(hkl: MillerIndices): string {
  return `{${hkl[0]}, ${hkl[1]}, ${hkl[2]}}`;
}

/** Проверяет непустоту и уникальность `form.id.trim()` среди всех входных простых форм. */
function validateUniqueFormIds(forms: readonly SimpleFormInput[]): void {
  const seenTrimmedIds = new Set<string>();
  for (let idx = 0; idx < forms.length; idx += 1) {
    const rawId = forms[idx].id;
    if (typeof rawId !== 'string' || rawId.trim().length === 0) {
      throw new Error(
        `Простая форма #${idx} имеет пустой идентификатор (id).`,
      );
    }
    const trimmedId = rawId.trim();
    if (seenTrimmedIds.has(trimmedId)) {
      throw new Error(
        `Дублирующийся идентификатор простой формы "${trimmedId}": каждая форма в списке должна иметь уникальный id.`,
      );
    }
    seenTrimmedIds.add(trimmedId);
  }
}

/** Проверяет, имеет ли кандидат хотя бы одну грань с проекцией `> 0.1` на открытые направления меша. */
function hasPositiveOpenProjection(
  candidatePlanes: readonly HalfSpacePlane[],
  openDirections: readonly Vec3[],
): boolean {
  for (const openDir of openDirections) {
    for (const plane of candidatePlanes) {
      if (dotVec3(plane.normal, openDir) > MIN_OPEN_DIRECTION_PROJECTION) {
        return true;
      }
    }
  }
  return false;
}

/** Вычисляет суммарное покрытие текущих открытых направлений гранями кандидата. */
function computeOpenDirectionsCoverage(
  candidatePlanes: readonly HalfSpacePlane[],
  openDirections: readonly Vec3[],
): number {
  let totalCoverage = 0;
  for (const openDir of openDirections) {
    let maxProjection = 0;
    for (const plane of candidatePlanes) {
      const projection = dotVec3(plane.normal, openDir);
      if (projection > maxProjection) {
        maxProjection = projection;
      }
    }
    totalCoverage += maxProjection;
  }
  return totalCoverage;
}

/**
 * Подбирает минимальный набор простых кристаллографических форм `{hkl}`, добавление которых
 * гарантированно замыкает открытый многогранник кристалла (для функции «Закрыть в 1 клик»).
 *
 * Кандидаты из приоритетного пула дедуплицируются по симметрийной орбите `generateMillerOrbit`
 * в текущей точечной группе (например, в `mmm` эквивалентные `[0, 0, 1]` и `[0, 0, -1]` сливаются,
 * тогда как в полярной `3m` проверяются раздельно). На каждом шаге алгоритма сперва ищется форма,
 * полностью замыкающая кристалл за 1 шаг (`buildWulffMesh(...).isClosed === true`), а при её
 * отсутствии жадно выбирается форма с максимальным покрытием `openDirections`.
 *
 * @param lattice Предвычисленные метрические данные элементарной ячейки `LatticeData`.
 * @param pointGroup Данные активной точечной группы симметрии `PointGroupData`.
 * @param mesh Построенный 3D-многогранник Вульфа `CrystalMesh`.
 * @param planes Текущий набор активных полупространств `HalfSpacePlane`.
 * @returns Массив рекомендованных простых форм `MillerIndices` (`[]`, если кристалл уже замкнут или пуст).
 */
export function suggestClosingForms(
  lattice: LatticeData,
  pointGroup: PointGroupData,
  mesh: CrystalMesh,
  planes: readonly HalfSpacePlane[],
): readonly MillerIndices[] {
  if (mesh.isClosed || planes.length === 0 || mesh.openDirections.length === 0) {
    return [];
  }

  let refDistance = 0;
  const presentHklKeys = new Set<string>();

  for (const plane of planes) {
    if (!Number.isFinite(plane.distance) || plane.distance <= 0) {
      throw new Error(
        `Центральное расстояние плоскости (${plane.hkl.join(', ')}) должно быть конечным положительным числом (D > 0), получено: ${String(plane.distance)}.`,
      );
    }
    if (plane.distance > refDistance) {
      refDistance = plane.distance;
    }
    const primitiveHkl = reduceMillerIndices(plane.hkl);
    presentHklKeys.add(formatHklKey(primitiveHkl));
  }

  // Дедупликация пула кандидатов по примитивной симметрийной орбите в данной точечной группе
  const candidates: ClosingCandidate[] = [];
  const seenOrbitSignatures = new Set<string>();

  for (let idx = 0; idx < CLOSING_CANDIDATE_POOL.length; idx += 1) {
    const seed = CLOSING_CANDIDATE_POOL[idx];
    const orbit = generateMillerOrbit(pointGroup, seed, { reduce: true });
    const orbitKeys = orbit.map(formatHklKey);
    const orbitSignature = orbitKeys.join(';');

    if (seenOrbitSignatures.has(orbitSignature)) {
      continue;
    }
    seenOrbitSignatures.add(orbitSignature);

    const formId = `__closing_cand_${idx}__`;
    const candPlanes: HalfSpacePlane[] = orbit.map((faceHkl) => {
      const geom = computePlane(lattice, faceHkl);
      return {
        formId,
        hkl: geom.hkl,
        normal: geom.normal,
        distance: refDistance,
        color: PROBE_PLANE_COLOR,
      };
    });

    candidates.push({
      seed,
      orbitKeys,
      planes: candPlanes,
    });
  }

  const suggested: MillerIndices[] = [];
  const workingPlanes: HalfSpacePlane[] = [...planes];
  let currentMesh = mesh;

  while (
    !currentMesh.isClosed &&
    currentMesh.openDirections.length > 0 &&
    suggested.length < MAX_CLOSING_STEPS
  ) {
    const eligibleCandidates = candidates.filter(
      (cand) =>
        !cand.orbitKeys.every((key) => presentHklKeys.has(key)) &&
        hasPositiveOpenProjection(cand.planes, currentMesh.openDirections),
    );

    if (eligibleCandidates.length === 0) {
      break;
    }

    // 1. Приоритетная проверка: способен ли один кандидат полностью замкнуть кристалл за 1 шаг
    let singleStepWinner: ClosingCandidate | null = null;
    for (const cand of eligibleCandidates) {
      const probeMesh = buildWulffMesh([...workingPlanes, ...cand.planes]);
      if (probeMesh.isClosed) {
        singleStepWinner = cand;
        break;
      }
    }

    if (singleStepWinner !== null) {
      suggested.push(singleStepWinner.seed);
      break;
    }

    // 2. Жадный выбор кандидата с максимальным суммарным покрытием открытых направлений
    let bestCandidate: ClosingCandidate | null = null;
    let bestCoverage = 0;

    for (const cand of eligibleCandidates) {
      const coverage = computeOpenDirectionsCoverage(
        cand.planes,
        currentMesh.openDirections,
      );
      if (coverage > bestCoverage + COVERAGE_TIE_EPS) {
        bestCoverage = coverage;
        bestCandidate = cand;
      }
    }

    if (bestCandidate === null || bestCoverage <= 0) {
      break;
    }

    suggested.push(bestCandidate.seed);
    workingPlanes.push(...bestCandidate.planes);
    for (const key of bestCandidate.orbitKeys) {
      presentHklKeys.add(key);
    }
    currentMesh = buildWulffMesh(workingPlanes);
  }

  return suggested;
}

/** Формирует сводную структуру диагностики `CrystalDiagnostics` на русском языке. */
function buildCrystalDiagnostics(
  forms: readonly SimpleFormInput[],
  visibleForms: readonly SimpleFormInput[],
  cellWarnings: readonly string[],
  mesh: CrystalMesh,
  suggestedClosingForms: readonly MillerIndices[],
): CrystalDiagnostics {
  const warnings: string[] = [...cellWarnings];

  if (visibleForms.length === 0) {
    if (forms.length === 0) {
      warnings.push('Не задано ни одной простой формы кристалла.');
    } else {
      warnings.push(
        'Все простые формы скрыты (visible: false): нет активных граней для построения кристалла.',
      );
    }
  } else if (!mesh.isClosed) {
    if (suggestedClosingForms.length > 0) {
      const suggestedList = suggestedClosingForms
        .map(formatFormSymbol)
        .join(', ');
      warnings.push(
        `Кристалл не замкнут (открытая комбинация форм). Рекомендуемые закрывающие формы: ${suggestedList}.`,
      );
    } else {
      warnings.push('Кристалл не замкнут (открытая комбинация форм).');
    }
  }

  const formById = new Map<string, SimpleFormInput>();
  for (const form of visibleForms) {
    formById.set(form.id, form);
  }

  for (const degenerateId of mesh.degenerateFormIds) {
    const form = formById.get(degenerateId);
    const hklLabel = form !== undefined ? ` ${formatFormSymbol(form.hkl)}` : '';
    warnings.push(
      `Простая форма "${degenerateId}"${hklLabel} полностью поглощена другими гранями и не выходит на поверхность кристалла.`,
    );
  }

  return {
    isClosed: mesh.isClosed,
    cellWarnings,
    degenerateFormIds: mesh.degenerateFormIds,
    suggestedClosingForms,
    warnings,
  };
}

/**
 * Единая публичная точка входа математического ядра MendeleevCrystal.
 *
 * Выполняет полный конвейер расчёта кристалла: построение метрики решётки, распознавание
 * точечной или пространственной группы ITA (все 32 класса и 230 групп), проверку совместимости
 * параметров ячейки с сингонией, генерацию полупространств простых форм, усечение полиэдра Вульфа,
 * расчёт гномостереографической проекции и автоподбор закрывающих простых форм.
 *
 * @param input Сериализуемое описание ячейки, симметрии и списка простых форм `CrystalInput`.
 * @returns Полный результат расчёта `CrystalOutput` для 3D-сцены, 2D-стереограммы и панели диагностики.
 * @throws {Error} При невалидной ячейке, неизвестной группе симметрии, некорректных формах или дублирующихся `form.id`.
 */
export function buildCrystal(input: CrystalInput): CrystalOutput {
  validateUniqueFormIds(input.forms);

  const lattice = buildLattice(input.cell);
  const symmetry = resolveSymmetry(input.symmetry, input.setting);
  const cellWarnings = checkCellCompatibility(
    input.cell,
    symmetry.pointGroup.system,
    symmetry.pointGroup.setting,
  );

  const planes = expandFormsToPlanes(lattice, symmetry.pointGroup, input.forms);
  const visibleForms = input.forms.filter((form) => form.visible);
  const visibleFormIds = visibleForms.map((form) => form.id);

  const mesh = buildWulffMesh(planes, { declaredFormIds: visibleFormIds });
  const projection = buildStereoProjection(
    lattice,
    symmetry.pointGroup,
    planes,
    mesh,
  );
  const suggestedClosingForms = suggestClosingForms(
    lattice,
    symmetry.pointGroup,
    mesh,
    planes,
  );

  const diagnostics = buildCrystalDiagnostics(
    input.forms,
    visibleForms,
    cellWarnings,
    mesh,
    suggestedClosingForms,
  );

  return {
    lattice,
    symmetry,
    mesh,
    projection,
    diagnostics,
  };
}