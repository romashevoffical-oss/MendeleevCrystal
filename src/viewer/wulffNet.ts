import { reduceMillerIndices, toBravaisMiller } from '../core/index';
import type {
  CrystalSystem,
  GreatCircleTrace,
  MillerIndices,
} from '../core/index';

/** Коэффициент перевода градусов в радианы (`π / 180`). */
const DEG_TO_RAD = Math.PI / 180;

/** Число знаков после запятой по умолчанию при форматировании SVG-координат. */
const DEFAULT_SVG_DECIMALS = 4;

/** Максимально допустимое число знаков после запятой для `formatSvgNumber`. */
const MAX_SVG_DECIMALS = 12;

/** Шаг экваториальной сетки Вульфа по умолчанию (в градусах). */
const DEFAULT_WULFF_STEP_DEG = 10;

/** Шаг выделения опорных (главных) меридианов и параллелей сетки Вульфа (в градусах). */
const MAJOR_GRID_ANGLE_DEG = 30;

/** Комбинируемая надстрочная черта Unicode (combining overline) для отрицательных индексов Миллера. */
const COMBINING_OVERLINE = '\u0305';

/** Описание одной векторной линии экваториальной стереографической сетки Вульфа для SVG. */
export interface WulffNetLine {
  /** Уникальный стабильный идентификатор линии (для React `key` и DOM/SVG-инспекции). */
  readonly id: string;
  /** Тип линии сетки: меридиан большого круга, параллель малого круга или центральная ось `0°`. */
  readonly kind: 'meridian' | 'parallel' | 'axis';
  /** Долгота меридиана или широта параллели в градусах (`0` для центральных осевых линий). */
  readonly angleDeg: number;
  /** Признак опорной линии (`true` для осевых линий `0°` и углов, кратных `30°`). */
  readonly isMajor: boolean;
  /** Готовая строка атрибута `d` элемента `<path>` в системе координат с центром `(0, 0)`. */
  readonly pathD: string;
}

/** Проверяет, что радиус круга стереопроекции является конечным строго положительным числом. */
function assertValidRadius(radius: number): void {
  if (!Number.isFinite(radius) || radius <= 0) {
    throw new Error(
      `Радиус круга стереопроекции должен быть конечным положительным числом (R > 0), получено: ${String(radius)}.`,
    );
  }
}

/** Проверяет конечность пары 2D-координат точки следа большого круга. */
function assertFinitePoint2D(
  point: readonly [number, number],
  label: string,
): void {
  if (
    !Array.isArray(point) ||
    point.length !== 2 ||
    !Number.isFinite(point[0]) ||
    !Number.isFinite(point[1])
  ) {
    throw new Error(
      `Координаты точки "${label}" следа большого круга должны быть конечными числами.`,
    );
  }
}

/** Форматирует один целочисленный индекс Миллера с чертой `\u0305` над каждой цифрой при `idx < 0`. */
function formatSingleMillerIndex(idx: number): string {
  const digits = String(Math.abs(idx));
  if (idx >= 0) {
    return digits;
  }
  let formatted = '';
  for (const ch of digits) {
    formatted += `${ch}${COMBINING_OVERLINE}`;
  }
  return formatted;
}

/**
 * Форматирует числовое значение для SVG-атрибутов (`d`, `cx`, `cy`, `r`) с округлением,
 * удалением знакового нуля `-0` и отбрасыванием незначащих хвостовых нулей.
 *
 * Примеры: `120.0000` → `'120'`, `0.5000` → `'0.5'`, `-1e-9` → `'0'`.
 *
 * @param value Конечное числовое значение координаты или радиуса.
 * @param decimals Число знаков после запятой (`0..12`, по умолчанию `4`).
 * @returns Компактное строковое представление числа для SVG.
 * @throws {Error} Если `value` неконечно или `decimals` выходит за допустимые пределы.
 */
export function formatSvgNumber(
  value: number,
  decimals: number = DEFAULT_SVG_DECIMALS,
): string {
  if (!Number.isFinite(value)) {
    throw new Error(
      `Значение SVG-координаты должно быть конечным числом, получено: ${String(value)}.`,
    );
  }
  if (
    !Number.isInteger(decimals) ||
    decimals < 0 ||
    decimals > MAX_SVG_DECIMALS
  ) {
    throw new Error(
      `Число знаков округления SVG должно быть целым числом в диапазоне 0..${MAX_SVG_DECIMALS}, получено: ${String(decimals)}.`,
    );
  }

  const normalized = value === 0 ? 0 : value;
  const fixed = normalized.toFixed(decimals);
  const trimmed = decimals > 0 ? fixed.replace(/\.?0+$/, '') : fixed;
  return trimmed === '-0' || trimmed === '' ? '0' : trimmed;
}

