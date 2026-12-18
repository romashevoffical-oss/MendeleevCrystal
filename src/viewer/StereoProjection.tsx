import { Fragment, useId, useMemo } from 'react';
import type * as React from 'react';
import { computeZoneCircle } from '../core/index';
import type {
  CrystalSystem,
  LatticeData,
  MirrorPlaneProjection,
  StereoPole,
  StereoProjectionData,
  SymmetryAxisProjection,
} from '../core/index';
import { buildStructuredMillerLabel } from './millerFormat';
import type {
  NegativeIndexStyle,
  StructuredMillerLabel,
} from './millerFormat';
import {
  buildRegularPolygonPoints,
  computePoleLabelOffset,
  expandAxisMarkerPositions,
  groupStereoPoleMarkers,
  resolveNextSelectedPole,
} from './stereoHelpers';
import type { StereoPoleMarker } from './stereoHelpers';
import type {
  ViewerHighlightState,
  ViewerStereoSettings,
  ZoneOverlayItem,
} from './types';
import {
  formatSvgNumber,
  generateWulffNet,
  traceToSvgPath,
} from './wulffNet';

/** Радиус внешней окружности проекций в фиксированном `viewBox="-250 -250 500 500"`. */
const CIRCLE_RADIUS = 195;
/** Угловой шаг экваториальной сетки Вульфа (в градусах). */
const WULFF_NET_STEP_DEG = 10;
/** Длина внешних азимутальных рисок на окружности проекций (в пикселях SVG). */
const AZIMUTH_TICK_LENGTH = 5;
/** Цвет значков осей симметрии `L_n` / `-L_n`. */
const AXIS_GLYPH_FILL = '#991b1b';
/** Цвет следов зеркальных плоскостей симметрии `m`. */
const MIRROR_TRACE_COLOR = '#dc2626';
/** Моноширинный шрифт подписей полюсов для ровной ширины цифр и чёткого выравнивания надстрочной черты. */
const POLE_LABEL_FONT_FAMILY =
  'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
/** Коэффициент перевода градусов в радианы (`π / 180`). */
const DEG_TO_RAD = Math.PI / 180;

/** Предвычисленные внешние риски азимута через каждые `30°` на окружности проекций. */
const OUTER_AZIMUTH_TICKS: readonly {
  readonly angleDeg: number;
  readonly x1: string;
  readonly y1: string;
  readonly x2: string;
  readonly y2: string;
}[] = Array.from({ length: 12 }, (_, idx) => {
  const angleDeg = idx * 30;
  const rad = angleDeg * DEG_TO_RAD;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    angleDeg,
    x1: formatSvgNumber(CIRCLE_RADIUS * cos),
    y1: formatSvgNumber(CIRCLE_RADIUS * sin),
    x2: formatSvgNumber((CIRCLE_RADIUS + AZIMUTH_TICK_LENGTH) * cos),
    y2: formatSvgNumber((CIRCLE_RADIUS + AZIMUTH_TICK_LENGTH) * sin),
  };
});

/** Предвычисленные вершины многоугольников для значков осей симметрии `3`, `4`, `6` и `-6`. */
const TRIANGLE_AXIS_POINTS = buildRegularPolygonPoints(3, 8.6, -90);
const SQUARE_AXIS_POINTS = buildRegularPolygonPoints(4, 8.2, -45);
const HEXAGON_AXIS_POINTS = buildRegularPolygonPoints(6, 8.8, -90);
const INNER_HEX_TRIANGLE_POINTS = buildRegularPolygonPoints(3, 5.1, -90);

