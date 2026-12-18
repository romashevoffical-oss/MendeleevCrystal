import { describe, expect, it } from 'vitest';
import {
  buildLattice,
  computeGreatCircleTrace,
  computeZoneCircle,
} from '../../core/index';
import type { CrystalSystem, GreatCircleTrace } from '../../core/index';
import {
  DEFAULT_VIEWER_3D_SETTINGS,
  DEFAULT_VIEWER_STEREO_SETTINGS,
} from '../types';
import type {
  CameraPresetView,
  CameraProjectionMode,
  ViewerHighlightState,
  ZoneOverlayItem,
} from '../types';
import {
  formatPoleLabel,
  formatSvgNumber,
  generateWulffNet,
  traceToSvgPath,
} from '../wulffNet';

const DEG_TO_RAD = Math.PI / 180;

describe('Контракты и значения по умолчанию слоя src/viewer/types.ts', () => {
  it('экспортирует корректные настройки по умолчанию для 3D и стереограммы', () => {
    const mode: CameraProjectionMode = DEFAULT_VIEWER_3D_SETTINGS.cameraMode;
    const preset: CameraPresetView = 'isometric';
    const zone: ZoneOverlayItem = {
      id: 'zone-001',
      uvw: [0, 0, 1],
      color: '#0ea5e9',
      visible: true,
    };
    const highlight: ViewerHighlightState = {
      hoveredPoleIndex: null,
      selectedPoleIndex: 0,
    };

    expect(mode).toBe('orthographic');
    expect(preset).toBe('isometric');
    expect(zone.uvw).toEqual([0, 0, 1]);
    expect(highlight.selectedPoleIndex).toBe(0);

    expect(DEFAULT_VIEWER_3D_SETTINGS).toEqual({
      cameraMode: 'orthographic',
      showAxes: true,
      showEdges: true,
      showFaceNormals: false,
      transparentFaces: false,
      faceOpacity: 0.88,
      highlightEquivalentForm: true,
    });

    expect(DEFAULT_VIEWER_STEREO_SETTINGS).toEqual({
      showWulffNet: true,
      showSymmetryElements: true,
      showZoneArcs: true,
      showAbsorbedPoles: false,
      showPoleLabels: false,
      useBravaisMillerLabels: true,
      negativeIndexStyle: 'overline',
    });
  });
});

describe('formatSvgNumber', () => {
  it('округляет до 4 знаков по умолчанию и удаляет -0 и хвостовые нули', () => {
    expect(formatSvgNumber(120)).toBe('120');
    expect(formatSvgNumber(120.00001)).toBe('120');
    expect(formatSvgNumber(0.5)).toBe('0.5');
    expect(formatSvgNumber(12.34567)).toBe('12.3457');
    expect(formatSvgNumber(-0)).toBe('0');
    expect(formatSvgNumber(-1e-9)).toBe('0');
    expect(formatSvgNumber(120, 0)).toBe('120');
    expect(formatSvgNumber(-0.001, 0)).toBe('0');
  });

  it('отклоняет неконечные значения и некорректную точность decimals', () => {
    expect(() => formatSvgNumber(Number.NaN)).toThrow();
    expect(() => formatSvgNumber(Number.POSITIVE_INFINITY)).toThrow();
    expect(() => formatSvgNumber(10, -1)).toThrow();
    expect(() => formatSvgNumber(10, 1.5)).toThrow();
  });
});

