import type { StereoPole, SymmetryAxisProjection } from '../core/index';
import { formatSvgNumber } from './wulffNet';

/** Коэффициент перевода градусов в радианы (`π / 180`). */
const DEG_TO_RAD = Math.PI / 180;

/** Коэффициент перевода радиан в градусы (`180 / π`). */
const RAD_TO_DEG = 180 / Math.PI;

/** Порог близости к центру единичного круга для сдвига центральной подписи `(hkl)`. */
const CENTER_LABEL_EPS = 1e-3;

/** Порог горизонтальной координаты `|x|` на единичном круге для переключения `textAnchor`. */
const TEXT_ANCHOR_X_THRESHOLD = 0.25;

/** Радиальный сдвиг подписи полюса наружу по умолчанию (в пикселях SVG). */
const DEFAULT_LABEL_OFFSET_PX = 12;

/** Начальный угол первой вершины правильного многоугольника по умолчанию (`-90°`, вершина вверх). */
const DEFAULT_POLYGON_START_ANGLE_DEG = -90;

/** Подготовленный визуальный маркер полюса (или совпавшей пары `⊙`) для отрисовки на SVG-стереограмме. */
export interface StereoPoleMarker {
  /** Стабильный React-ключ (`pole-${primary.poleIndex}` или `pair-${primary.poleIndex}-${secondary.poleIndex}`). */
  readonly key: string;
  /** Основной полюс маркера (для пары `⊙` всегда полюс верхней полусферы `hemisphere === 'upper'`). */
  readonly primaryPole: StereoPole;
  /** Парный полюс нижней полусферы (если оба видимы и образуют `⊙`, иначе `null`). */
  readonly secondaryPole: StereoPole | null;
  /** Итоговый символ отображения с учётом фильтрации поглощённых полюсов. */
  readonly visualKind: 'upper' | 'lower' | 'equator' | 'both';
  /** Горизонтальная координата маркера на единичном круге (из `primaryPole`). */
  readonly x: number;
  /** Вертикальная координата маркера на единичном круге (из `primaryPole`). */
  readonly y: number;
  /** `true`, если все представленные маркером полюсы имеют `isPresentOnMesh === false`. */
  readonly isAbsorbed: boolean;
}

/** Позиция и угол поворота значка выхода оси симметрии на SVG-круге проекций радиуса `R`. */
export interface AxisMarkerPosition {
  /** Горизонтальная SVG-координата значка оси. */
  readonly x: number;
  /** Вертикальная SVG-координата значка оси. */
  readonly y: number;
  /** Угол поворота значка в градусах (`0` внутри круга; радиальный азимут на экваторе). */
  readonly angleDeg: number;
}

/** Вычисленные SVG-координаты и выравнивание текстовой подписи индексов полюса `(hkl)`. */
export interface PoleLabelOffset {
  /** Горизонтальная SVG-координата элемента `<text>`. */
  readonly lx: number;
  /** Вертикальная SVG-координата элемента `<text>`. */
  readonly ly: number;
  /** Горизонтальная привязка текста SVG (`'start'`, `'middle'` или `'end'`). */
  readonly textAnchor: 'start' | 'middle' | 'end';
}

/** Нормализует знаковый нуль `-0` в `+0` для детерминированных координат и тестов. */
function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

/** Проверяет, что радиус является конечным строго положительным числом. */
function assertPositiveFinite(value: number, label: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(
      `Параметр "${label}" должен быть конечным положительным числом (> 0), получено: ${String(value)}.`,
    );
  }
}

/**
 * Группирует массив полюсов из ядра в визуальные SVG-маркеры с учётом фильтра поглощённых граней.
 *
 * Если `showAbsorbedPoles === false`, полюсы с `isPresentOnMesh === false` отфильтровываются.
 * Если для видимого полюса его парный полюс `poles[p.pairedPoleIndex]` также проходит фильтр
 * видимости и принадлежит противоположной полусфере, оба полюса объединяются в один маркер
 * `visualKind: 'both'` (`⊙`), где `primaryPole` всегда лежит в верхней полусфере (`'upper'`),
 * а `secondaryPole` — в нижней (`'lower'`). Если парный полюс скрыт как поглощённый, оставшийся
 * видимый полюс отображается одиночным маркером (`'upper'` или `'lower'`).
 *
 * @param poles Массив полюсов стереопроекции `StereoPole` из математического ядра.
 * @param showAbsorbedPoles Показывать ли полюсы полностью поглощённых граней (`isPresentOnMesh === false`).
 * @returns Неизменяемый массив визуальных маркеров `StereoPoleMarker`.
 */
