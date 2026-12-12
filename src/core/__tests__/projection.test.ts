import { describe, expect, it } from 'vitest';
import {
  POINT_GROUP_LIST,
  buildLattice,
  buildStereoProjection,
  buildWulffMesh,
  computeGreatCircleTrace,
  computePlane,
  computeZoneCircle,
  directToCartesian,
  expandFormsToPlanes,
  extractSymmetryElements,
  getAvailableSettings,
  getPointGroup,
  projectNormalToStereo,
  resolveSymmetry,
} from '../index';
import type {
  CrystalSystem,
  GreatCircleTrace,
  LatticeData,
  MillerIndices,
  PointGroupSymbol,
  SimpleFormInput,
  SymmetryAxisProjection,
  SymmetrySetting,
  Vec3,
} from '../index';

const DEG_TO_RAD = Math.PI / 180;
const GEOM_TOL = 1e-9;

const CUBIC_LATTICE = buildLattice({
  a: 5.64,
  b: 5.64,
  c: 5.64,
  alpha: 90,
  beta: 90,
  gamma: 90,
});

const TETRAGONAL_LATTICE = buildLattice({
  a: 4.5937,
  b: 4.5937,
  c: 2.9587,
  alpha: 90,
  beta: 90,
  gamma: 90,
});

const ORTHORHOMBIC_LATTICE = buildLattice({
  a: 17.083,
  b: 9.738,
  c: 9.335,
  alpha: 90,
  beta: 90,
  gamma: 90,
});

const HEX_LATTICE = buildLattice({
  a: 9.21,
  b: 9.21,
  c: 9.19,
  alpha: 90,
  beta: 90,
  gamma: 120,
});

const TOURMALINE_LATTICE = buildLattice({
  a: 15.951,
  b: 15.951,
  c: 7.24,
  alpha: 90,
  beta: 90,
  gamma: 120,
});

const GYPSUM_UNIQUE_B_LATTICE = buildLattice({
  a: 5.679,
  b: 15.202,
  c: 6.522,
  alpha: 90,
  beta: 118.43,
  gamma: 90,
});

const MONOCLINIC_UNIQUE_C_LATTICE = buildLattice({
  a: 5.1,
  b: 6.2,
  c: 7.3,
  alpha: 90,
  beta: 90,
  gamma: 114,
});

const ALBITE_TRICLINIC_LATTICE = buildLattice({
  a: 8.138,
  b: 12.789,
  c: 7.156,
  alpha: 94.33,
  beta: 116.57,
  gamma: 87.65,
});

function sampleLatticeForSystem(
  system: CrystalSystem,
  setting: SymmetrySetting,
): LatticeData {
  switch (system) {
    case 'triclinic':
      return ALBITE_TRICLINIC_LATTICE;
    case 'monoclinic':
      return setting === 'unique_c'
        ? MONOCLINIC_UNIQUE_C_LATTICE
        : GYPSUM_UNIQUE_B_LATTICE;
    case 'orthorhombic':
      return ORTHORHOMBIC_LATTICE;
    case 'tetragonal':
      return TETRAGONAL_LATTICE;
    case 'trigonal':
    case 'hexagonal':
      return HEX_LATTICE;
    case 'cubic':
      return CUBIC_LATTICE;
  }
}

function makeForm(
  id: string,
  hkl: MillerIndices,
  distance: number,
  color: string = '#3b82f6',
  visible: boolean = true,
): SimpleFormInput {
  return { id, hkl, distance, color, visible };
}

function dotVec3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function normalizeVec3(v: Vec3): Vec3 {
  const len = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / len, v[1] / len, v[2] / len];
}

/**
 * Обратная стереопроекция точки `(x, y)` единичного круга (`x^2 + y^2 <= 1`)
 * на верхнюю полусферу `v_z >= 0` в установке `(+Z в центре, +X вниз -> y, +Y вправо -> x)`.
 */
function inverseStereoUpper(pt: readonly [number, number]): Vec3 {
  const [x, y] = pt;
  const rSq = x * x + y * y;
  const denom = 1 + rSq;
  return [(2 * y) / denom, (2 * x) / denom, (1 - rSq) / denom];
}

function assertNoNegativeZero(value: number): void {
  if (value === 0) {
    expect(Object.is(value, 0)).toBe(true);
  }
}