/** Входные свойства компонента интерактивной SVG-стереопроекции `StereoProjection`. */
export interface StereoProjectionProps {
  /** Рассчитанные ядром данные полюсов граней, плоскостей `m` и осей вращения. */
  readonly projection: StereoProjectionData;
  /** Предвычисленные метрические данные элементарной ячейки (для расчёта дуг поясов `[uvw]`). */
  readonly lattice: LatticeData;
  /** Кристаллографическая сингония (определяет поддержку четырёхиндексных подписей `(hkil)`). */
  readonly crystalSystem: CrystalSystem;
  /** Настройки видимости слоёв стереограммы (сетка Вульфа, симметрия, пояса, подписи). */
  readonly settings: ViewerStereoSettings;
  /** Текущее состояние двусторонней интерактивной подсветки `3D ↔ 2D`. */
  readonly highlight: ViewerHighlightState;
  /** Подсвечивать ли все полюсы эквивалентной простой формы `{hkl}` (по умолчанию `true`). */
  readonly highlightEquivalentForm?: boolean;
  /** Пользовательский список кристаллографических поясов `[uvw]` для наложения больших кругов. */
  readonly zones?: readonly ZoneOverlayItem[];
  /** Обработчик наведения курсора на полюс грани (`null` при уходе курсора). */
  readonly onHoverPole?: (poleIndex: number | null) => void;
  /** Обработчик выбора/переключения полюса кликом (`null` при сбросе выбора). */
  readonly onSelectPole?: (poleIndex: number | null) => void;
  /** Опциональный `ref` на корневой `<svg>` (для векторного/растрового экспорта). */
  readonly svgRef?: React.Ref<SVGSVGElement>;
  /** Дополнительные CSS-классы корневого элемента `<svg>`. */
  readonly className?: string;
}

/** Подготовленная к рендеру дуга кристаллографического пояса `[uvw]`. */
interface RenderedZoneArc {
  readonly id: string;
  readonly color: string;
  readonly pathD: string;
}

/** Обогащённый статусом подсветки маркер полюса для упорядоченной отрисовки. */
interface DecoratedPoleMarker {
  readonly marker: StereoPoleMarker;
  readonly cx: string;
  readonly cy: string;
  readonly isDirectActive: boolean;
  readonly isFormHighlighted: boolean;
  readonly formHighlightColor: string;
  readonly displayPole: StereoPole;
  readonly hoverTargetPoleIndex: number;
  readonly zPriority: number;
}

/** Формирует содержимое SVG-элемента `<text>` для структурированной подписи `(hkl)` / `(hkil)` без `\u0305`. */
function renderSvgMillerLabelContent(
  structured: StructuredMillerLabel,
  negativeStyle: NegativeIndexStyle,
): React.ReactNode {
  if (negativeStyle === 'minus') {
    const separator = structured.separated ? ' ' : '';
    const body = structured.tokens
      .map((token) => (token.isNegative ? `−${token.digits}` : token.digits))
      .join(separator);
    return `${structured.openBracket}${body}${structured.closeBracket}`;
  }

  return (
    <>
      {structured.openBracket}
      {structured.tokens.map((token, idx) => {
        const prefix =
          idx > 0
            ? structured.separated
              ? ' '
              : token.isNegative && structured.tokens[idx - 1].isNegative
                ? '\u200A'
                : null
            : null;
        return (
          <Fragment key={idx}>
            {prefix}
            {token.isNegative ? (
              <tspan textDecoration="overline">{token.digits}</tspan>
            ) : (
              <tspan>{token.digits}</tspan>
            )}
          </Fragment>
        );
      })}
      {structured.closeBracket}
    </>
  );
}

/** Отрисовывает кристаллографический символ оси симметрии (`2`, `3`, `-3`, `4`, `-4`, `6`, `-6`) в `(0, 0)`. */
function renderSymmetryAxisGlyph(
  axis: SymmetryAxisProjection,
): React.JSX.Element {
  switch (axis.order) {
    case 2:
      return (
        <path
          d="M -7.5 0 A 9.5 9.5 0 0 1 7.5 0 A 9.5 9.5 0 0 1 -7.5 0 Z"
          fill={AXIS_GLYPH_FILL}
          stroke="#ffffff"
          strokeWidth={1.2}
        />
      );
    case 3:
      return (
        <>
          <polygon
            points={TRIANGLE_AXIS_POINTS}
            fill={AXIS_GLYPH_FILL}
            stroke="#ffffff"
            strokeWidth={1.2}
            strokeLinejoin="round"
          />
          {axis.isRotoinversion && (
            <circle cx={0} cy={0} r={2.3} fill="#ffffff" />
          )}
        </>
      );
    case 4:
      return (
        <>
          <polygon
            points={SQUARE_AXIS_POINTS}
            fill={AXIS_GLYPH_FILL}
            stroke="#ffffff"
            strokeWidth={1.2}
            strokeLinejoin="round"
          />
          {axis.isRotoinversion && (
            <path
              d="M -4.4 0 A 5.6 5.6 0 0 1 4.4 0 A 5.6 5.6 0 0 1 -4.4 0 Z"
              fill="#ffffff"
            />
          )}
        </>
      );
    case 6:
      return (
        <>
          <polygon
            points={HEXAGON_AXIS_POINTS}
            fill={AXIS_GLYPH_FILL}
            stroke="#ffffff"
            strokeWidth={1.2}
            strokeLinejoin="round"
          />
          {axis.isRotoinversion && (
            <polygon points={INNER_HEX_TRIANGLE_POINTS} fill="#ffffff" />
          )}
        </>
      );
  }
}