export function groupStereoPoleMarkers(
  poles: readonly StereoPole[],
  showAbsorbedPoles: boolean,
): readonly StereoPoleMarker[] {
  const isVisible = (pole: StereoPole): boolean =>
    showAbsorbedPoles || pole.isPresentOnMesh;

  const consumedIndices = new Set<number>();
  const markers: StereoPoleMarker[] = [];

  for (let i = 0; i < poles.length; i += 1) {
    if (consumedIndices.has(i)) {
      continue;
    }

    const pole = poles[i];
    if (!isVisible(pole)) {
      continue;
    }

    const pairedIdx = pole.pairedPoleIndex;
    if (
      pairedIdx !== null &&
      Number.isInteger(pairedIdx) &&
      pairedIdx >= 0 &&
      pairedIdx < poles.length &&
      pairedIdx !== i &&
      !consumedIndices.has(pairedIdx)
    ) {
      const paired = poles[pairedIdx];
      const isOppositeHemispherePair =
        (pole.hemisphere === 'upper' && paired.hemisphere === 'lower') ||
        (pole.hemisphere === 'lower' && paired.hemisphere === 'upper');

      if (isVisible(paired) && isOppositeHemispherePair) {
        consumedIndices.add(i);
        consumedIndices.add(pairedIdx);

        const primaryPole = pole.hemisphere === 'upper' ? pole : paired;
        const secondaryPole = pole.hemisphere === 'upper' ? paired : pole;

        markers.push({
          key: `pair-${primaryPole.poleIndex}-${secondaryPole.poleIndex}`,
          primaryPole,
          secondaryPole,
          visualKind: 'both',
          x: primaryPole.x,
          y: primaryPole.y,
          isAbsorbed:
            !primaryPole.isPresentOnMesh && !secondaryPole.isPresentOnMesh,
        });
        continue;
      }
    }

    consumedIndices.add(i);
    markers.push({
      key: `pole-${pole.poleIndex}`,
      primaryPole: pole,
      secondaryPole: null,
      visualKind: pole.hemisphere,
      x: pole.x,
      y: pole.y,
      isAbsorbed: !pole.isPresentOnMesh,
    });
  }

  return markers;
}

/**
 * Определяет следующий выбранный индекс полюса `poleIndex` при клике по маркеру стереограммы.
 *
 * - Для одиночного маркера (`secondaryPole === null`) переключает выбор `poleIndex ↔ null`.
 * - Для совпавшей пары `⊙` (`secondaryPole !== null`) реализует трёхшаговый цикл:
 *   `прочее / null → primaryPole (верхняя грань) → secondaryPole (нижняя грань) → null`.
 *
 * @param marker Визуальный маркер полюса `StereoPoleMarker`, по которому выполнен клик.
 * @param currentSelectedPoleIndex Текущий выбранный `poleIndex` (`null`, если ничего не выбрано).
 * @returns Новый `poleIndex` для фиксации выделения либо `null` для сброса.
 */
export function resolveNextSelectedPole(
  marker: StereoPoleMarker,
  currentSelectedPoleIndex: number | null,
): number | null {
  if (marker.secondaryPole === null) {
    return currentSelectedPoleIndex === marker.primaryPole.poleIndex
      ? null
      : marker.primaryPole.poleIndex;
  }

  if (currentSelectedPoleIndex === marker.primaryPole.poleIndex) {
    return marker.secondaryPole.poleIndex;
  }

  if (currentSelectedPoleIndex === marker.secondaryPole.poleIndex) {
    return null;
  }

  return marker.primaryPole.poleIndex;
}

/**
 * Разворачивает проекцию оси симметрии из ядра в одну (внутреннюю) или две диаметрально
 * противоположные (экваториальные) SVG-позиции на круге проекций радиуса `radius`.
 *
 * Для горизонтальных осей (`axis.isEquatorial === true`) вычисляется радиальный угол
 * `angleDeg = atan2(y, x) * 180 / π` для ориентации значков осей 2-го порядка вдоль радиуса.
 *
 * @param axis Проекция собственной или инверсионной оси симметрии `SymmetryAxisProjection`.
 * @param radius Радиус круга стереограммы в SVG-единицах (`radius > 0`).
 * @returns Массив из одной или двух позиций `AxisMarkerPosition`.
 */