/**
 * Преобразует геометрический след большого круга `GreatCircleTrace` единичного радиуса из ядра
 * в масштабированную строку SVG-пути `d` для круга проекций радиуса `R = radius` с центром `(0, 0)`.
 *
 * - `circle` → замкнутая окружность из двух полудуг `M -R 0 A R R 0 1 1 R 0 A R R 0 1 1 -R 0 Z`;
 * - `diameter` → прямой отрезок `M x1 y1 L x2 y2`;
 * - `arc` → круговая дуга `M x1 y1 A rScaled rScaled 0 0 sweepFlag x2 y2`.
 *
 * @param trace След большого круга на единичном круге проекций (`GreatCircleTrace`).
 * @param radius Радиус круга стереограммы в SVG-единицах (`R > 0`).
 * @returns Строка атрибута `d` для SVG-элемента `<path>`.
 * @throws {Error} Если `radius <= 0`, `radius` неконечен или параметры `trace` содержат неконечные числа.
 */
export function traceToSvgPath(trace: GreatCircleTrace, radius: number): string {
  assertValidRadius(radius);

  switch (trace.kind) {
    case 'circle': {
      if (
        !Number.isFinite(trace.cx) ||
        !Number.isFinite(trace.cy) ||
        !Number.isFinite(trace.radius) ||
        trace.radius <= 0
      ) {
        throw new Error(
          'След горизонтального большого круга (circle) содержит некорректные параметры.',
        );
      }
      const rScaled = radius * trace.radius;
      const posR = formatSvgNumber(rScaled);
      const negR = formatSvgNumber(-rScaled);
      return `M ${negR} 0 A ${posR} ${posR} 0 1 1 ${posR} 0 A ${posR} ${posR} 0 1 1 ${negR} 0 Z`;
    }

    case 'diameter': {
      assertFinitePoint2D(trace.start, 'start');
      assertFinitePoint2D(trace.end, 'end');
      const x1 = formatSvgNumber(trace.start[0] * radius);
      const y1 = formatSvgNumber(trace.start[1] * radius);
      const x2 = formatSvgNumber(trace.end[0] * radius);
      const y2 = formatSvgNumber(trace.end[1] * radius);
      return `M ${x1} ${y1} L ${x2} ${y2}`;
    }

    case 'arc': {
      assertFinitePoint2D(trace.start, 'start');
      assertFinitePoint2D(trace.end, 'end');
      if (
        !Number.isFinite(trace.cx) ||
        !Number.isFinite(trace.cy) ||
        !Number.isFinite(trace.radius) ||
        trace.radius <= 0
      ) {
        throw new Error(
          'След наклонного большого круга (arc) содержит некорректный радиус или центр.',
        );
      }
      const x1 = formatSvgNumber(trace.start[0] * radius);
      const y1 = formatSvgNumber(trace.start[1] * radius);
      const x2 = formatSvgNumber(trace.end[0] * radius);
      const y2 = formatSvgNumber(trace.end[1] * radius);
      const rScaled = formatSvgNumber(trace.radius * radius);
      return `M ${x1} ${y1} A ${rScaled} ${rScaled} 0 0 ${trace.sweepFlag} ${x2} ${y2}`;
    }
  }
}

/**
 * Генерирует классическую экваториальную стереографическую сетку Вульфа радиуса `R = radius`
 * с центром `(0, 0)` и вертикальной полярной осью от северного полюса `(0, -R)` к южному `(0, +R)`.
 *
 * Возвращает массив линий трёх типов:
 * 1. Центральные оси (`axis-meridian-0` и `axis-parallel-0`, `angleDeg = 0`, `isMajor = true`);
 * 2. Меридианы больших кругов для долгот `±stepDeg .. ±(90 - stepDeg)` с радиусом `R / sin(|λ|)`;
 * 3. Параллели малых кругов для широт `±stepDeg .. ±(90 - stepDeg)` с радиусом `R * tan(90° - |ψ|)`.
 *
 * @param radius Радиус внешней окружности проекций в SVG-единицах (`R > 0`).
 * @param stepDeg Угловой шаг сетки в градусах (по умолчанию `10`; требуется `0 < stepDeg < 90` и `90 % stepDeg === 0`).
 * @returns Неизменяемый массив линий сетки Вульфа `WulffNetLine`.
 * @throws {Error} Если `radius <= 0` либо `stepDeg` не является допустимым делителем `90°`.
 */