/** Отрисовывает графический символ полюса (`•`, `○`, экватор или `⊙`) в локальном центре `(0, 0)`. */
function renderPoleHemisphereSymbol(
  marker: StereoPoleMarker,
  isDirectActive: boolean,
): React.JSX.Element {
  const scale = isDirectActive ? 1.22 : 1;
  const dashArray = marker.isAbsorbed ? '2.2 1.6' : undefined;
  switch (marker.visualKind) {
    case 'upper':
      return (
        <circle
          cx={0}
          cy={0}
          r={formatSvgNumber(5 * scale)}
          fill={marker.primaryPole.color}
          stroke={marker.isAbsorbed ? '#334155' : '#ffffff'}
          strokeWidth={1.5}
          strokeDasharray={dashArray}
        />
      );
    case 'lower':
      return (
        <circle
          cx={0}
          cy={0}
          r={formatSvgNumber(5 * scale)}
          fill="#ffffff"
          stroke={marker.primaryPole.color}
          strokeWidth={2.2}
          strokeDasharray={dashArray}
        />
      );
    case 'equator':
      return (
        <circle
          cx={0}
          cy={0}
          r={formatSvgNumber(5 * scale)}
          fill={marker.primaryPole.color}
          stroke="#1e293b"
          strokeWidth={1.8}
          strokeDasharray={dashArray}
        />
      );
    case 'both': {
      const secondaryColor =
        marker.secondaryPole?.color ?? marker.primaryPole.color;
      return (
        <>
          <circle
            cx={0}
            cy={0}
            r={formatSvgNumber(6.2 * scale)}
            fill="#ffffff"
            stroke={secondaryColor}
            strokeWidth={2}
            strokeDasharray={dashArray}
          />
          <circle
            cx={0}
            cy={0}
            r={formatSvgNumber(2.8 * scale)}
            fill={marker.primaryPole.color}
          />
        </>
      );
    }
  }
}

/**
 * Интерактивная векторная гномостереографическая проекция кристалла (SVG).
 *
 * Отрисовывает экваториальную сетку Вульфа, дуги больших кругов поясов `[uvw]`, координатные
 * ориентиры стандартной установки (`+Z` в центре, `+Y` вправо, `+X` вниз), следы плоскостей
 * симметрии `m`, выходы собственных и инверсионных осей и интерактивные полюсы граней `(hkl)`.
 */