function summarizeAxes(
  axes: readonly SymmetryAxisProjection[],
): Readonly<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const axis of axes) {
    const key = axis.isRotoinversion ? `-${axis.order}` : `${axis.order}`;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

describe('src/core/projection — базовая геометрия projectNormalToStereo', () => {
  it('точно проецирует координатные направления ±Z, ±Y, ±X без знакового нуля (-0)', () => {
    const cardinalCases: readonly {
      readonly normal: Vec3;
      readonly x: number;
      readonly y: number;
      readonly rho: number;
      readonly phi: number;
      readonly hemisphere: 'upper' | 'lower' | 'equator';
    }[] = [
      { normal: [0, 0, 1], x: 0, y: 0, rho: 0, phi: 0, hemisphere: 'upper' },
      { normal: [0, 0, -1], x: 0, y: 0, rho: 180, phi: 0, hemisphere: 'lower' },
      { normal: [0, 1, 0], x: 1, y: 0, rho: 90, phi: 0, hemisphere: 'equator' },
      { normal: [1, 0, 0], x: 0, y: 1, rho: 90, phi: 90, hemisphere: 'equator' },
      {
        normal: [0, -1, 0],
        x: -1,
        y: 0,
        rho: 90,
        phi: 180,
        hemisphere: 'equator',
      },
      {
        normal: [-1, 0, 0],
        x: 0,
        y: -1,
        rho: 90,
        phi: 270,
        hemisphere: 'equator',
      },
    ];

    for (const item of cardinalCases) {
      const p = projectNormalToStereo(item.normal);
      expect(p.x).toBeCloseTo(item.x, 12);
      expect(p.y).toBeCloseTo(item.y, 12);
      expect(p.rho).toBeCloseTo(item.rho, 12);
      expect(p.phi).toBeCloseTo(item.phi, 12);
      expect(p.hemisphere).toBe(item.hemisphere);

      assertNoNegativeZero(p.x);
      assertNoNegativeZero(p.y);
      assertNoNegativeZero(p.rho);
      assertNoNegativeZero(p.phi);
    }
  });

  it('точно вычисляет углы rho, phi и радиус r = tan(rho / 2) для наклонной грани (1, 1, 1) в кубе', () => {
    const upper111 = computePlane(CUBIC_LATTICE, [1, 1, 1]);
    const pUpper = projectNormalToStereo(upper111.normal);

    const expectedRho = Math.acos(1 / Math.sqrt(3)) / DEG_TO_RAD;
    const expectedRadius = Math.tan((expectedRho * DEG_TO_RAD) / 2);

    expect(pUpper.hemisphere).toBe('upper');
    expect(pUpper.rho).toBeCloseTo(54.735610317245346, 9);
    expect(pUpper.rho).toBeCloseTo(expectedRho, 12);
    expect(pUpper.phi).toBeCloseTo(45, 12);
    expect(Math.hypot(pUpper.x, pUpper.y)).toBeCloseTo(expectedRadius, 12);
    expect(pUpper.x).toBeCloseTo(pUpper.y, 12);
    expect(pUpper.x).toBeGreaterThan(0);

    // Масштабирование вектора нормали не меняет проекцию
    const pScaled = projectNormalToStereo([3.5, 3.5, 3.5]);
    expect(pScaled.x).toBeCloseTo(pUpper.x, 12);
    expect(pScaled.y).toBeCloseTo(pUpper.y, 12);
    expect(pScaled.rho).toBeCloseTo(pUpper.rho, 12);
    expect(pScaled.phi).toBeCloseTo(pUpper.phi, 12);

    // Нижняя грань (1, 1, -1) попадает в ту же точку (x, y) с rho = 180° - 54.7356°
    const lower111 = computePlane(CUBIC_LATTICE, [1, 1, -1]);
    const pLower = projectNormalToStereo(lower111.normal);
    expect(pLower.hemisphere).toBe('lower');
    expect(pLower.rho).toBeCloseTo(180 - expectedRho, 12);
    expect(pLower.phi).toBeCloseTo(45, 12);
    expect(pLower.x).toBeCloseTo(pUpper.x, 12);
    expect(pLower.y).toBeCloseTo(pUpper.y, 12);
  });
});

describe('src/core/projection — большие круги computeGreatCircleTrace и пояса computeZoneCircle', () => {
  function assertValidInclinedArc(
    trace: GreatCircleTrace,
    planeNormal: Vec3,
  ): void {
    expect(trace.kind).toBe('arc');
    if (trace.kind !== 'arc') {
      return;
    }

    const unitM = normalizeVec3(planeNormal);
    expect(trace.largeArcFlag).toBe(0);
    expect(trace.sweepFlag).toBe(1);
    expect(trace.radius).toBeGreaterThan(1);

    // start и end обязаны лежать на единичной окружности и на окружности дуги (cx, cy, radius)
    expect(Math.hypot(trace.start[0], trace.start[1])).toBeCloseTo(1, 9);
    expect(Math.hypot(trace.end[0], trace.end[1])).toBeCloseTo(1, 9);
    expect(
      Math.hypot(trace.start[0] - trace.cx, trace.start[1] - trace.cy),
    ).toBeCloseTo(trace.radius, 9);
    expect(
      Math.hypot(trace.end[0] - trace.cx, trace.end[1] - trace.cy),
    ).toBeCloseTo(trace.radius, 9);

    // midpoint лежит на окружности дуги и строго внутри единичного круга
    expect(
      Math.hypot(trace.midpoint[0] - trace.cx, trace.midpoint[1] - trace.cy),
    ).toBeCloseTo(trace.radius, 9);
    expect(Math.hypot(trace.midpoint[0], trace.midpoint[1])).toBeLessThan(
      1 - 1e-6,
    );

    // Проверка знака обхода SVG sweepFlag = 1: (start - C) x (end - C) > 0
    const cross =
      (trace.start[0] - trace.cx) * (trace.end[1] - trace.cy) -
      (trace.start[1] - trace.cy) * (trace.end[0] - trace.cx);
    expect(cross).toBeGreaterThan(0);

    // Обратная стереопроекция start, midpoint, end и промежуточных точек дуги ортогональна нормали и имеет v_z >= 0
    const samplePoints: (readonly [number, number])[] = [
      trace.start,
      trace.midpoint,
      trace.end,
    ];

    const angleStart = Math.atan2(
      trace.start[1] - trace.cy,
      trace.start[0] - trace.cx,
    );
    const angleEnd = Math.atan2(
      trace.end[1] - trace.cy,
      trace.end[0] - trace.cx,
    );
    let positiveDelta = angleEnd - angleStart;
    if (positiveDelta < 0) {
      positiveDelta += 2 * Math.PI;
    }
    expect(positiveDelta).toBeGreaterThan(0);
    expect(positiveDelta).toBeLessThan(Math.PI);

    for (const frac of [0.2, 0.35, 0.5, 0.75]) {
      const ang = angleStart + frac * positiveDelta;
      samplePoints.push([
        trace.cx + trace.radius * Math.cos(ang),
        trace.cy + trace.radius * Math.sin(ang),
      ]);
    }

    for (const pt of samplePoints) {
      const v3d = inverseStereoUpper(pt);
      expect(Math.hypot(v3d[0], v3d[1], v3d[2])).toBeCloseTo(1, 9);
      expect(v3d[2]).toBeGreaterThanOrEqual(-GEOM_TOL);
      expect(Math.abs(dotVec3(v3d, unitM))).toBeLessThanOrEqual(GEOM_TOL);
    }
  }

  it('возвращает kind: "circle" для горизонтальной плоскости (0, 0, ±1) и пояса [0, 0, 1]', () => {
    expect(computeGreatCircleTrace([0, 0, 1])).toEqual({
      kind: 'circle',
      cx: 0,
      cy: 0,
      radius: 1,
    });
    expect(computeGreatCircleTrace([0, 0, -5])).toEqual({
      kind: 'circle',
      cx: 0,
      cy: 0,
      radius: 1,
    });
    expect(computeZoneCircle(CUBIC_LATTICE, [0, 0, 1])).toEqual({
      kind: 'circle',
      cx: 0,
      cy: 0,
      radius: 1,
    });
  });

  it('возвращает канонизированный kind: "diameter" для вертикальных плоскостей (1, 0, 0) и (0, 1, 0)', () => {
    const traceXPos = computeGreatCircleTrace([1, 0, 0]);
    const traceXNeg = computeGreatCircleTrace([-1, 0, 0]);
    expect(traceXPos).toEqual({
      kind: 'diameter',
      start: [1, 0],
      end: [-1, 0],
    });
    expect(traceXNeg).toEqual(traceXPos);

    const traceYPos = computeGreatCircleTrace([0, 1, 0]);
    const traceYNeg = computeGreatCircleTrace([0, -1, 0]);
    expect(traceYPos).toEqual({
      kind: 'diameter',
      start: [0, 1],
      end: [0, -1],
    });
    expect(traceYNeg).toEqual(traceYPos);
  });

  it('строит точную дугу kind: "arc" для наклонной плоскости, пояса [1, 1, 1] в кубе и пояса [1, 0, 1] в моноклинном Гипсе', () => {
    const m45: Vec3 = [0, Math.SQRT1_2, Math.SQRT1_2];
    const trace45 = computeGreatCircleTrace(m45);
    assertValidInclinedArc(trace45, m45);
    if (trace45.kind === 'arc') {
      expect(trace45.cx).toBeCloseTo(1, 9);
      expect(trace45.cy).toBeCloseTo(0, 9);
      expect(trace45.radius).toBeCloseTo(Math.SQRT2, 9);
      expect(trace45.midpoint[0]).toBeCloseTo(-(Math.SQRT2 - 1), 9);
      expect(trace45.midpoint[1]).toBeCloseTo(0, 9);
    }

    const cubicZone111 = computeZoneCircle(CUBIC_LATTICE, [1, 1, 1]);
    const cubicAxis111 = directToCartesian(CUBIC_LATTICE, [1, 1, 1]);
    assertValidInclinedArc(cubicZone111, cubicAxis111);

    // Кратные и противоположные индексы оси пояса дают идентичную дугу
    expect(computeZoneCircle(CUBIC_LATTICE, [-2, -2, -2])).toEqual(cubicZone111);

    // Косоугольный пояс [1, 0, 1] в моноклинном Гипсе (beta = 118.43°)
    const gypsumZone101 = computeZoneCircle(GYPSUM_UNIQUE_B_LATTICE, [1, 0, 1]);
    const gypsumAxis101 = directToCartesian(GYPSUM_UNIQUE_B_LATTICE, [1, 0, 1]);
    assertValidInclinedArc(gypsumZone101, gypsumAxis101);

    // Все верхние и экваториальные полюсы граней с h*1 + k*0 + l*1 = 0 обязаны лежать точно на дуге пояса
    if (gypsumZone101.kind === 'arc') {
      const zoneFaces: readonly MillerIndices[] = [
        [0, 1, 0],
        [0, -1, 0],
        [-1, 0, 1],
        [-1, 1, 1],
        [-1, -2, 1],
      ];
      for (const hkl of zoneFaces) {
        const plane = computePlane(GYPSUM_UNIQUE_B_LATTICE, hkl);
        expect(plane.normal[2]).toBeGreaterThanOrEqual(-1e-12);
        const pole = projectNormalToStereo(plane.normal);
        const distToArcCenter = Math.hypot(
          pole.x - gypsumZone101.cx,
          pole.y - gypsumZone101.cy,
        );
        expect(distToArcCenter).toBeCloseTo(gypsumZone101.radius, 8);
      }
    }
  });
});

describe('src/core/projection — таблица элементов симметрии extractSymmetryElements по всем 7 сингониям', () => {
  it('точно извлекает оси (с иерархией 6 > -6 > 4 > -4 > -3 > 3 > 2) и плоскости m на ключевых классах всех 7 сингоний', () => {
    const cases: readonly {
      readonly label: string;
      readonly symbol: PointGroupSymbol;
      readonly setting?: SymmetrySetting;
      readonly lattice: LatticeData;
      readonly expectedAxes: Readonly<Record<string, number>>;
      readonly expectedMirrors: number;
      readonly expectedCircleMirrors: number;
    }[] = [
      {
        label: '1 (triclinic)',
        symbol: '1',
        lattice: ALBITE_TRICLINIC_LATTICE,
        expectedAxes: {},
        expectedMirrors: 0,
        expectedCircleMirrors: 0,
      },
      {
        label: '-1 (triclinic)',
        symbol: '-1',
        lattice: ALBITE_TRICLINIC_LATTICE,
        expectedAxes: {},
        expectedMirrors: 0,
        expectedCircleMirrors: 0,
      },
      {
        label: '2/m (unique_b)',
        symbol: '2/m',
        setting: 'unique_b',
        lattice: GYPSUM_UNIQUE_B_LATTICE,
        expectedAxes: { '2': 1 },
        expectedMirrors: 1,
        expectedCircleMirrors: 0,
      },
      {
        label: '2/m (unique_c)',
        symbol: '2/m',
        setting: 'unique_c',
        lattice: MONOCLINIC_UNIQUE_C_LATTICE,
        expectedAxes: { '2': 1 },
        expectedMirrors: 1,
        expectedCircleMirrors: 1,
      },
      {
        label: 'm (unique_c)',
        symbol: 'm',
        setting: 'unique_c',
        lattice: MONOCLINIC_UNIQUE_C_LATTICE,
        expectedAxes: {},
        expectedMirrors: 1,
        expectedCircleMirrors: 1,
      },
      {
        label: 'mmm (orthorhombic)',
        symbol: 'mmm',
        lattice: ORTHORHOMBIC_LATTICE,
        expectedAxes: { '2': 3 },
        expectedMirrors: 3,
        expectedCircleMirrors: 1,
      },
      {
        label: '4/mmm (tetragonal)',
        symbol: '4/mmm',
        lattice: TETRAGONAL_LATTICE,
        expectedAxes: { '4': 1, '2': 4 },
        expectedMirrors: 5,
        expectedCircleMirrors: 1,
      },
      {
        label: '-42m (tetragonal)',
        symbol: '-42m',
        setting: '-42m',
        lattice: TETRAGONAL_LATTICE,
        expectedAxes: { '-4': 1, '2': 2 },
        expectedMirrors: 2,
        expectedCircleMirrors: 0,
      },
      {
        label: '3m (3m1, trigonal)',
        symbol: '3m',
        setting: '3m1',
        lattice: HEX_LATTICE,
        expectedAxes: { '3': 1 },
        expectedMirrors: 3,
        expectedCircleMirrors: 0,
      },
      {
        label: '3m (31m, trigonal)',
        symbol: '3m',
        setting: '31m',
        lattice: HEX_LATTICE,
        expectedAxes: { '3': 1 },
        expectedMirrors: 3,
        expectedCircleMirrors: 0,
      },
      {
        label: '-3m (-3m1, trigonal)',
        symbol: '-3m',
        setting: '-3m1',
        lattice: HEX_LATTICE,
        expectedAxes: { '-3': 1, '2': 3 },
        expectedMirrors: 3,
        expectedCircleMirrors: 0,
      },
      {
        label: '-6m2 (hexagonal)',
        symbol: '-6m2',
        setting: '-6m2',
        lattice: HEX_LATTICE,
        expectedAxes: { '-6': 1, '2': 3 },
        expectedMirrors: 4,
        expectedCircleMirrors: 1,
      },
      {
        label: '6/mmm (hexagonal)',
        symbol: '6/mmm',
        lattice: HEX_LATTICE,
        expectedAxes: { '6': 1, '2': 6 },
        expectedMirrors: 7,
        expectedCircleMirrors: 1,
      },
      {
        label: '23 (cubic)',
        symbol: '23',
        lattice: CUBIC_LATTICE,
        expectedAxes: { '3': 4, '2': 3 },
        expectedMirrors: 0,
        expectedCircleMirrors: 0,
      },
      {
        label: 'm-3 (cubic)',
        symbol: 'm-3',
        lattice: CUBIC_LATTICE,
        expectedAxes: { '-3': 4, '2': 3 },
        expectedMirrors: 3,
        expectedCircleMirrors: 1,
      },
      {
        label: '432 (cubic)',
        symbol: '432',
        lattice: CUBIC_LATTICE,
        expectedAxes: { '4': 3, '3': 4, '2': 6 },
        expectedMirrors: 0,
        expectedCircleMirrors: 0,
      },
      {
        label: '-43m (cubic)',
        symbol: '-43m',
        lattice: CUBIC_LATTICE,
        expectedAxes: { '-4': 3, '3': 4 },
        expectedMirrors: 6,
        expectedCircleMirrors: 0,
      },
      {
        label: 'm-3m (cubic)',
        symbol: 'm-3m',
        lattice: CUBIC_LATTICE,
        expectedAxes: { '4': 3, '-3': 4, '2': 6 },
        expectedMirrors: 9,
        expectedCircleMirrors: 1,
      },
    ];

    for (const item of cases) {
      const pg = getPointGroup(item.symbol, item.setting);
      const { mirrorPlanes, rotationAxes } = extractSymmetryElements(
        item.lattice,
        pg,
      );

      expect(summarizeAxes(rotationAxes), item.label).toEqual(
        item.expectedAxes,
      );
      expect(mirrorPlanes, item.label).toHaveLength(item.expectedMirrors);
      expect(
        mirrorPlanes.filter((m) => m.trace.kind === 'circle'),
        item.label,
      ).toHaveLength(item.expectedCircleMirrors);
    }
  });

  it('различает ориентацию осей и диаметров плоскостей m в 2/m (unique_b vs unique_c) и в 3m (3m1 vs 31m)', () => {
    // 2/m unique_b: экваториальная ось 2 вдоль +Y -> (x=1, y=0) и вертикальная плоскость m (diameter)
    const monoB = extractSymmetryElements(
      GYPSUM_UNIQUE_B_LATTICE,
      getPointGroup('2/m', 'unique_b'),
    );
    expect(monoB.rotationAxes).toHaveLength(1);
    expect(monoB.rotationAxes[0]).toEqual({
      order: 2,
      isRotoinversion: false,
      direction: [0, 1, 0],
      x: 1,
      y: 0,
      isEquatorial: true,
    });
    expect(monoB.mirrorPlanes).toHaveLength(1);
    expect(monoB.mirrorPlanes[0].trace.kind).toBe('diameter');

    // 2/m unique_c: вертикальная ось 2 вдоль +Z -> (x=0, y=0) и горизонтальная плоскость m (circle)
    const monoC = extractSymmetryElements(
      MONOCLINIC_UNIQUE_C_LATTICE,
      getPointGroup('2/m', 'unique_c'),
    );
    expect(monoC.rotationAxes).toHaveLength(1);
    expect(monoC.rotationAxes[0]).toEqual({
      order: 2,
      isRotoinversion: false,
      direction: [0, 0, 1],
      x: 0,
      y: 0,
      isEquatorial: false,
    });
    expect(monoC.mirrorPlanes).toHaveLength(1);
    expect(monoC.mirrorPlanes[0].trace).toEqual({
      kind: 'circle',
      cx: 0,
      cy: 0,
      radius: 1,
    });

    // 3m1 vs 31m: по 3 вертикальные плоскости m, развёрнутые на 30° друг относительно друга
    const sym3m1 = extractSymmetryElements(
      HEX_LATTICE,
      getPointGroup('3m', '3m1'),
    );
    const sym31m = extractSymmetryElements(
      HEX_LATTICE,
      getPointGroup('3m', '31m'),
    );

    const angles3m1 = sym3m1.mirrorPlanes
      .map((m) => {
        expect(m.trace.kind).toBe('diameter');
        if (m.trace.kind !== 'diameter') {
          return 0;
        }
        return Math.round(
          (Math.atan2(m.trace.start[1], m.trace.start[0]) / DEG_TO_RAD) * 1000,
        ) / 1000;
      })
      .sort((a, b) => a - b);

    const angles31m = sym31m.mirrorPlanes
      .map((m) => {
        expect(m.trace.kind).toBe('diameter');
        if (m.trace.kind !== 'diameter') {
          return 0;
        }
        return Math.round(
          (Math.atan2(m.trace.start[1], m.trace.start[0]) / DEG_TO_RAD) * 1000,
        ) / 1000;
      })
      .sort((a, b) => a - b);

    expect(angles3m1).toEqual([-60, 0, 60]);
    expect(angles31m).toEqual([-30, 30, 90]);
  });

  it('проходит сквозную проверку инвариантов элементов симметрии на всех 42 установках 32 точечных групп', () => {
    for (const symbol of POINT_GROUP_LIST) {
      for (const setting of getAvailableSettings(symbol)) {
        const pg = getPointGroup(symbol, setting);
        const lattice = sampleLatticeForSystem(pg.system, setting);
        const { mirrorPlanes, rotationAxes } = extractSymmetryElements(
          lattice,
          pg,
        );

        for (const axis of rotationAxes) {
          expect(
            Math.hypot(
              axis.direction[0],
              axis.direction[1],
              axis.direction[2],
            ),
          ).toBeCloseTo(1, 9);
          assertNoNegativeZero(axis.x);
          assertNoNegativeZero(axis.y);

          if (axis.isEquatorial) {
            expect(Math.hypot(axis.x, axis.y)).toBeCloseTo(1, 9);
          } else {
            expect(axis.direction[2]).toBeGreaterThan(1e-6);
            expect(Math.hypot(axis.x, axis.y)).toBeLessThan(1);
          }
        }

        for (const mirror of mirrorPlanes) {
          expect(
            Math.hypot(
              mirror.normal[0],
              mirror.normal[1],
              mirror.normal[2],
            ),
          ).toBeCloseTo(1, 9);
        }
      }
    }
  });
});

describe('src/core/projection — сквозные тесты buildStereoProjection с buildWulffMesh', () => {
  const m3m = getPointGroup('m-3m');

  it('корректно спаривает полюсы (0,0,±1) и (1,1,±1) в displaySymbol: "both" для комбинации куб + октаэдр в m-3m', () => {
    const planes = expandFormsToPlanes(CUBIC_LATTICE, m3m, [
      makeForm('cube', [1, 0, 0], 1.0, '#3b82f6'),
      makeForm('oct', [1, 1, 1], 1.2, '#f59e0b'),
    ]);
    const mesh = buildWulffMesh(planes);
    const stereo = buildStereoProjection(CUBIC_LATTICE, m3m, planes, mesh);

    expect(stereo.poles).toHaveLength(14);
    expect(stereo.mirrorPlanes).toHaveLength(9);
    expect(stereo.rotationAxes).toHaveLength(13);

    for (const pole of stereo.poles) {
      expect(pole.isPresentOnMesh).toBe(true);
      expect(pole.faceIndex).not.toBeNull();
      expect(pole.faceArea).toBeGreaterThan(0);
      expect(pole.faceArea).toBeCloseTo(mesh.faces[pole.faceIndex!].area, 12);
    }

    // Экваториальные грани куба (4 шт.) не имеют пары и получают displaySymbol === 'equator'
    const equatorialCubePoles = stereo.poles.filter(
      (p) => p.hemisphere === 'equator',
    );
    expect(equatorialCubePoles).toHaveLength(4);
    for (const eqPole of equatorialCubePoles) {
      expect(eqPole.displaySymbol).toBe('equator');
      expect(eqPole.pairedPoleIndex).toBeNull();
    }

    // Явная проверка пар (0, 0, 1)/(0, 0, -1) и (1, 1, 1)/(1, 1, -1)
    const pole001 = stereo.poles.find(
      (p) => p.hkl[0] === 0 && p.hkl[1] === 0 && p.hkl[2] === 1,
    );
    const pole00m1 = stereo.poles.find(
      (p) => p.hkl[0] === 0 && p.hkl[1] === 0 && p.hkl[2] === -1,
    );
    expect(pole001).toBeDefined();
    expect(pole00m1).toBeDefined();
    expect(pole001!.displaySymbol).toBe('both');
    expect(pole00m1!.displaySymbol).toBe('both');
    expect(pole001!.pairedPoleIndex).toBe(pole00m1!.poleIndex);
    expect(pole00m1!.pairedPoleIndex).toBe(pole001!.poleIndex);

    const pole111 = stereo.poles.find(
      (p) => p.hkl[0] === 1 && p.hkl[1] === 1 && p.hkl[2] === 1,
    );
    const pole11m1 = stereo.poles.find(
      (p) => p.hkl[0] === 1 && p.hkl[1] === 1 && p.hkl[2] === -1,
    );
    expect(pole111).toBeDefined();
    expect(pole11m1).toBeDefined();
    expect(pole111!.displaySymbol).toBe('both');
    expect(pole11m1!.displaySymbol).toBe('both');
    expect(pole111!.pairedPoleIndex).toBe(pole11m1!.poleIndex);
    expect(pole11m1!.pairedPoleIndex).toBe(pole111!.poleIndex);

    // Без передачи mesh полюсы помечаются isPresentOnMesh: true, faceIndex: null, faceArea: 0
    const stereoWithoutMesh = buildStereoProjection(CUBIC_LATTICE, m3m, planes);
    expect(stereoWithoutMesh.poles).toHaveLength(14);
    for (const pole of stereoWithoutMesh.poles) {
      expect(pole.isPresentOnMesh).toBe(true);
      expect(pole.faceIndex).toBeNull();
      expect(pole.faceArea).toBe(0);
    }
  });

  it('сохраняет полюсы поглощённой формы (октаэдр D = 2.0 при кубе D = 1.0) с isPresentOnMesh: false, faceIndex: null, faceArea: 0', () => {
    const planes = expandFormsToPlanes(CUBIC_LATTICE, m3m, [
      makeForm('cube', [1, 0, 0], 1.0),
      makeForm('absorbed-oct', [1, 1, 1], 2.0),
    ]);
    const mesh = buildWulffMesh(planes);
    expect(mesh.degenerateFormIds).toEqual(['absorbed-oct']);

    const stereo = buildStereoProjection(CUBIC_LATTICE, m3m, planes, mesh);
    expect(stereo.poles).toHaveLength(14);

    const cubePoles = stereo.poles.filter((p) => p.formId === 'cube');
    const absorbedOctPoles = stereo.poles.filter(
      (p) => p.formId === 'absorbed-oct',
    );
    expect(cubePoles).toHaveLength(6);
    expect(absorbedOctPoles).toHaveLength(8);

    for (const p of cubePoles) {
      expect(p.isPresentOnMesh).toBe(true);
      expect(p.faceIndex).not.toBeNull();
      expect(p.faceArea).toBeCloseTo(4, 9);
    }

    for (const p of absorbedOctPoles) {
      expect(p.isPresentOnMesh).toBe(false);
      expect(p.faceIndex).toBeNull();
      expect(p.faceArea).toBe(0);
      expect(p.displaySymbol).toBe('both');
      expect(p.pairedPoleIndex).not.toBeNull();
    }
  });

  it('строит стереопроекцию полярного Турмалина (#160 R3m, 3m1) с 3 нижними полюсами {2, 0, -1} (без both) и 6 экваториальными {1, 1, 0}', () => {
    const tourmalineSym = resolveSymmetry(160);
    const planes = expandFormsToPlanes(
      TOURMALINE_LATTICE,
      tourmalineSym.pointGroup,
      [
        makeForm('lower-pyr', [2, 0, -1], 1.0, '#10b981'),
        makeForm('prism', [1, 1, 0], 1.0, '#6366f1'),
      ],
    );
    const mesh = buildWulffMesh(planes);
    const stereo = buildStereoProjection(
      TOURMALINE_LATTICE,
      tourmalineSym.pointGroup,
      planes,
      mesh,
    );

    expect(stereo.poles).toHaveLength(9);
    expect(stereo.poles.some((p) => p.displaySymbol === 'both')).toBe(false);

    const lowerPyramidPoles = stereo.poles.filter(
      (p) => p.formId === 'lower-pyr',
    );
    expect(lowerPyramidPoles).toHaveLength(3);
    for (const p of lowerPyramidPoles) {
      expect(p.hemisphere).toBe('lower');
      expect(p.displaySymbol).toBe('lower');
      expect(p.pairedPoleIndex).toBeNull();
      expect(p.rho).toBeGreaterThan(90);
      expect(p.isPresentOnMesh).toBe(true);
      expect(p.faceArea).toBeGreaterThan(0);
    }

    const prismPoles = stereo.poles.filter((p) => p.formId === 'prism');
    expect(prismPoles).toHaveLength(6);
    for (const p of prismPoles) {
      expect(p.hemisphere).toBe('equator');
      expect(p.displaySymbol).toBe('equator');
      expect(p.pairedPoleIndex).toBeNull();
      expect(p.rho).toBeCloseTo(90, 9);
      expect(Math.hypot(p.x, p.y)).toBeCloseTo(1, 9);
      expect(p.isPresentOnMesh).toBe(true);
      expect(p.faceArea).toBeGreaterThan(0);
    }
  });
});

describe('src/core/projection — негативные сценарии и валидация ошибок', () => {
  it('выбрасывает Error на нулевых, вырожденных и неконечных векторах нормалей и поясах', () => {
    const invalidVectors: readonly Vec3[] = [
      [0, 0, 0],
      [1e-12, 0, 0],
      [Number.NaN, 0, 1],
      [0, Number.POSITIVE_INFINITY, 0],
      [Number.NEGATIVE_INFINITY, 1, 0],
    ];

    for (const vec of invalidVectors) {
      expect(() => projectNormalToStereo(vec)).toThrow();
      expect(() => computeGreatCircleTrace(vec)).toThrow();
    }

    expect(() => computeZoneCircle(CUBIC_LATTICE, [0, 0, 0])).toThrow();
    expect(() => computeZoneCircle(CUBIC_LATTICE, [1.5, 0, 0])).toThrow();
    expect(() =>
      computeZoneCircle(CUBIC_LATTICE, [0, Number.NaN, 1]),
    ).toThrow();
    expect(() =>
      computeZoneCircle(CUBIC_LATTICE, [Number.POSITIVE_INFINITY, 1, 0]),
    ).toThrow();

    expect(() =>
      buildStereoProjection(CUBIC_LATTICE, getPointGroup('m-3m'), [
        {
          formId: 'bad',
          hkl: [1, 0, 0],
          normal: [0, 0, 0],
          distance: 1,
          color: '#000000',
        },
      ]),
    ).toThrow();
  });
});