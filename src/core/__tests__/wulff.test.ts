import { describe, expect, it } from 'vitest';
import {
  buildLattice,
  buildWulffMesh,
  expandFormsToPlanes,
  getPointGroup,
  resolveSymmetry,
} from '../index';
import type {
  CrystalMesh,
  HalfSpacePlane,
  MillerIndices,
  SimpleFormInput,
  Vec3,
} from '../index';

const CUBIC_LATTICE = buildLattice({
  a: 5.64,
  b: 5.64,
  c: 5.64,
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

const TETRAGONAL_LATTICE = buildLattice({
  a: 4.5937,
  b: 4.5937,
  c: 2.9587,
  alpha: 90,
  beta: 90,
  gamma: 90,
});

const TOURMALINE_LATTICE = buildLattice({
  a: 15.951,
  b: 15.951,
  c: 7.24,
  alpha: 90,
  beta: 90,
  gamma: 120,
});

const GYPSUM_LATTICE = buildLattice({
  a: 5.679,
  b: 15.202,
  c: 6.522,
  alpha: 90,
  beta: 118.43,
  gamma: 90,
});

const ALBITE_LATTICE = buildLattice({
  a: 8.138,
  b: 12.789,
  c: 7.156,
  alpha: 94.33,
  beta: 116.57,
  gamma: 87.65,
});

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function makeForm(
  id: string,
  hkl: MillerIndices,
  distance: number,
  visible: boolean = true,
): SimpleFormInput {
  return {
    id,
    hkl,
    distance,
    color: '#3b82f6',
    visible,
  };
}

/**
 * Проверяет геометрическую, топологическую и сериализационную корректность замкнутого меша:
 * формулу Эйлера `V - E + F = 2`, отсутствие сиротских вершин, строгий обход CCW снаружи,
 * компланарность вершин каждой грани, замкнутое двустороннее сопряжение полурёбер и отсутствие `-0`.
 */
function assertValidClosedManifold(
  mesh: CrystalMesh,
  planeTol: number = 1e-5,
): void {
  expect(mesh.isClosed).toBe(true);
  expect(mesh.openDirections).toEqual([]);
  expect(mesh.volume).not.toBeNull();
  expect(mesh.surfaceArea).not.toBeNull();
  expect(mesh.volume!).toBeGreaterThan(0);
  expect(mesh.surfaceArea!).toBeGreaterThan(0);

  const vCount = mesh.vertices.length;
  const eCount = mesh.edges.length;
  const fCount = mesh.faces.length;
  expect(vCount - eCount + fCount).toBe(2);

  // Отсутствие -0 в координатах вершин
  for (const v of mesh.vertices) {
    for (const coord of v) {
      if (coord === 0) {
        expect(Object.is(coord, 0)).toBe(true);
      }
    }
  }

  // Проверка использования всех вершин и топологии ориентированных полурёбер
  const referencedVertices = new Set<number>();
  const directedHalfEdges = new Set<string>();

  for (let idx = 0; idx < mesh.faces.length; idx += 1) {
    const face = mesh.faces[idx];
    expect(face.faceIndex).toBe(idx);
    expect(face.vertexIndices.length).toBeGreaterThanOrEqual(3);
    expect(face.area).toBeGreaterThan(0);

    const nLen = Math.hypot(face.normal[0], face.normal[1], face.normal[2]);
    expect(nLen).toBeCloseTo(1, 9);

    // Планарность вершин и принадлежность полупространству n · v = D
    for (const vIdx of face.vertexIndices) {
      expect(vIdx).toBeGreaterThanOrEqual(0);
      expect(vIdx).toBeLessThan(vCount);
      referencedVertices.add(vIdx);

      const v = mesh.vertices[vIdx];
      expect(Math.abs(dot(face.normal, v) - face.distance)).toBeLessThanOrEqual(
        planeTol,
      );
    }

    // Центроид обязан лежать на плоскости грани
    expect(
      Math.abs(dot(face.normal, face.centroid) - face.distance),
    ).toBeLessThanOrEqual(planeTol);

    // Строгая выпуклость и обход CCW вокруг внешней нормали +n
    const m = face.vertexIndices.length;
    for (let i = 0; i < m; i += 1) {
      const prev = mesh.vertices[face.vertexIndices[(i - 1 + m) % m]];
      const curr = mesh.vertices[face.vertexIndices[i]];
      const next = mesh.vertices[face.vertexIndices[(i + 1) % m]];
      const cornerCross = cross(sub(curr, prev), sub(next, curr));
      expect(dot(cornerCross, face.normal)).toBeGreaterThan(0);

      const u = face.vertexIndices[i];
      const w = face.vertexIndices[(i + 1) % m];
      expect(u).not.toBe(w);
      const halfKey = `${u}->${w}`;
      expect(directedHalfEdges.has(halfKey)).toBe(false);
      directedHalfEdges.add(halfKey);
    }
  }

  expect(referencedVertices.size).toBe(vCount);
  expect(directedHalfEdges.size).toBe(2 * eCount);

  // Каждое ребро [v0, v1] отсортировано и имеет оба противоположных полуребра
  for (const [v0, v1] of mesh.edges) {
    expect(v0).toBeLessThan(v1);
    expect(directedHalfEdges.has(`${v0}->${v1}`)).toBe(true);
    expect(directedHalfEdges.has(`${v1}->${v0}`)).toBe(true);
  }
}

describe('src/core/wulff — точная аналитика и топология Эйлера (V - E + F = 2)', () => {
  const m3m = getPointGroup('m-3m');
  const hex6mmm = getPointGroup('6/mmm');

  it('строит точный куб {100} с D = 1 (V_объём = 8, S = 24, R = sqrt(3), 8 - 12 + 6 = 2)', () => {
    const planes = expandFormsToPlanes(CUBIC_LATTICE, m3m, [
      makeForm('cube', [1, 0, 0], 1),
    ]);
    expect(planes).toHaveLength(6);

    const mesh = buildWulffMesh(planes);
    assertValidClosedManifold(mesh);

    expect(mesh.vertices).toHaveLength(8);
    expect(mesh.edges).toHaveLength(12);
    expect(mesh.faces).toHaveLength(6);
    expect(mesh.volume).toBeCloseTo(8, 9);
    expect(mesh.surfaceArea).toBeCloseTo(24, 9);
    expect(mesh.boundingRadius).toBeCloseTo(Math.sqrt(3), 9);
    expect(mesh.degenerateFormIds).toEqual([]);

    for (const face of mesh.faces) {
      expect(face.area).toBeCloseTo(4, 9);
      expect(face.centroid[0]).toBeCloseTo(face.normal[0], 9);
      expect(face.centroid[1]).toBeCloseTo(face.normal[1], 9);
      expect(face.centroid[2]).toBeCloseTo(face.normal[2], 9);
    }
  });

  it('строит правильный октаэдр {111} с D = 1 (схождение 4 граней в вершине: 6 - 12 + 8 = 2, V = 4*sqrt(3), S = 12*sqrt(3))', () => {
    const planes = expandFormsToPlanes(CUBIC_LATTICE, m3m, [
      makeForm('oct', [1, 1, 1], 1),
    ]);
    expect(planes).toHaveLength(8);

    const mesh = buildWulffMesh(planes);
    assertValidClosedManifold(mesh);

    expect(mesh.vertices).toHaveLength(6);
    expect(mesh.edges).toHaveLength(12);
    expect(mesh.faces).toHaveLength(8);
    expect(mesh.volume).toBeCloseTo(4 * Math.sqrt(3), 8);
    expect(mesh.surfaceArea).toBeCloseTo(12 * Math.sqrt(3), 8);
    expect(mesh.boundingRadius).toBeCloseTo(Math.sqrt(3), 8);
    expect(mesh.degenerateFormIds).toEqual([]);
  });

  it('строит комбинацию куб {100} + октаэдр {111} из 14 граней и считает истинный взвешенный по площади центроид', () => {
    const planes = expandFormsToPlanes(CUBIC_LATTICE, m3m, [
      makeForm('cube', [1, 0, 0], 1.0),
      makeForm('oct', [1, 1, 1], 1.2),
    ]);
    const mesh = buildWulffMesh(planes);
    assertValidClosedManifold(mesh);

    expect(mesh.faces).toHaveLength(14);
    expect(mesh.vertices).toHaveLength(24);
    expect(mesh.edges).toHaveLength(36);
    expect(mesh.degenerateFormIds).toEqual([]);
    expect(mesh.faces.filter((f) => f.formId === 'cube')).toHaveLength(6);
    expect(mesh.faces.filter((f) => f.formId === 'oct')).toHaveLength(8);

    // Проверка взвешенного по площади центроида на несимметричном пятиугольнике (куб с одним срезанным углом)
    const invSqrt3 = 1 / Math.sqrt(3);
    const dCut = 1.15;
    const singleCutPlanes: readonly HalfSpacePlane[] = [
      ...planes.filter((p) => p.formId === 'cube'),
      {
        formId: 'corner-cut',
        hkl: [1, 1, 1],
        normal: [invSqrt3, invSqrt3, invSqrt3],
        distance: dCut,
        color: '#ef4444',
      },
    ];
    const singleCutMesh = buildWulffMesh(singleCutPlanes);
    assertValidClosedManifold(singleCutMesh);

    const topFace = singleCutMesh.faces.find(
      (f) => f.normal[2] > 0.99 && f.formId === 'cube',
    );
    expect(topFace).toBeDefined();
    expect(topFace!.vertexIndices).toHaveLength(5);

    // Аналитический центроид квадрата [-1,1]^2 без прямоугольного треугольника с катетом L = 3 - sqrt(3)*dCut
    const cutCoord = Math.sqrt(3) * dCut - 2;
    const leg = 1 - cutCoord;
    const triArea = 0.5 * leg * leg;
    const triCentroidXY = (2 + cutCoord) / 3;
    const expectedArea = 4 - triArea;
    const expectedCentroidXY = (-triArea * triCentroidXY) / expectedArea;

    // Среднее арифметическое 5 вершин дало бы cutCoord / 5 ≈ -0.00163 вместо точного ≈ -0.0966
    const arithmeticMeanX =
      topFace!.vertexIndices.reduce(
        (acc, idx) => acc + singleCutMesh.vertices[idx][0],
        0,
      ) / 5;

    expect(topFace!.area).toBeCloseTo(expectedArea, 8);
    expect(topFace!.centroid[0]).toBeCloseTo(expectedCentroidXY, 8);
    expect(topFace!.centroid[1]).toBeCloseTo(expectedCentroidXY, 8);
    expect(Math.abs(topFace!.centroid[0] - arithmeticMeanX)).toBeGreaterThan(
      0.05,
    );
  });

  it('строит гексагональную дипирамиду {101} в 6/mmm со схождением 6 граней в одной вершине на оси Z (8 - 18 + 12 = 2)', () => {
    const planes = expandFormsToPlanes(HEX_LATTICE, hex6mmm, [
      makeForm('dipyramid', [1, 0, 1], 1),
    ]);
    expect(planes).toHaveLength(12);

    const mesh = buildWulffMesh(planes);
    assertValidClosedManifold(mesh);

    expect(mesh.vertices).toHaveLength(8);
    expect(mesh.edges).toHaveLength(18);
    expect(mesh.faces).toHaveLength(12);

    // Две полярные вершины лежат строго на оси Z и имеют степень 6
    const vertexDegrees = new Array<number>(mesh.vertices.length).fill(0);
    for (const [v0, v1] of mesh.edges) {
      vertexDegrees[v0] += 1;
      vertexDegrees[v1] += 1;
    }

    const apices = mesh.vertices
      .map((v, idx) => ({ v, deg: vertexDegrees[idx] }))
      .filter((item) => Math.hypot(item.v[0], item.v[1]) < 1e-6);

    expect(apices).toHaveLength(2);
    expect(apices[0].deg).toBe(6);
    expect(apices[1].deg).toBe(6);
    expect(apices[0].v[2] * apices[1].v[2]).toBeLessThan(0);
  });
});

describe('src/core/wulff — поглощённые и конкурирующие простые формы (degenerateFormIds)', () => {
  const m3m = getPointGroup('m-3m');

  it('фиксирует полное поглощение октаэдра (D = 2.0) кубом (D = 1.0) в degenerateFormIds', () => {
    const planes = expandFormsToPlanes(CUBIC_LATTICE, m3m, [
      makeForm('cube', [1, 0, 0], 1.0),
      makeForm('absorbed-oct', [1, 1, 1], 2.0),
    ]);
    const mesh = buildWulffMesh(planes);
    assertValidClosedManifold(mesh);

    expect(mesh.faces).toHaveLength(6);
    expect(mesh.volume).toBeCloseTo(8, 9);
    expect(mesh.degenerateFormIds).toEqual(['absorbed-oct']);
  });

  it('разрешает коллинеарные формы {100} (D = 1.0) и {200} (D = 1.5) в пользу меньшего D без артефактов', () => {
    const planes = expandFormsToPlanes(CUBIC_LATTICE, m3m, [
      makeForm('f200-far', [2, 0, 0], 1.5),
      makeForm('f100-near', [1, 0, 0], 1.0),
    ]);
    const mesh = buildWulffMesh(planes);
    assertValidClosedManifold(mesh);

    expect(mesh.faces).toHaveLength(6);
    expect(mesh.vertices).toHaveLength(8);
    expect(mesh.volume).toBeCloseTo(8, 9);
    expect(mesh.faces.every((f) => f.formId === 'f100-near')).toBe(true);
    expect(mesh.degenerateFormIds).toEqual(['f200-far']);

    // При равных D побеждает первая по порядку форма
    const tiePlanes = expandFormsToPlanes(CUBIC_LATTICE, m3m, [
      makeForm('first-cube', [1, 0, 0], 1.0),
      makeForm('second-cube', [2, 0, 0], 1.0),
    ]);
    const tieMesh = buildWulffMesh(tiePlanes);
    expect(tieMesh.faces).toHaveLength(6);
    expect(tieMesh.faces.every((f) => f.formId === 'first-cube')).toBe(true);
    expect(tieMesh.degenerateFormIds).toEqual(['second-cube']);
  });
});

describe('src/core/wulff — открытые формы (ADR-004) и вытянутые закрытые иглы', () => {
  it('распознаёт открытую гексагональную призму {100} в 6/mmm без фальшивых крышек и с компактным превью', () => {
    const hex6mmm = getPointGroup('6/mmm');
    const planes = expandFormsToPlanes(HEX_LATTICE, hex6mmm, [
      makeForm('hex-prism', [1, 0, 0], 1.0),
    ]);
    expect(planes).toHaveLength(6);

    const mesh = buildWulffMesh(planes);
    expect(mesh.isClosed).toBe(false);
    expect(mesh.volume).toBeNull();
    expect(mesh.surfaceArea).toBeNull();
    expect(mesh.faces).toHaveLength(6);
    expect(mesh.vertices).toHaveLength(12);
    expect(mesh.boundingRadius).toBeGreaterThan(2.5);
    expect(mesh.boundingRadius).toBeLessThan(4);
    expect(mesh.degenerateFormIds).toEqual([]);

    for (const face of mesh.faces) {
      expect(face.vertexIndices).toHaveLength(4);
      expect(Math.abs(face.normal[2])).toBeLessThan(1e-9);
    }

    expect(mesh.openDirections).toEqual([
      [0, 0, -1],
      [0, 0, 1],
    ]);
  });

  it('корректно диагностирует открытость полярного Турмалина (#160 R3m, 3m1) и замыкает его моноэдром', () => {
    const tourmalineSym = resolveSymmetry(160);
    expect(tourmalineSym.pointGroup.symbol).toBe('3m');
    expect(tourmalineSym.pointGroup.setting).toBe('3m1');

    // 1. Верхняя тригональная пирамида {2, 0, 1} + призма {1, 1, 0} открыта снизу (-Z) и замыкается моноэдром (0, 0, -1)
    const openBottomPlanes = expandFormsToPlanes(
      TOURMALINE_LATTICE,
      tourmalineSym.pointGroup,
      [
        makeForm('upper-pyr', [2, 0, 1], 1.0),
        makeForm('prism', [1, 1, 0], 1.0),
      ],
    );
    const openBottomMesh = buildWulffMesh(openBottomPlanes);
    expect(openBottomMesh.isClosed).toBe(false);
    expect(openBottomMesh.volume).toBeNull();
    expect(openBottomMesh.openDirections).toEqual([[0, 0, -1]]);

    const closedByLowerMonoPlanes = expandFormsToPlanes(
      TOURMALINE_LATTICE,
      tourmalineSym.pointGroup,
      [
        makeForm('upper-pyr', [2, 0, 1], 1.0),
        makeForm('prism', [1, 1, 0], 1.0),
        makeForm('lower-pedion', [0, 0, -1], 1.0),
      ],
    );
    const closedByLowerMonoMesh = buildWulffMesh(closedByLowerMonoPlanes);
    assertValidClosedManifold(closedByLowerMonoMesh);
    expect(closedByLowerMonoMesh.faces).toHaveLength(10);
    expect(closedByLowerMonoMesh.degenerateFormIds).toEqual([]);

    // 2. Нижняя тригональная пирамида {2, 0, -1} (из оракула) + призма {1, 1, 0} открыта сверху (+Z) и замыкается моноэдром (0, 0, 1)
    const openTopPlanes = expandFormsToPlanes(
      TOURMALINE_LATTICE,
      tourmalineSym.pointGroup,
      [
        makeForm('lower-pyr', [2, 0, -1], 1.0),
        makeForm('prism', [1, 1, 0], 1.0),
      ],
    );
    const openTopMesh = buildWulffMesh(openTopPlanes);
    expect(openTopMesh.isClosed).toBe(false);
    expect(openTopMesh.openDirections).toEqual([[0, 0, 1]]);

    const closedByUpperMonoPlanes = expandFormsToPlanes(
      TOURMALINE_LATTICE,
      tourmalineSym.pointGroup,
      [
        makeForm('lower-pyr', [2, 0, -1], 1.0),
        makeForm('prism', [1, 1, 0], 1.0),
        makeForm('upper-pedion', [0, 0, 1], 1.0),
      ],
    );
    const closedByUpperMonoMesh = buildWulffMesh(closedByUpperMonoPlanes);
    assertValidClosedManifold(closedByUpperMonoMesh);
    expect(closedByUpperMonoMesh.faces).toHaveLength(10);
    expect(closedByUpperMonoMesh.degenerateFormIds).toEqual([]);
  });

  it('распознаёт сильно вытянутую закрытую тетрагональную иглу ({100} с D = 1 и {001} с D = 30) с точным объёмом 240', () => {
    const tet4mmm = getPointGroup('4/mmm');
    const planes = expandFormsToPlanes(TETRAGONAL_LATTICE, tet4mmm, [
      makeForm('prism', [1, 0, 0], 1.0),
      makeForm('pinacoid', [0, 0, 1], 30.0),
    ]);
    const mesh = buildWulffMesh(planes);
    assertValidClosedManifold(mesh);

    expect(mesh.faces).toHaveLength(6);
    expect(mesh.vertices).toHaveLength(8);
    expect(mesh.edges).toHaveLength(12);
    expect(mesh.volume).toBeCloseTo(240, 8);
    expect(mesh.surfaceArea).toBeCloseTo(488, 8);
    expect(mesh.degenerateFormIds).toEqual([]);
  });
});

describe('src/core/wulff — косоугольные сингонии и масштабная инвариантность', () => {
  it('строит замкнутый косоугольный параллелепипед триклинного Альбита (-1: {100}, {010}, {001}) с точным объёмом', () => {
    const pgTriclinic = getPointGroup('-1');
    const d1 = 1.2;
    const d2 = 1.8;
    const d3 = 0.9;
    const forms: readonly SimpleFormInput[] = [
      makeForm('p100', [1, 0, 0], d1),
      makeForm('p010', [0, 1, 0], d2),
      makeForm('p001', [0, 0, 1], d3),
    ];

    const planes = expandFormsToPlanes(ALBITE_LATTICE, pgTriclinic, forms);
    expect(planes).toHaveLength(6);

    const mesh = buildWulffMesh(planes);
    assertValidClosedManifold(mesh);
    expect(mesh.faces).toHaveLength(6);
    expect(mesh.vertices).toHaveLength(8);
    expect(mesh.edges).toHaveLength(12);

    // Аналитический объём параллелепипеда |n_i · x| <= D_i равен 8 * D1 * D2 * D3 / |det(n1, n2, n3)|
    const n1 = planes.find((p) => p.hkl[0] === 1)!.normal;
    const n2 = planes.find((p) => p.hkl[1] === 1)!.normal;
    const n3 = planes.find((p) => p.hkl[2] === 1)!.normal;
    const detNormals = Math.abs(dot(n1, cross(n2, n3)));
    const expectedVolume = (8 * d1 * d2 * d3) / detNormals;

    expect(mesh.volume).toBeCloseTo(expectedVolume, 8);
  });

  it('строит замкнутый кристалл моноклинного Гипса (2/m: {010}, {110}, {-111}) и сохраняет масштабную инвариантность при k = 1e-4 и 1e4', () => {
    const pgMonoclinic = getPointGroup('2/m', 'unique_b');

    const buildScaledGypsum = (scale: number): CrystalMesh => {
      const planes = expandFormsToPlanes(GYPSUM_LATTICE, pgMonoclinic, [
        makeForm('pinacoid-010', [0, 1, 0], 1.0 * scale),
        makeForm('prism-110', [1, 1, 0], 1.0 * scale),
        makeForm('prism-m111', [-1, 1, 1], 1.0 * scale),
      ]);
      return buildWulffMesh(planes);
    };

    const baseMesh = buildScaledGypsum(1);
    assertValidClosedManifold(baseMesh);
    expect(baseMesh.faces).toHaveLength(10);
    expect(baseMesh.degenerateFormIds).toEqual([]);

    for (const k of [1e-4, 1e4]) {
      const scaledMesh = buildScaledGypsum(k);
      assertValidClosedManifold(scaledMesh, 1e-5 * k);

      expect(scaledMesh.faces).toHaveLength(baseMesh.faces.length);
      expect(scaledMesh.vertices).toHaveLength(baseMesh.vertices.length);
      expect(scaledMesh.edges).toHaveLength(baseMesh.edges.length);
      expect(scaledMesh.degenerateFormIds).toEqual([]);

      const relVolumeRatio = scaledMesh.volume! / (baseMesh.volume! * k * k * k);
      const relAreaRatio =
        scaledMesh.surfaceArea! / (baseMesh.surfaceArea! * k * k);
      const relRadiusRatio =
        scaledMesh.boundingRadius / (baseMesh.boundingRadius * k);

      expect(relVolumeRatio).toBeCloseTo(1, 8);
      expect(relAreaRatio).toBeCloseTo(1, 8);
      expect(relRadiusRatio).toBeCloseTo(1, 8);
    }
  });
});

describe('src/core/wulff — граничные случаи и валидация ошибок', () => {
  const m3m = getPointGroup('m-3m');

  it('возвращает пустой незамкнутый меш без исключений на пустом входе или при всех visible: false', () => {
    const emptyMesh = buildWulffMesh([]);
    expect(emptyMesh).toEqual({
      vertices: [],
      faces: [],
      edges: [],
      isClosed: false,
      volume: null,
      surfaceArea: null,
      boundingRadius: 0,
      degenerateFormIds: [],
      openDirections: [],
    });

    const emptyWithDeclared = buildWulffMesh([], {
      declaredFormIds: ['f1', 'f2', 'f1'],
    });
    expect(emptyWithDeclared.degenerateFormIds).toEqual(['f1', 'f2']);

    const hiddenPlanes = expandFormsToPlanes(CUBIC_LATTICE, m3m, [
      makeForm('hidden-cube', [1, 0, 0], 1.0, false),
      makeForm('hidden-oct', [1, 1, 1], 1.2, false),
    ]);
    expect(hiddenPlanes).toEqual([]);
    expect(buildWulffMesh(hiddenPlanes).faces).toEqual([]);
  });

  it('выбрасывает Error на некорректных distance, пустом id, нулевой нормали и hkl = [0, 0, 0] (включая скрытые формы)', () => {
    for (const badDist of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() =>
        expandFormsToPlanes(CUBIC_LATTICE, m3m, [
          makeForm('bad-dist', [1, 0, 0], badDist, true),
        ]),
      ).toThrow();

      // Скрытая форма с некорректным distance также обязана не проходить валидацию
      expect(() =>
        expandFormsToPlanes(CUBIC_LATTICE, m3m, [
          makeForm('bad-hidden-dist', [1, 0, 0], badDist, false),
        ]),
      ).toThrow();
    }

    for (const badId of ['', '   ']) {
      expect(() =>
        expandFormsToPlanes(CUBIC_LATTICE, m3m, [
          makeForm(badId, [1, 0, 0], 1.0, false),
        ]),
      ).toThrow();
    }

    expect(() =>
      expandFormsToPlanes(CUBIC_LATTICE, m3m, [
        makeForm('zero-hkl', [0, 0, 0], 1.0, false),
      ]),
    ).toThrow();

    expect(() =>
      expandFormsToPlanes(CUBIC_LATTICE, m3m, [
        makeForm('float-hkl', [1.5, 0, 0], 1.0, false),
      ]),
    ).toThrow();

    const basePlane: HalfSpacePlane = {
      formId: 'f1',
      hkl: [1, 0, 0],
      normal: [1, 0, 0],
      distance: 1,
      color: '#ffffff',
    };

    expect(() =>
      buildWulffMesh([{ ...basePlane, formId: '  ' }]),
    ).toThrow();
    expect(() =>
      buildWulffMesh([{ ...basePlane, distance: 0 }]),
    ).toThrow();
    expect(() =>
      buildWulffMesh([{ ...basePlane, distance: -5 }]),
    ).toThrow();
    expect(() =>
      buildWulffMesh([{ ...basePlane, distance: Number.NaN }]),
    ).toThrow();
    expect(() =>
      buildWulffMesh([{ ...basePlane, hkl: [0, 0, 0] }]),
    ).toThrow();
    expect(() =>
      buildWulffMesh([{ ...basePlane, hkl: [1, 0.2, 0] }]),
    ).toThrow();
    expect(() =>
      buildWulffMesh([{ ...basePlane, normal: [0, 0, 0] }]),
    ).toThrow();
    expect(() =>
      buildWulffMesh([{ ...basePlane, normal: [1e-12, 0, 0] }]),
    ).toThrow();
    expect(() =>
      buildWulffMesh([{ ...basePlane, normal: [Number.NaN, 0, 1] }]),
    ).toThrow();
  });
});