export function StereoProjection({
  projection,
  lattice,
  crystalSystem,
  settings,
  highlight,
  highlightEquivalentForm = true,
  zones,
  onHoverPole,
  onSelectPole,
  svgRef,
  className,
}: StereoProjectionProps): React.JSX.Element {
  const rawId = useId();
  const clipId = `stereo-clip-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const wulffLines = useMemo(
    () =>
      settings.showWulffNet
        ? generateWulffNet(CIRCLE_RADIUS, WULFF_NET_STEP_DEG)
        : [],
    [settings.showWulffNet],
  );

  const zoneArcs = useMemo((): readonly RenderedZoneArc[] => {
    if (!settings.showZoneArcs || !zones || zones.length === 0) {
      return [];
    }
    const result: RenderedZoneArc[] = [];
    for (const zone of zones) {
      if (!zone.visible) {
        continue;
      }
      try {
        const trace = computeZoneCircle(lattice, zone.uvw);
        result.push({
          id: zone.id,
          color: zone.color,
          pathD: traceToSvgPath(trace, CIRCLE_RADIUS),
        });
      } catch {
        // Невалидный черновой ввод оси пояса (например, [0, 0, 0]) безопасно пропускается
      }
    }
    return result;
  }, [settings.showZoneArcs, zones, lattice]);

  const mirrorPlaneTraces = useMemo(() => {
    if (!settings.showSymmetryElements) {
      return {
        clippedPaths: [] as readonly {
          readonly key: string;
          readonly d: string;
        }[],
        circlePaths: [] as readonly {
          readonly key: string;
          readonly d: string;
        }[],
      };
    }
    const clippedPaths: { readonly key: string; readonly d: string }[] = [];
    const circlePaths: { readonly key: string; readonly d: string }[] = [];
    projection.mirrorPlanes.forEach((mp: MirrorPlaneProjection, idx: number) => {
      const key = `mirror-${idx}-${formatSvgNumber(mp.normal[0])}-${formatSvgNumber(mp.normal[1])}-${formatSvgNumber(mp.normal[2])}`;
      const d = traceToSvgPath(mp.trace, CIRCLE_RADIUS);
      if (mp.trace.kind === 'circle') {
        circlePaths.push({ key, d });
      } else {
        clippedPaths.push({ key, d });
      }
    });
    return { clippedPaths, circlePaths };
  }, [settings.showSymmetryElements, projection.mirrorPlanes]);

  const poleMarkers = useMemo(
    () => groupStereoPoleMarkers(projection.poles, settings.showAbsorbedPoles),
    [projection.poles, settings.showAbsorbedPoles],
  );

  const activePoleIndex =
    highlight.hoveredPoleIndex ?? highlight.selectedPoleIndex;

  const activePole: StereoPole | null = useMemo(() => {
    if (activePoleIndex === null) {
      return null;
    }
    return (
      projection.poles.find((p) => p.poleIndex === activePoleIndex) ?? null
    );
  }, [projection.poles, activePoleIndex]);

  const decoratedMarkers = useMemo((): readonly DecoratedPoleMarker[] => {
    const items: DecoratedPoleMarker[] = poleMarkers.map((marker) => {
      const isPrimaryActive =
        activePoleIndex !== null &&
        marker.primaryPole.poleIndex === activePoleIndex;
      const isSecondaryActive =
        activePoleIndex !== null &&
        marker.secondaryPole !== null &&
        marker.secondaryPole.poleIndex === activePoleIndex;
      const isDirectActive = isPrimaryActive || isSecondaryActive;
      const isFormHighlighted =
        !isDirectActive &&
        highlightEquivalentForm &&
        activePole !== null &&
        (marker.primaryPole.formId === activePole.formId ||
          marker.secondaryPole?.formId === activePole.formId);
      const isSecondarySelected =
        marker.secondaryPole !== null &&
        highlight.selectedPoleIndex === marker.secondaryPole.poleIndex;
      const displayPole =
        marker.secondaryPole !== null &&
        (isSecondaryActive || (activePoleIndex === null && isSecondarySelected))
          ? marker.secondaryPole
          : marker.primaryPole;
      const hoverTargetPoleIndex =
        marker.secondaryPole !== null && isSecondarySelected
          ? marker.secondaryPole.poleIndex
          : marker.primaryPole.poleIndex;
      let zPriority = 1;
      if (isDirectActive) {
        zPriority = 3;
      } else if (isFormHighlighted) {
        zPriority = 2;
      } else if (marker.isAbsorbed) {
        zPriority = 0;
      }
      return {
        marker,
        cx: formatSvgNumber(marker.x * CIRCLE_RADIUS),
        cy: formatSvgNumber(marker.y * CIRCLE_RADIUS),
        isDirectActive,
        isFormHighlighted,
        formHighlightColor: activePole?.color ?? marker.primaryPole.color,
        displayPole,
        hoverTargetPoleIndex,
        zPriority,
      };
    });
    items.sort((a, b) => a.zPriority - b.zPriority);
    return items;
  }, [
    poleMarkers,
    activePoleIndex,
    activePole,
    highlightEquivalentForm,
    highlight.selectedPoleIndex,
  ]);

  const rootClassName = className
    ? `w-full h-full select-none ${className}`
    : 'w-full h-full select-none';

  return (
    <svg
      ref={svgRef}
      xmlns="http://www.w3.org/2000/svg"
      viewBox="-250 -250 500 500"
      className={rootClassName}
      role="img"
      aria-label="Гномостереографическая проекция кристалла"
    >
      <defs>
        <clipPath id={clipId}>
          <circle cx={0} cy={0} r={CIRCLE_RADIUS} />
        </clipPath>
      </defs>

      {/* Фон стереограммы (клик по пустому месту снимает выбор полюса) */}
      <rect
        x={-250}
        y={-250}
        width={500}
        height={500}
        fill="#ffffff"
        onClick={() => {
          onSelectPole?.(null);
        }}
      />

      {/* 1. Сетка Вульфа */}
      {settings.showWulffNet && (
        <g
          clipPath={`url(#${clipId})`}
          pointerEvents="none"
          data-layer="wulff-net"
        >
          {wulffLines.map((line) => (
            <path
              key={line.id}
              d={line.pathD}
              fill="none"
              stroke={line.isMajor ? '#cbd5e1' : '#e2e8f0'}
              strokeWidth={line.isMajor ? 0.95 : 0.6}
            />
          ))}
        </g>
      )}

      {/* 2. Дуги кристаллографических поясов [uvw] */}
      {zoneArcs.length > 0 && (
        <g
          clipPath={`url(#${clipId})`}
          pointerEvents="none"
          data-layer="zone-arcs"
        >
          {zoneArcs.map((zone) => (
            <path
              key={zone.id}
              d={zone.pathD}
              fill="none"
              stroke={zone.color}
              strokeWidth={1.6}
              strokeDasharray="6 4"
              strokeLinecap="round"
            />
          ))}
        </g>
      )}

      {/* 3. Внешняя окружность проекций и координатные ориентиры (+Y, +X, +Z) */}
      <g pointerEvents="none" data-layer="projection-frame">
        <circle
          cx={0}
          cy={0}
          r={CIRCLE_RADIUS}
          fill="none"
          stroke="#334155"
          strokeWidth={1.6}
        />
        {OUTER_AZIMUTH_TICKS.map((tick) => (
          <line
            key={`tick-${tick.angleDeg}`}
            x1={tick.x1}
            y1={tick.y1}
            x2={tick.x2}
            y2={tick.y2}
            stroke="#64748b"
            strokeWidth={1}
          />
        ))}
        {/* Центральное перекрестие +Z */}
        <line
          x1={-4}
          y1={0}
          x2={4}
          y2={0}
          stroke="#64748b"
          strokeWidth={1}
        />
        <line
          x1={0}
          y1={-4}
          x2={0}
          y2={4}
          stroke="#64748b"
          strokeWidth={1}
        />
        <text
          x={-5}
          y={-6}
          textAnchor="end"
          fontSize={9}
          fontWeight={500}
          fill="#64748b"
        >
          +Z
        </text>
        {/* Ориентир +Y (φ=0°) справа */}
        <text
          x={246}
          y={-15}
          textAnchor="end"
          fontSize={9.5}
          fontWeight={500}
          fill="#475569"
        >
          +Y (φ=0°)
        </text>
        {/* Ориентир +X (φ=90°) снизу */}
        <text
          x={0}
          y={238}
          textAnchor="middle"
          fontSize={9.5}
          fontWeight={500}
          fill="#475569"
        >
          +X (φ=90°)
        </text>
      </g>

      {/* 4. Элементы симметрии (плоскости m и выходы осей вращения / инверсионных осей) */}
      {settings.showSymmetryElements && (
        <g pointerEvents="none" data-layer="symmetry-elements">
          {mirrorPlaneTraces.clippedPaths.length > 0 && (
            <g clipPath={`url(#${clipId})`}>
              {mirrorPlaneTraces.clippedPaths.map((item) => (
                <path
                  key={item.key}
                  d={item.d}
                  fill="none"
                  stroke={MIRROR_TRACE_COLOR}
                  strokeWidth={1.8}
                />
              ))}
            </g>
          )}
          {mirrorPlaneTraces.circlePaths.map((item) => (
            <path
              key={item.key}
              d={item.d}
              fill="none"
              stroke={MIRROR_TRACE_COLOR}
              strokeWidth={2.4}
            />
          ))}
          {projection.rotationAxes.map((axis, axisIdx) => {
            const positions = expandAxisMarkerPositions(axis, CIRCLE_RADIUS);
            return positions.map((pos, posIdx) => {
              const shouldRotate = axis.order === 2 && pos.angleDeg !== 0;
              const transform = shouldRotate
                ? `translate(${formatSvgNumber(pos.x)} ${formatSvgNumber(pos.y)}) rotate(${formatSvgNumber(pos.angleDeg)})`
                : `translate(${formatSvgNumber(pos.x)} ${formatSvgNumber(pos.y)})`;
              return (
                <g
                  key={`axis-${axisIdx}-${axis.order}-${axis.isRotoinversion ? 'inv' : 'rot'}-${posIdx}`}
                  transform={transform}
                >
                  {renderSymmetryAxisGlyph(axis)}
                </g>
              );
            });
          })}
        </g>
      )}

      {/* 5. Интерактивные полюсы граней и подписи индексов (hkl) / (hkil) */}
      <g data-layer="stereo-poles">
        {decoratedMarkers.map((item) => {
          const {
            marker,
            cx,
            cy,
            isDirectActive,
            isFormHighlighted,
            formHighlightColor,
            hoverTargetPoleIndex,
          } = item;
          const primaryStructured = buildStructuredMillerLabel(
            marker.primaryPole.hkl,
            crystalSystem,
            settings.useBravaisMillerLabels,
            'pole',
            settings.negativeIndexStyle,
          );
          const tooltipText =
            marker.secondaryPole !== null
              ? `${primaryStructured.plainText} / ${
                  buildStructuredMillerLabel(
                    marker.secondaryPole.hkl,
                    crystalSystem,
                    settings.useBravaisMillerLabels,
                    'pole',
                    settings.negativeIndexStyle,
                  ).plainText
                }`
              : primaryStructured.plainText;

          return (
            <g
              key={marker.key}
              transform={`translate(${cx} ${cy})`}
              className="cursor-pointer"
              onMouseEnter={() => {
                onHoverPole?.(hoverTargetPoleIndex);
              }}
              onMouseLeave={() => {
                onHoverPole?.(null);
              }}
              onClick={(e: React.MouseEvent<SVGGElement>) => {
                e.stopPropagation();
                onSelectPole?.(
                  resolveNextSelectedPole(
                    marker,
                    highlight.selectedPoleIndex,
                  ),
                );
              }}
            >
              <title>{tooltipText}</title>
              {/* Увеличенная прозрачная зона попадания курсора */}
              <circle cx={0} cy={0} r={10} fill="transparent" />
              {/* Мягкое кольцо подсветки эквивалентной простой формы */}
              {isFormHighlighted && (
                <circle
                  cx={0}
                  cy={0}
                  r={9.5}
                  fill="none"
                  stroke={formHighlightColor}
                  strokeWidth={2}
                  opacity={0.55}
                />
              )}
              {/* Выразительное двойное кольцо подсветки активного/выбранного полюса */}
              {isDirectActive && (
                <>
                  <circle
                    cx={0}
                    cy={0}
                    r={11.2}
                    fill="none"
                    stroke="#f59e0b"
                    strokeWidth={2.4}
                  />
                  <circle
                    cx={0}
                    cy={0}
                    r={8.8}
                    fill="none"
                    stroke="#0f172a"
                    strokeWidth={1.5}
                  />
                </>
              )}
              {/* Символ полусферы полюса */}
              <g opacity={marker.isAbsorbed ? 0.45 : 1}>
                {renderPoleHemisphereSymbol(marker, isDirectActive)}
              </g>
            </g>
          );
        })}

        {/* Подписи (hkl)/(hkil) поверх всех кружков маркеров без перехвата мыши */}
        <g pointerEvents="none" data-layer="pole-labels">
          {decoratedMarkers.map((item) => {
            const { marker, isDirectActive, displayPole } = item;
            if (!isDirectActive && !settings.showPoleLabels) {
              return null;
            }
            const structuredLabel = buildStructuredMillerLabel(
              displayPole.hkl,
              crystalSystem,
              settings.useBravaisMillerLabels,
              'pole',
              settings.negativeIndexStyle,
            );
            const { lx, ly, textAnchor } = computePoleLabelOffset(
              marker.x,
              marker.y,
              CIRCLE_RADIUS,
              isDirectActive ? 14 : 12,
            );
            return (
              <text
                key={`label-${marker.key}`}
                x={formatSvgNumber(lx)}
                y={formatSvgNumber(ly)}
                textAnchor={textAnchor}
                dominantBaseline="central"
                fontFamily={POLE_LABEL_FONT_FAMILY}
                fontSize={isDirectActive ? 11.5 : 10.5}
                fontWeight={isDirectActive ? 700 : 600}
                fill={isDirectActive ? '#0f172a' : '#1e293b'}
                stroke="#ffffff"
                strokeWidth={3.5}
                strokeLinejoin="round"
                style={{ paintOrder: 'stroke' }}
                opacity={marker.isAbsorbed && !isDirectActive ? 0.65 : 1}
              >
                {renderSvgMillerLabelContent(
                  structuredLabel,
                  settings.negativeIndexStyle,
                )}
              </text>
            );
          })}
        </g>
      </g>
    </svg>
  );
}