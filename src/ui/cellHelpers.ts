import {
  POINT_GROUP_LIST,
  getCellConstraints,
  getPointGroup,
  validateUnitCell,
} from '../core/index';
import type {
  CrystalSystem,
  PointGroupSymbol,
  SymmetrySetting,
  UnitCellParams,
} from '../core/index';

/** Ключ одного из шести параметров элементарной ячейки (`a, b, c` в Å; `alpha, beta, gamma` в °). */
export type UnitCellParamKey = 'a' | 'b' | 'c' | 'alpha' | 'beta' | 'gamma';

/** Допуск определения прямого угла `90°` при переключении моноклинной установки `unique_b ↔ unique_c`. */
const RIGHT_ANGLE_EPS = 1e-6;

/** Упорядоченный канонический перечень всех 7 кристаллографических сингоний. */
const CRYSTAL_SYSTEM_ORDER: readonly CrystalSystem[] = [
  'triclinic',
  'monoclinic',
  'orthorhombic',
  'tetragonal',
  'trigonal',
  'hexagonal',
  'cubic',
];

/** Русские названия всех 7 кристаллографических сингоний. */
export const CRYSTAL_SYSTEM_LABELS_RU: Readonly<Record<CrystalSystem, string>> =
  {
    triclinic: 'триклинная',
    monoclinic: 'моноклинная',
    orthorhombic: 'ромбическая',
    tetragonal: 'тетрагональная',
    trigonal: 'тригональная',
    hexagonal: 'гексагональная',
    cubic: 'кубическая',
  };

/** Возвращает строку с заглавной первой буквой для заголовков `<optgroup>`. */
function capitalizeRu(label: string): string {
  return label.length > 0 ? `${label[0].toUpperCase()}${label.slice(1)}` : label;
}

/**
 * Группировка всех 32 кристаллографических точечных групп из `POINT_GROUP_LIST`
 * по 7 сингониям для построения структурированного `<select>` с `<optgroup>`.
 */
export const POINT_GROUPS_BY_SYSTEM: readonly {
  readonly system: CrystalSystem;
  readonly label: string;
  readonly groups: readonly PointGroupSymbol[];
}[] = CRYSTAL_SYSTEM_ORDER.map((system) => ({
  system,
  label: capitalizeRu(CRYSTAL_SYSTEM_LABELS_RU[system]),
  groups: POINT_GROUP_LIST.filter(
    (symbol) => getPointGroup(symbol).system === system,
  ),
}));

/** Проверяет, относится ли ключ параметра ячейки к линейным длинам рёбер (`a, b, c`). */
function isLengthParamKey(key: UnitCellParamKey): key is 'a' | 'b' | 'c' {
  return key === 'a' || key === 'b' || key === 'c';
}

/**
 * Приводит параметры элементарной ячейки в строгое соответствие симметрийным
 * ограничениям заданной сингонии и установки из `getCellConstraints`.
 *
 * При переключении моноклинных установок `unique_b ↔ unique_c` автоматически
 * переносит непрямой моноклинный угол между `beta` и `gamma`, сохраняя геометрию ячейки.
 *
 * @param cell Исходные параметры элементарной ячейки.
 * @param system Целевая кристаллографическая сингония.
 * @param setting Опциональная кристаллографическая установка.
 * @returns Новый объект `UnitCellParams`, удовлетворяющий ограничениям симметрии.
 */
export function enforceCellConstraints(
  cell: UnitCellParams,
  system: CrystalSystem,
  setting?: SymmetrySetting,
): UnitCellParams {
  const constraints = getCellConstraints(system, setting);
  const next: {
    a: number;
    b: number;
    c: number;
    alpha: number;
    beta: number;
    gamma: number;
  } = {
    a: cell.a,
    b: cell.b,
    c: cell.c,
    alpha: cell.alpha,
    beta: cell.beta,
    gamma: cell.gamma,
  };

  // Перенос непрямого угла при смене уникальной оси моноклинной сингонии (unique_b ↔ unique_c)
  if (system === 'monoclinic') {
    if (
      constraints.setting === 'unique_c' &&
      Math.abs(cell.gamma - 90) < RIGHT_ANGLE_EPS &&
      Math.abs(cell.beta - 90) >= RIGHT_ANGLE_EPS
    ) {
      next.gamma = cell.beta;
    } else if (
      constraints.setting === 'unique_b' &&
      Math.abs(cell.beta - 90) < RIGHT_ANGLE_EPS &&
      Math.abs(cell.gamma - 90) >= RIGHT_ANGLE_EPS
    ) {
      next.beta = cell.gamma;
    }
  }

  // Фиксация обязательных углов ячейки
  if (constraints.fixedAngles.alpha !== undefined) {
    next.alpha = constraints.fixedAngles.alpha;
  }
  if (constraints.fixedAngles.beta !== undefined) {
    next.beta = constraints.fixedAngles.beta;
  }
  if (constraints.fixedAngles.gamma !== undefined) {
    next.gamma = constraints.fixedAngles.gamma;
  }

  // Синхронизация зависимых рёбер с ведущим ребром каждой группы равенств
  for (const group of constraints.equalLengths) {
    if (group.length >= 2) {
      const leaderValue = next[group[0]];
      for (let i = 1; i < group.length; i += 1) {
        next[group[i]] = leaderValue;
      }
    }
  }

  return next;
}

