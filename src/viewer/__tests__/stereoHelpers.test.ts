import { describe, expect, it } from 'vitest';
import { buildCrystal } from '../../core/index';
import type { SymmetryAxisProjection } from '../../core/index';
import {
  buildRegularPolygonPoints,
  computePoleLabelOffset,
  expandAxisMarkerPositions,
  groupStereoPoleMarkers,
  resolveNextSelectedPole,
} from '../stereoHelpers';

describe('groupStereoPoleMarkers', () => {
  it('схлопывает пары (0,0,±1) и (1,1,±1) в маркеры ⊙ и фильтрует поглощённый додекаэдр {1,1,0} в m-3m', () => {
    const crystal = buildCrystal({
      cell: { a: 5.64, b: 5.64, c: 5.64, alpha: 90, beta: 90, gamma: 90 },
      symmetry: 'm-3m',
      forms: [
        {
          id: 'cube',
          hkl: [1, 0, 0],
          distance: 1.0,
          color: '#2563eb',
          visible: true,
        },
        {
          id: 'octahedron',
          hkl: [1, 1, 1],
          distance: 1.2,
          color: '#16a34a',
          visible: true,
        },
        {
          id: 'dodecahedron-absorbed',
          hkl: [1, 1, 0],
          distance: 5.0,
          color: '#dc2626',
          visible: true,
        },
      ],
    });

    expect(crystal.diagnostics.degenerateFormIds).toContain(
      'dodecahedron-absorbed',
    );

    // 1. Поглощённые полюсы скрыты (showAbsorbedPoles = false)
    const activeMarkers = groupStereoPoleMarkers(
      crystal.projection.poles,
      false,
    );

    // Куб: 1 пара (0,0,±1) + 4 экваториальных; октаэдр: 4 пары (±1,±1,±1) -> итого 9 маркеров
    expect(activeMarkers).toHaveLength(9);
    expect(activeMarkers.every((m) => !m.isAbsorbed)).toBe(true);

    const bothMarkers = activeMarkers.filter((m) => m.visualKind === 'both');
    const equatorMarkers = activeMarkers.filter(
      (m) => m.visualKind === 'equator',
    );
    expect(bothMarkers).toHaveLength(5);
    expect(equatorMarkers).toHaveLength(4);

    for (const marker of bothMarkers) {
      expect(marker.primaryPole.hemisphere).toBe('upper');
      expect(marker.secondaryPole).not.toBeNull();
      expect(marker.secondaryPole?.hemisphere).toBe('lower');
      expect(marker.key).toBe(
        `pair-${marker.primaryPole.poleIndex}-${marker.secondaryPole?.poleIndex}`,
      );
    }

    for (const marker of equatorMarkers) {
      expect(marker.primaryPole.hemisphere).toBe('equator');
      expect(marker.secondaryPole).toBeNull();
      expect(marker.key).toBe(`pole-${marker.primaryPole.poleIndex}`);
    }

    // Проверка конкретной пары (0,0,1) / (0,0,-1) в центре и пары (1,1,1) / (1,1,-1)
    const centerPair = bothMarkers.find(
      (m) =>
        m.primaryPole.hkl[0] === 0 &&
        m.primaryPole.hkl[1] === 0 &&
        m.primaryPole.hkl[2] === 1,
    );
    expect(centerPair).toBeDefined();
    expect(centerPair?.secondaryPole?.hkl).toEqual([0, 0, -1]);

    const octPair = bothMarkers.find(
      (m) =>
        m.primaryPole.hkl[0] === 1 &&
        m.primaryPole.hkl[1] === 1 &&
        m.primaryPole.hkl[2] === 1,
    );
    expect(octPair).toBeDefined();
    expect(octPair?.secondaryPole?.hkl).toEqual([1, 1, -1]);

    // 2. Поглощённые полюсы включены (showAbsorbedPoles = true)
    const allMarkers = groupStereoPoleMarkers(crystal.projection.poles, true);
    // Добавляются 12 граней {1,1,0}: 4 пары наклонных (both) + 4 экваториальных = +8 маркеров
    expect(allMarkers).toHaveLength(17);

    const absorbedMarkers = allMarkers.filter((m) => m.isAbsorbed);
    expect(absorbedMarkers).toHaveLength(8);
    expect(
      absorbedMarkers.every(
        (m) => m.primaryPole.formId === 'dodecahedron-absorbed',
      ),
    ).toBe(true);
  });

  it('разжалует маркер ⊙ в одиночный upper, если парный нижний полюс скрыт как поглощённый', () => {
    const crystal = buildCrystal({
      cell: { a: 5, b: 5, c: 5, alpha: 90, beta: 90, gamma: 90 },
      symmetry: 'mm2',
      forms: [
        { id: 'f-x', hkl: [1, 0, 0], distance: 1.0, color: '#334155', visible: true },
        { id: 'f-y', hkl: [0, 1, 0], distance: 1.0, color: '#334155', visible: true },
        { id: 'f-z-top', hkl: [0, 0, 1], distance: 1.0, color: '#334155', visible: true },
        { id: 'f-z-bot', hkl: [0, 0, -1], distance: 1.0, color: '#334155', visible: true },
        { id: 'pyr-top', hkl: [1, 1, 1], distance: 1.2, color: '#2563eb', visible: true },
        { id: 'pyr-bot-absorbed', hkl: [1, 1, -1], distance: 5.0, color: '#dc2626', visible: true },
      ],
    });

    const visibleOnly = groupStereoPoleMarkers(crystal.projection.poles, false);
    const topPyrMarkers = visibleOnly.filter(
      (m) => m.primaryPole.formId === 'pyr-top',
    );
    expect(topPyrMarkers).toHaveLength(4);
    for (const marker of topPyrMarkers) {
      expect(marker.visualKind).toBe('upper');
      expect(marker.secondaryPole).toBeNull();
      expect(marker.isAbsorbed).toBe(false);
    }

    const withAbsorbed = groupStereoPoleMarkers(crystal.projection.poles, true);
    const pairedPyrMarkers = withAbsorbed.filter(
      (m) => m.primaryPole.formId === 'pyr-top',
    );
    expect(pairedPyrMarkers).toHaveLength(4);
    for (const marker of pairedPyrMarkers) {
      expect(marker.visualKind).toBe('both');
      expect(marker.secondaryPole?.formId).toBe('pyr-bot-absorbed');
      // Верхняя грань реально присутствует на меше, поэтому весь маркер не считается поглощённым
      expect(marker.isAbsorbed).toBe(false);
    }
  });

  it('корректно обрабатывает полярный Турмалин (R3m, {2, 0, -1} + {1, 1, 0}): 0 both, 3 lower и 6 equator', () => {
    const tourmaline = buildCrystal({
      cell: {
        a: 15.951,
        b: 15.951,
        c: 7.24,
        alpha: 90,
        beta: 90,
        gamma: 120,
      },
      symmetry: 'R3m',
      forms: [
        {
          id: 'trigonal-pyramid',
          hkl: [2, 0, -1],
          distance: 1.0,
          color: '#e11d48',
          visible: true,
        },
        {
          id: 'hexagonal-prism',
          hkl: [1, 1, 0],
          distance: 1.0,
          color: '#0284c7',
          visible: true,
        },
      ],
    });

    const markers = groupStereoPoleMarkers(
      tourmaline.projection.poles,
      false,
    );

    expect(markers).toHaveLength(9);
    expect(markers.filter((m) => m.visualKind === 'both')).toHaveLength(0);
    expect(markers.filter((m) => m.visualKind === 'upper')).toHaveLength(0);
    expect(markers.filter((m) => m.visualKind === 'lower')).toHaveLength(3);
    expect(markers.filter((m) => m.visualKind === 'equator')).toHaveLength(6);
  });
});