describe('traceToSvgPath', () => {
  const R = 200;

  it('строит замкнутую окружность из двух полудуг для горизонтального следа (circle)', () => {
    const circleTrace = computeGreatCircleTrace([0, 0, 1]);
    expect(circleTrace.kind).toBe('circle');

    const pathD = traceToSvgPath(circleTrace, R);
    expect(pathD).toBe(
      'M -200 0 A 200 200 0 1 1 200 0 A 200 200 0 1 1 -200 0 Z',
    );
  });

  it('масштабирует диаметр единичного круга на R = 200 для вертикальных плоскостей (diameter)', () => {
    // Плоскость X = 0 (нормаль [1, 0, 0]) проходит вдоль оси Y (горизонтальная ось +X_svg)
    const traceX = computeGreatCircleTrace([1, 0, 0]);
    expect(traceX.kind).toBe('diameter');
    expect(traceToSvgPath(traceX, R)).toBe('M 200 0 L -200 0');

    // Плоскость Y = 0 (нормаль [0, 1, 0]) проходит вдоль оси X (вертикальная ось +Y_svg)
    const traceY = computeGreatCircleTrace([0, 1, 0]);
    expect(traceY.kind).toBe('diameter');
    expect(traceToSvgPath(traceY, R)).toBe('M 0 200 L 0 -200');

    const traceDiag = computeGreatCircleTrace([1, 1, 0]);
    expect(traceDiag.kind).toBe('diameter');
    const match =
      /^M (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?) L (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)$/.exec(
        traceToSvgPath(traceDiag, R),
      );
    expect(match).not.toBeNull();
    const [, x1Str, y1Str, x2Str, y2Str] = match!;
    const x1 = Number(x1Str);
    const y1 = Number(y1Str);
    const x2 = Number(x2Str);
    const y2 = Number(y2Str);
    expect(Math.hypot(x1, y1)).toBeCloseTo(R, 3);
    expect(Math.hypot(x2, y2)).toBeCloseTo(R, 3);
    expect(x1).toBeCloseTo(-x2, 4);
    expect(y1).toBeCloseTo(-y2, 4);
  });

  it('корректно масштабирует дугу наклонного большого круга (arc) и сохраняет sweepFlag (0 и 1)', () => {
    const lattice = buildLattice({
      a: 5,
      b: 5,
      c: 5,
      alpha: 90,
      beta: 90,
      gamma: 90,
    });
    const arcPos = computeGreatCircleTrace([1, 0, 1]);
    const arcNeg = computeGreatCircleTrace([-1, 0, 1]);
    const zoneArc = computeZoneCircle(lattice, [1, 1, 1]);

    expect(arcPos.kind).toBe('arc');
    expect(arcNeg.kind).toBe('arc');
    expect(zoneArc.kind).toBe('arc');

    if (arcPos.kind === 'arc' && arcNeg.kind === 'arc') {
      expect(arcPos.sweepFlag).toBe(1);
      expect(arcNeg.sweepFlag).toBe(1);

      const expectedRadius = formatSvgNumber(R * Math.SQRT2);
      expect(traceToSvgPath(arcPos, R)).toBe(
        `M -200 0 A ${expectedRadius} ${expectedRadius} 0 0 1 200 0`,
      );
      expect(traceToSvgPath(arcNeg, R)).toBe(
        `M 200 0 A ${expectedRadius} ${expectedRadius} 0 0 1 -200 0`,
      );

      // Явная проверка сохранения sweepFlag = 0 при обратном порядке концов дуги
      const reversedArc: GreatCircleTrace = {
        ...arcPos,
        start: arcPos.end,
        end: arcPos.start,
        sweepFlag: 0,
      };
      expect(traceToSvgPath(reversedArc, R)).toBe(
        `M 200 0 A ${expectedRadius} ${expectedRadius} 0 0 0 -200 0`,
      );
    }

    if (zoneArc.kind === 'arc') {
      const pathD = traceToSvgPath(zoneArc, R);
      const match =
        /^M (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?) A (\d+(?:\.\d+)?) (\d+(?:\.\d+)?) 0 0 ([01]) (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)$/.exec(
          pathD,
        );
      expect(match).not.toBeNull();
      const [, x1s, y1s, rxs, rys, sweepStr, x2s, y2s] = match!;
      const x1 = Number(x1s);
      const y1 = Number(y1s);
      const rx = Number(rxs);
      const ry = Number(rys);
      const x2 = Number(x2s);
      const y2 = Number(y2s);

      expect(rx).toBe(ry);
      expect(rx).toBeCloseTo(zoneArc.radius * R, 3);
      expect(Number(sweepStr)).toBe(zoneArc.sweepFlag);
      expect(Math.hypot(x1, y1)).toBeCloseTo(R, 3);
      expect(Math.hypot(x2, y2)).toBeCloseTo(R, 3);

      const cxScaled = zoneArc.cx * R;
      const cyScaled = zoneArc.cy * R;
      const midXScaled = zoneArc.midpoint[0] * R;
      const midYScaled = zoneArc.midpoint[1] * R;
      expect(Math.hypot(x1 - cxScaled, y1 - cyScaled)).toBeCloseTo(rx, 3);
      expect(Math.hypot(x2 - cxScaled, y2 - cyScaled)).toBeCloseTo(rx, 3);
      expect(
        Math.hypot(midXScaled - cxScaled, midYScaled - cyScaled),
      ).toBeCloseTo(rx, 3);
    }
  });

  it('выбрасывает ошибку при radius <= 0, NaN, Infinity или неконечных координатах следа', () => {
    const validTrace: GreatCircleTrace = computeGreatCircleTrace([0, 0, 1]);
    expect(() => traceToSvgPath(validTrace, 0)).toThrow();
    expect(() => traceToSvgPath(validTrace, -200)).toThrow();
    expect(() => traceToSvgPath(validTrace, Number.NaN)).toThrow();
    expect(() =>
      traceToSvgPath(validTrace, Number.POSITIVE_INFINITY),
    ).toThrow();

    const brokenDiameter: GreatCircleTrace = {
      kind: 'diameter',
      start: [Number.NaN, 0],
      end: [0, 1],
    };
    expect(() => traceToSvgPath(brokenDiameter, 200)).toThrow();
  });
});