export function expandAxisMarkerPositions(
  axis: SymmetryAxisProjection,
  radius: number,
): readonly AxisMarkerPosition[] {
  assertPositiveFinite(radius, 'radius');

  const x1 = normalizeZero(axis.x * radius);
  const y1 = normalizeZero(axis.y * radius);

  if (!axis.isEquatorial) {
    return [{ x: x1, y: y1, angleDeg: 0 }];
  }

  const x2 = normalizeZero(-axis.x * radius);
  const y2 = normalizeZero(-axis.y * radius);

  return [
    {
      x: x1,
      y: y1,
      angleDeg: normalizeZero(Math.atan2(y1, x1) * RAD_TO_DEG),
    },
    {
      x: x2,
      y: y2,
      angleDeg: normalizeZero(Math.atan2(y2, x2) * RAD_TO_DEG),
    },
  ];
}

/**
 * Вычисляет SVG-координаты `(lx, ly)` и выравнивание `textAnchor` для подписи полюса `(hkl)`
 * с радиальным сдвигом наружу от центра стереограммы.
 *
 * Вблизи центра круга (`hypot(x, y) < 1e-3`) подпись сдвигается вправо-вверх в точку
 * `(offsetPx, -offsetPx)` с `textAnchor: 'start'`. В остальных точках сдвиг направлен вдоль
 * единичного радиус-вектора `(x, y)` от точки `(x * radius, y * radius)`.
 *
 * @param x Горизонтальная координата полюса на единичном круге.
 * @param y Вертикальная координата полюса на единичном круге.
 * @param radius Радиус круга проекций в SVG-единицах (`radius > 0`).
 * @param offsetPx Величина отступа подписи в пикселях SVG (по умолчанию `12`).
 * @returns Координаты `lx`, `ly` и атрибут `textAnchor` для SVG-элемента `<text>`.
 */
export function computePoleLabelOffset(
  x: number,
  y: number,
  radius: number,
  offsetPx: number = DEFAULT_LABEL_OFFSET_PX,
): PoleLabelOffset {
  assertPositiveFinite(radius, 'radius');
  if (!Number.isFinite(offsetPx) || offsetPx < 0) {
    throw new Error(
      `Отступ подписи полюса offsetPx должен быть неотрицательным конечным числом, получено: ${String(offsetPx)}.`,
    );
  }

  const norm = Math.hypot(x, y);
  if (norm < CENTER_LABEL_EPS) {
    return {
      lx: normalizeZero(offsetPx),
      ly: normalizeZero(-offsetPx),
      textAnchor: 'start',
    };
  }

  const ux = x / norm;
  const uy = y / norm;
  const lx = normalizeZero(x * radius + ux * offsetPx);
  const ly = normalizeZero(y * radius + uy * offsetPx);

  let textAnchor: 'start' | 'middle' | 'end' = 'middle';
  if (x > TEXT_ANCHOR_X_THRESHOLD) {
    textAnchor = 'start';
  } else if (x < -TEXT_ANCHOR_X_THRESHOLD) {
    textAnchor = 'end';
  }

  return { lx, ly, textAnchor };
}

/**
 * Формирует строку атрибута `points` SVG-элемента `<polygon>` для правильного многоугольника
 * с центром в `(0, 0)` (используется для значков осей симметрии `3`, `4`, `6`, `-6`).
 *
 * @param sides Число сторон правильного многоугольника (целое число `>= 3`).
 * @param r Радиус описанной окружности многоугольника в SVG-единицах (`r > 0`).
 * @param startAngleDeg Начальный угол первой вершины в градусах (по умолчанию `-90°` — вершина вверх).
 * @returns Строка координат вершин формата `"x1,y1 x2,y2 ..."`.
 */
export function buildRegularPolygonPoints(
  sides: number,
  r: number,
  startAngleDeg: number = DEFAULT_POLYGON_START_ANGLE_DEG,
): string {
  if (!Number.isInteger(sides) || sides < 3) {
    throw new Error(
      `Число сторон многоугольника должно быть целым числом >= 3, получено: ${String(sides)}.`,
    );
  }
  assertPositiveFinite(r, 'r');
  if (!Number.isFinite(startAngleDeg)) {
    throw new Error(
      `Начальный угол startAngleDeg должен быть конечным числом, получено: ${String(startAngleDeg)}.`,
    );
  }

  const vertices: string[] = [];
  const stepDeg = 360 / sides;
  for (let i = 0; i < sides; i += 1) {
    const angleRad = (startAngleDeg + i * stepDeg) * DEG_TO_RAD;
    const vx = r * Math.cos(angleRad);
    const vy = r * Math.sin(angleRad);
    vertices.push(`${formatSvgNumber(vx)},${formatSvgNumber(vy)}`);
  }

  return vertices.join(' ');
}