/**
 * Безопасно обновляет один параметр элементарной ячейки с опциональной
 * автосинхронизацией симметрийных ограничений и проверкой физической реализуемости.
 *
 * При некорректном значении (`NaN`, `<= 0`, для углов `>= 180°`) или физически
 * невозможной тройке углов (`S <= 1e-12` в `validateUnitCell`) возвращает исходную `cell`.
 *
 * @param cell Текущие параметры элементарной ячейки.
 * @param key Редактируемый параметр (`a | b | c | alpha | beta | gamma`).
 * @param value Новое числовое значение (в Å для длин, в градусах для углов).
 * @param system Активная кристаллографическая сингония.
 * @param setting Активная кристаллографическая установка (или `undefined`).
 * @param lockConstraints Включена ли автофиксация симметрийных ограничений ячейки.
 * @returns Обновлённый валидный `UnitCellParams` либо исходный `cell` при ошибке.
 */
export function updateUnitCellParam(
  cell: UnitCellParams,
  key: UnitCellParamKey,
  value: number,
  system: CrystalSystem,
  setting: SymmetrySetting | undefined,
  lockConstraints: boolean,
): UnitCellParams {
  if (!Number.isFinite(value)) {
    return cell;
  }
  if (isLengthParamKey(key)) {
    if (value <= 0) {
      return cell;
    }
  } else if (value <= 0 || value >= 180) {
    return cell;
  }

  const next: {
    a: number;
    b: number;
    c: number;
    alpha: number;
    beta: number;
    gamma: number;
  } = {
    a: cell.a,
    b: cell.b,
    c: cell.c,
    alpha: cell.alpha,
    beta: cell.beta,
    gamma: cell.gamma,
  };
  next[key] = value;

  if (lockConstraints) {
    const constraints = getCellConstraints(system, setting);
    if (isLengthParamKey(key)) {
      for (const group of constraints.equalLengths) {
        if (group.includes(key)) {
          for (const axis of group) {
            next[axis] = value;
          }
        }
      }
    }
    if (constraints.fixedAngles.alpha !== undefined) {
      next.alpha = constraints.fixedAngles.alpha;
    }
    if (constraints.fixedAngles.beta !== undefined) {
      next.beta = constraints.fixedAngles.beta;
    }
    if (constraints.fixedAngles.gamma !== undefined) {
      next.gamma = constraints.fixedAngles.gamma;
    }
  }

  try {
    validateUnitCell(next);
    return next;
  } catch {
    return cell;
  }
}

/**
 * Возвращает словарь компактных подсказок для параметров элементарной ячейки,
 * фиксируемых или связанных по симметрии в заданной сингонии и установке.
 *
 * @param system Активная кристаллографическая сингония.
 * @param setting Опциональная кристаллографическая установка.
 * @returns Словарь `paramKey -> текст бейджа` (например, `'= a'`, `'90°'`, `'120°'`).
 */
export function getLockedCellParamInfo(
  system: CrystalSystem,
  setting?: SymmetrySetting,
): Readonly<Partial<Record<UnitCellParamKey, string>>> {
  const constraints = getCellConstraints(system, setting);
  const info: Partial<Record<UnitCellParamKey, string>> = {};

  for (const group of constraints.equalLengths) {
    if (group.length >= 2) {
      const leader = group[0];
      for (let i = 1; i < group.length; i += 1) {
        info[group[i]] = `= ${leader}`;
      }
    }
  }

  const angleKeys: readonly ('alpha' | 'beta' | 'gamma')[] = [
    'alpha',
    'beta',
    'gamma',
  ];
  for (const angleKey of angleKeys) {
    const fixedAngle = constraints.fixedAngles[angleKey];
    if (fixedAngle !== undefined) {
      info[angleKey] = `${fixedAngle}°`;
    }
  }

  return info;
}