describe('generateWulffNet', () => {
  const R = 100;

  it('строит ровно 34 линии для stepDeg = 10 (2 осевые + 16 меридианов + 16 параллелей) с уникальными id', () => {
    const net = generateWulffNet(R, 10);
    const defaultNet = generateWulffNet(R);
    expect(defaultNet).toEqual(net);

    expect(net).toHaveLength(34);

    const axes = net.filter((line) => line.kind === 'axis');
    const meridians = net.filter((line) => line.kind === 'meridian');
    const parallels = net.filter((line) => line.kind === 'parallel');

    expect(axes).toHaveLength(2);
    expect(meridians).toHaveLength(16);
    expect(parallels).toHaveLength(16);

    const uniqueIds = new Set(net.map((line) => line.id));
    expect(uniqueIds.size).toBe(34);

    expect(axes).toEqual([
      {
        id: 'axis-meridian-0',
        kind: 'axis',
        angleDeg: 0,
        isMajor: true,
        pathD: 'M 0 -100 L 0 100',
      },
      {
        id: 'axis-parallel-0',
        kind: 'axis',
        angleDeg: 0,
        isMajor: true,
        pathD: 'M -100 0 L 100 0',
      },
    ]);
  });

  it('выделяет isMajor строго для осевых линий 0° и углов ±30°, ±60°', () => {
    const net = generateWulffNet(R, 10);
    const majorLines = net.filter((line) => line.isMajor);
    expect(majorLines).toHaveLength(10);

    for (const line of net) {
      const expectedMajor =
        line.kind === 'axis' || Math.abs(line.angleDeg) % 30 === 0;
      expect(line.isMajor).toBe(expectedMajor);
    }

    const majorMeridianAngles = net
      .filter((line) => line.kind === 'meridian' && line.isMajor)
      .map((line) => line.angleDeg)
      .sort((a, b) => a - b);
    const majorParallelAngles = net
      .filter((line) => line.kind === 'parallel' && line.isMajor)
      .map((line) => line.angleDeg)
      .sort((a, b) => a - b);

    expect(majorMeridianAngles).toEqual([-60, -30, 30, 60]);
    expect(majorParallelAngles).toEqual([-60, -30, 30, 60]);
  });

  it('проверяет геометрию меридианов: r_m = R / sin(|lambda|), полюса (0, ±R), точку экватора и sweepFlag', () => {
    const net = generateWulffNet(R, 10);
    const meridians = net.filter((line) => line.kind === 'meridian');
    const arcRegex =
      /^M 0 (-?\d+(?:\.\d+)?) A (\d+(?:\.\d+)?) (\d+(?:\.\d+)?) 0 0 ([01]) 0 (-?\d+(?:\.\d+)?)$/;

    for (const line of meridians) {
      const match = arcRegex.exec(line.pathD);
      expect(match).not.toBeNull();
      const [, yStartStr, rxStr, ryStr, sweepStr, yEndStr] = match!;

      const yStart = Number(yStartStr);
      const yEnd = Number(yEndStr);
      const rx = Number(rxStr);
      const ry = Number(ryStr);
      const sweepFlag = Number(sweepStr);

      expect(yStart).toBe(-R);
      expect(yEnd).toBe(R);
      expect(rx).toBe(ry);

      const lambdaRad = line.angleDeg * DEG_TO_RAD;
      const absLambdaRad = Math.abs(lambdaRad);
      const expectedRadius = R / Math.sin(absLambdaRad);
      expect(rx).toBeCloseTo(expectedRadius, 3);

      // Правая полуплоскость (lambda > 0) -> sweepFlag = 1; левая (lambda < 0) -> sweepFlag = 0
      expect(sweepFlag).toBe(line.angleDeg > 0 ? 1 : 0);

      // Геометрическая проверка: окружность меридиана проходит через точку экватора (R * tan(lambda / 2), 0)
      const cx = -R / Math.tan(lambdaRad);
      const equatorX = R * Math.tan(lambdaRad / 2);
      expect(Math.hypot(0 - cx, -R)).toBeCloseTo(expectedRadius, 8);
      expect(Math.hypot(0 - cx, R)).toBeCloseTo(expectedRadius, 8);
      expect(Math.hypot(equatorX - cx, 0)).toBeCloseTo(expectedRadius, 8);
    }
  });

  it('проверяет геометрию параллелей: r_p = R * tan(90° - |psi|), xStart^2 + yEdge^2 = R^2 и sweepFlag', () => {
    const net = generateWulffNet(R, 10);
    const parallels = net.filter((line) => line.kind === 'parallel');
    const arcRegex =
      /^M (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?) A (\d+(?:\.\d+)?) (\d+(?:\.\d+)?) 0 0 ([01]) (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)$/;

    for (const line of parallels) {
      const match = arcRegex.exec(line.pathD);
      expect(match).not.toBeNull();
      const [, xStartStr, yStartStr, rxStr, ryStr, sweepStr, xEndStr, yEndStr] =
        match!;

      const xStart = Number(xStartStr);
      const yEdge = Number(yStartStr);
      const rx = Number(rxStr);
      const ry = Number(ryStr);
      const sweepFlag = Number(sweepStr);
      const xEnd = Number(xEndStr);
      const yEnd = Number(yEndStr);

      const alphaRad = (90 - Math.abs(line.angleDeg)) * DEG_TO_RAD;
      const expectedRp = R * Math.tan(alphaRad);

      expect(rx).toBe(ry);
      expect(rx).toBeCloseTo(expectedRp, 3);
      expect(yEdge).toBe(yEnd);
      expect(xStart).toBeLessThan(0);
      expect(xEnd).toBeCloseTo(-xStart, 4);

      // Концевые точки лежат на внешней окружности радиуса R: xStart^2 + yEdge^2 = R^2
      expect(xStart * xStart + yEdge * yEdge).toBeCloseTo(R * R, 1);

      if (line.angleDeg > 0) {
        // Северные параллели в верхней полуплоскости (yEdge < 0) -> sweepFlag = 0
        expect(yEdge).toBeLessThan(0);
        expect(sweepFlag).toBe(0);
      } else {
        // Южные параллели в нижней полуплоскости (yEdge > 0) -> sweepFlag = 1
        expect(yEdge).toBeGreaterThan(0);
        expect(sweepFlag).toBe(1);
      }

      // Геометрическая проверка пересечения с вертикальной осью в точке (0, -R * tan(psi / 2))
      const cy = (line.angleDeg > 0 ? -1 : 1) * (R / Math.cos(alphaRad));
      const yMid = -R * Math.tan((line.angleDeg * DEG_TO_RAD) / 2);
      expect(Math.abs(yMid - cy)).toBeCloseTo(expectedRp, 8);
    }
  });

  it('отклоняет некорректные значения radius и stepDeg (0, 17, 90, отрицательные и NaN)', () => {
    expect(() => generateWulffNet(0, 10)).toThrow();
    expect(() => generateWulffNet(-100, 10)).toThrow();
    expect(() => generateWulffNet(Number.NaN, 10)).toThrow();

    expect(() => generateWulffNet(R, 0)).toThrow();
    expect(() => generateWulffNet(R, -10)).toThrow();
    expect(() => generateWulffNet(R, 17)).toThrow();
    expect(() => generateWulffNet(R, 90)).toThrow();
    expect(() => generateWulffNet(R, 120)).toThrow();
    expect(() => generateWulffNet(R, Number.NaN)).toThrow();
  });
});