describe('resolveNextSelectedPole', () => {
  it('проходит полный цикл null -> upper -> lower -> null на парном маркере ⊙ и переключает одиночный маркер', () => {
    const crystal = buildCrystal({
      cell: { a: 5, b: 5, c: 5, alpha: 90, beta: 90, gamma: 90 },
      symmetry: 'm-3m',
      forms: [
        {
          id: 'cube',
          hkl: [1, 0, 0],
          distance: 1.0,
          color: '#2563eb',
          visible: true,
        },
      ],
    });

    const markers = groupStereoPoleMarkers(crystal.projection.poles, false);
    const pairMarker = markers.find((m) => m.visualKind === 'both');
    const singleMarker = markers.find((m) => m.visualKind === 'equator');

    expect(pairMarker).toBeDefined();
    expect(singleMarker).toBeDefined();
    if (!pairMarker || !pairMarker.secondaryPole || !singleMarker) {
      throw new Error('Ожидались парный и одиночный маркеры куба.');
    }

    const upperIdx = pairMarker.primaryPole.poleIndex;
    const lowerIdx = pairMarker.secondaryPole.poleIndex;
    const eqIdx = singleMarker.primaryPole.poleIndex;

    // Цикл на парном маркере ⊙: null -> upper -> lower -> null
    const step1 = resolveNextSelectedPole(pairMarker, null);
    expect(step1).toBe(upperIdx);

    const step2 = resolveNextSelectedPole(pairMarker, step1);
    expect(step2).toBe(lowerIdx);

    const step3 = resolveNextSelectedPole(pairMarker, step2);
    expect(step3).toBeNull();

    // Клик по ⊙ при активном постороннем полюсе сразу выбирает верхнюю грань
    expect(resolveNextSelectedPole(pairMarker, eqIdx)).toBe(upperIdx);

    // Переключение на одиночном маркере: null -> pole -> null
    const singleStep1 = resolveNextSelectedPole(singleMarker, null);
    expect(singleStep1).toBe(eqIdx);

    const singleStep2 = resolveNextSelectedPole(singleMarker, singleStep1);
    expect(singleStep2).toBeNull();
  });
});