export function generateWulffNet(
  radius: number,
  stepDeg: number = DEFAULT_WULFF_STEP_DEG,
): readonly WulffNetLine[] {
  assertValidRadius(radius);

  if (
    !Number.isFinite(stepDeg) ||
    stepDeg <= 0 ||
    stepDeg >= 90 ||
    90 % stepDeg !== 0
  ) {
    throw new Error(
      `Шаг сетки Вульфа stepDeg должен лежать в интервале (0, 90) и нацело делить 90°, получено: ${String(stepDeg)}.`,
    );
  }

  const posR = formatSvgNumber(radius);
  const negR = formatSvgNumber(-radius);
  const stepsCount = Math.round(90 / stepDeg);

  const angles: number[] = [];
  for (let k = stepsCount - 1; k >= 1; k -= 1) {
    angles.push(-(k * stepDeg));
  }
  for (let k = 1; k < stepsCount; k += 1) {
    angles.push(k * stepDeg);
  }

  const lines: WulffNetLine[] = [
    {
      id: 'axis-meridian-0',
      kind: 'axis',
      angleDeg: 0,
      isMajor: true,
      pathD: `M 0 ${negR} L 0 ${posR}`,
    },
    {
      id: 'axis-parallel-0',
      kind: 'axis',
      angleDeg: 0,
      isMajor: true,
      pathD: `M ${negR} 0 L ${posR} 0`,
    },
  ];

  // Меридианы: дуги больших кругов от северного полюса (0, -R) до южного полюса (0, +R)
  for (const lambda of angles) {
    const absLambda = Math.abs(lambda);
    const rm = radius / Math.sin(absLambda * DEG_TO_RAD);
    const rmStr = formatSvgNumber(rm);
    const sweepFlag: 0 | 1 = lambda > 0 ? 1 : 0;
    const signTag = lambda > 0 ? 'plus' : 'minus';
    lines.push({
      id: `meridian-${signTag}-${formatSvgNumber(absLambda)}`,
      kind: 'meridian',
      angleDeg: lambda,
      isMajor: absLambda % MAJOR_GRID_ANGLE_DEG === 0,
      pathD: `M 0 ${negR} A ${rmStr} ${rmStr} 0 0 ${sweepFlag} 0 ${posR}`,
    });
  }

  // Параллели: дуги малых кругов между точками пересечения с внешней окружностью проекций
  for (const psi of angles) {
    const absPsi = Math.abs(psi);
    const alphaRad = (90 - absPsi) * DEG_TO_RAD;
    const xStart = -radius * Math.sin(alphaRad);
    const xEnd = radius * Math.sin(alphaRad);
    const yEdge = (psi > 0 ? -1 : 1) * radius * Math.cos(alphaRad);
    const rp = radius * Math.tan(alphaRad);

    const xStartStr = formatSvgNumber(xStart);
    const xEndStr = formatSvgNumber(xEnd);
    const yEdgeStr = formatSvgNumber(yEdge);
    const rpStr = formatSvgNumber(rp);
    const sweepFlag: 0 | 1 = yEdge < 0 ? 0 : 1;
    const signTag = psi > 0 ? 'plus' : 'minus';

    lines.push({
      id: `parallel-${signTag}-${formatSvgNumber(absPsi)}`,
      kind: 'parallel',
      angleDeg: psi,
      isMajor: absPsi % MAJOR_GRID_ANGLE_DEG === 0,
      pathD: `M ${xStartStr} ${yEdgeStr} A ${rpStr} ${rpStr} 0 0 ${sweepFlag} ${xEndStr} ${yEdgeStr}`,
    });
  }

  return lines;
}

/**
 * Форматирует кристаллографическую подпись полюса грани `(hkl)` или `(hkil)` для стереограммы.
 *
 * Отрицательные индексы записываются с классической чертой над каждой цифрой модуля через
 * Unicode combining overline `\u0305` (например, `-1` → `'1\u0305'`, `-12` → `'1\u03052\u0305'`).
 * Если для тригональной или гексагональной сингонии включён флаг `useBravaisMiller`, используется
 * `toBravaisMiller(hkl)` из ядра (`i = -(h + k)`). При наличии хотя бы одного индекса с `|idx| >= 10`
 * компоненты разделяются пробелами.
 *
 * @param hkl Целочисленные индексы Миллера грани `(h, k, l)`.
 * @param system Кристаллографическая сингония (`CrystalSystem`).
 * @param useBravaisMiller Использовать ли четырёхиндексную запись `(hkil)` для `trigonal` / `hexagonal`.
 * @returns Отформатированная строка подписи полюса в круглых скобках.
 * @throws {Error} Если `hkl` не является валидной ненулевой тройкой целых чисел.
 */
export function formatPoleLabel(
  hkl: MillerIndices,
  system: CrystalSystem,
  useBravaisMiller: boolean,
): string {
  if (!Array.isArray(hkl) || hkl.length !== 3) {
    throw new Error(
      'Индексы Миллера для подписи полюса должны быть кортежем из трёх целых чисел.',
    );
  }

  const shouldUseFourIndex =
    useBravaisMiller && (system === 'trigonal' || system === 'hexagonal');

  let indices: readonly number[];
  if (shouldUseFourIndex) {
    indices = toBravaisMiller(hkl);
  } else {
    // Валидация целочисленности и неравенства (0, 0, 0) через ядро без сокращения исходного порядка
    reduceMillerIndices(hkl);
    indices = hkl;
  }

  const separator = indices.some((idx) => Math.abs(idx) >= 10) ? ' ' : '';
  const body = indices.map(formatSingleMillerIndex).join(separator);
  return `(${body})`;
}