describe('formatPoleLabel', () => {
  it('форматирует трёхиндексные подписи (hkl) с чертой над отрицательными цифрами', () => {
    expect(formatPoleLabel([1, 0, 0], 'cubic', true)).toBe('(100)');
    expect(formatPoleLabel([1, -1, 0], 'cubic', true)).toBe('(11\u03050)');
    expect(formatPoleLabel([1, -1, 0], 'monoclinic', true)).toBe('(11\u03050)');
    expect(formatPoleLabel([-2, 1, -3], 'orthorhombic', true)).toBe(
      '(2\u030513\u0305)',
    );
  });

  it('строит четырёхиндексные символы Бравэ — Миллера (hkil) для trigonal и hexagonal при useBravaisMiller = true', () => {
    expect(formatPoleLabel([1, 0, 0], 'hexagonal', true)).toBe('(101\u03050)');
    expect(formatPoleLabel([2, 0, -1], 'trigonal', true)).toBe(
      '(202\u03051\u0305)',
    );
    expect(formatPoleLabel([-1, 2, -3], 'trigonal', true)).toBe(
      '(1\u030521\u03053\u0305)',
    );
  });

  it('отключает четырёхиндексную запись (hkil) при useBravaisMiller = false и для остальных сингоний', () => {
    expect(formatPoleLabel([1, 0, 0], 'hexagonal', false)).toBe('(100)');
    expect(formatPoleLabel([2, 0, -1], 'trigonal', false)).toBe('(201\u0305)');

    const threeIndexSystems: readonly CrystalSystem[] = [
      'triclinic',
      'monoclinic',
      'orthorhombic',
      'tetragonal',
      'cubic',
    ];
    for (const system of threeIndexSystems) {
      expect(formatPoleLabel([1, 0, 0], system, true)).toBe('(100)');
    }
  });

  it('разделяет индексы пробелами при наличии многозначных компонент |idx| >= 10 (включая вычисленный i)', () => {
    expect(formatPoleLabel([10, -2, 1], 'cubic', false)).toBe('(10 2\u0305 1)');
    expect(formatPoleLabel([1, -12, 0], 'monoclinic', true)).toBe(
      '(1 1\u03052\u0305 0)',
    );
    // В гексагональной установке i = -(6 + 5) = -11 -> |i| >= 10 включает пробельный разделитель
    expect(formatPoleLabel([6, 5, 1], 'hexagonal', true)).toBe(
      '(6 5 1\u03051\u0305 1)',
    );
  });

  it('выбрасывает ошибку на нулевых или нецелых индексах Миллера', () => {
    expect(() => formatPoleLabel([0, 0, 0], 'cubic', false)).toThrow();
    expect(() => formatPoleLabel([1.5, 0, 0], 'trigonal', true)).toThrow();
  });
});