describe('expandAxisMarkerPositions', () => {
  it('возвращает 1 позицию для неэкваториальной оси и 2 диаметрально противоположные позиции на радиусе R для экваториальной оси', () => {
    const radius = 195;

    const inclinedAxis: SymmetryAxisProjection = {
      order: 3,
      isRotoinversion: false,
      direction: [
        1 / Math.sqrt(3),
        1 / Math.sqrt(3),
        1 / Math.sqrt(3),
      ],
      x: 0.3660254,
      y: 0.3660254,
      isEquatorial: false,
    };

    const singlePos = expandAxisMarkerPositions(inclinedAxis, radius);
    expect(singlePos).toHaveLength(1);
    expect(singlePos[0].x).toBeCloseTo(inclinedAxis.x * radius, 6);
    expect(singlePos[0].y).toBeCloseTo(inclinedAxis.y * radius, 6);
    expect(singlePos[0].angleDeg).toBe(0);

    const cos30 = Math.sqrt(3) / 2;
    const sin30 = 0.5;
    const equatorialAxis: SymmetryAxisProjection = {
      order: 2,
      isRotoinversion: false,
      direction: [sin30, cos30, 0],
      x: cos30,
      y: sin30,
      isEquatorial: true,
    };

    const pairPos = expandAxisMarkerPositions(equatorialAxis, radius);
    expect(pairPos).toHaveLength(2);

    expect(pairPos[0].x).toBeCloseTo(cos30 * radius, 6);
    expect(pairPos[0].y).toBeCloseTo(sin30 * radius, 6);
    expect(Math.hypot(pairPos[0].x, pairPos[0].y)).toBeCloseTo(radius, 6);
    expect(pairPos[0].angleDeg).toBeCloseTo(30, 6);

    expect(pairPos[1].x).toBeCloseTo(-cos30 * radius, 6);
    expect(pairPos[1].y).toBeCloseTo(-sin30 * radius, 6);
    expect(Math.hypot(pairPos[1].x, pairPos[1].y)).toBeCloseTo(radius, 6);
    expect(pairPos[1].angleDeg).toBeCloseTo(-150, 6);

    // Диаметральная противоположность: сумма координат равна (0, 0)
    expect(pairPos[0].x + pairPos[1].x).toBeCloseTo(0, 10);
    expect(pairPos[0].y + pairPos[1].y).toBeCloseTo(0, 10);
  });
});

describe('computePoleLabelOffset и buildRegularPolygonPoints', () => {
  it('корректно вычисляет сдвиг и textAnchor в центре и на экваторе (+Y, -Y, +X)', () => {
    const radius = 195;

    // Центр круга (0, 0)
    const center = computePoleLabelOffset(0, 0, radius);
    expect(center).toEqual({ lx: 12, ly: -12, textAnchor: 'start' });

    // Экватор +Y (справа: x = 1, y = 0)
    const plusY = computePoleLabelOffset(1, 0, radius, 12);
    expect(plusY.lx).toBeCloseTo(207, 6);
    expect(plusY.ly).toBe(0);
    expect(plusY.textAnchor).toBe('start');

    // Экватор -Y (слева: x = -1, y = 0)
    const minusY = computePoleLabelOffset(-1, 0, radius, 12);
    expect(minusY.lx).toBeCloseTo(-207, 6);
    expect(minusY.ly).toBe(0);
    expect(minusY.textAnchor).toBe('end');

    // Экватор +X (снизу: x = 0, y = 1)
    const plusX = computePoleLabelOffset(0, 1, radius, 12);
    expect(plusX.lx).toBe(0);
    expect(plusX.ly).toBeCloseTo(207, 6);
    expect(plusX.textAnchor).toBe('middle');
  });

  it('генерирует правильные многоугольники с точным числом вершин 3 / 4 / 6 на радиусе r вокруг (0, 0)', () => {
    const r = 8.5;

    for (const sides of [3, 4, 6] as const) {
      const pointsStr = buildRegularPolygonPoints(sides, r);
      const pairs = pointsStr.trim().split(/\s+/);
      expect(pairs).toHaveLength(sides);

      let sumX = 0;
      let sumY = 0;
      for (const pair of pairs) {
        const [vx, vy] = pair.split(',').map(Number);
        expect(Number.isFinite(vx)).toBe(true);
        expect(Number.isFinite(vy)).toBe(true);
        expect(Math.hypot(vx, vy)).toBeCloseTo(r, 3);
        sumX += vx;
        sumY += vy;
      }

      // Центроид правильного многоугольника совпадает с (0, 0)
      expect(sumX / sides).toBeCloseTo(0, 3);
      expect(sumY / sides).toBeCloseTo(0, 3);
    }
  });
});