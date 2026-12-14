import { Color } from 'three';
import { describe, expect, it } from 'vitest';
import { buildCrystal, buildLattice } from '../../core/index';
import type { Vec3 } from '../../core/index';
import {
  buildCrystalGeometryBuffers,
  buildCrystallographicAxes,
  buildFaceColorBuffer,
  buildFaceOutlinePositions,
  computeCameraPresetPose,
} from '../crystalSceneGeometry';
import type { CameraPresetView } from '../types';

const RAD_TO_DEG = 180 / Math.PI;

function dotVec3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function subVec3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function crossVec3(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function normVec3(v: Vec3): number {
  return Math.hypot(v[0], v[1], v[2]);
}

function normalizeVec3(v: Vec3): Vec3 {
  const len = normVec3(v);
  return [v[0] / len, v[1] / len, v[2] / len];
}

function angleDegBetween(a: Vec3, b: Vec3): number {
  const ua = normalizeVec3(a);
  const ub = normalizeVec3(b);
  const clampedDot = Math.max(-1, Math.min(1, dotVec3(ua, ub)));
  return Math.atan2(normVec3(crossVec3(ua, ub)), clampedDot) * RAD_TO_DEG;
}

function readTriangleColor(
  buffer: Float32Array,
  triIdx: number,
): readonly [number, number, number] {
  const base = triIdx * 9;
  return [buffer[base], buffer[base + 1], buffer[base + 2]];
}

function rgbDistance(
  c1: readonly [number, number, number],
  c2: readonly [number, number, number],
): number {
  return Math.hypot(c1[0] - c2[0], c1[1] - c2[1], c1[2] - c2[2]);
}

describe('crystalSceneGeometry', () => {
  describe('buildCrystalGeometryBuffers', () => {
    it('строит корректные буферы и внешний обход CCW для куба {1, 0, 0} в группе m-3m', () => {
      const cube = buildCrystal({
        cell: { a: 5, b: 5, c: 5, alpha: 90, beta: 90, gamma: 90 },
        symmetry: 'm-3m',
        forms: [
          {
            id: 'cube',
            hkl: [1, 0, 0],
            distance: 1,
            color: '#3b82f6',
            visible: true,
          },
        ],
      });

      expect(cube.mesh.faces).toHaveLength(6);
      expect(cube.mesh.edges).toHaveLength(12);

      const buffers = buildCrystalGeometryBuffers(
        cube.mesh,
        cube.projection.poles,
      );

      expect(buffers.triangleCount).toBe(12);
      expect(buffers.positions).toHaveLength(108);
      expect(buffers.normals).toHaveLength(108);
      expect(buffers.triangleToFaceIndex).toHaveLength(12);
      expect(buffers.triangleToPoleIndex).toHaveLength(12);
      expect(buffers.edgePositions).toHaveLength(72);
      expect(buffers.normalPositions).toHaveLength(36);

      for (let t = 0; t < buffers.triangleCount; t += 1) {
        const offset = t * 9;
        const p0: Vec3 = [
          buffers.positions[offset],
          buffers.positions[offset + 1],
          buffers.positions[offset + 2],
        ];
        const p1: Vec3 = [
          buffers.positions[offset + 3],
          buffers.positions[offset + 4],
          buffers.positions[offset + 5],
        ];
        const p2: Vec3 = [
          buffers.positions[offset + 6],
          buffers.positions[offset + 7],
          buffers.positions[offset + 8],
        ];

        const faceIdx = buffers.triangleToFaceIndex[t];
        const face = cube.mesh.faces[faceIdx];
        const rawTriNormal = crossVec3(subVec3(p1, p0), subVec3(p2, p0));
        expect(dotVec3(rawTriNormal, face.normal)).toBeGreaterThan(0);

        const unitTriNormal = normalizeVec3(rawTriNormal);
        expect(unitTriNormal[0]).toBeCloseTo(face.normal[0], 5);
        expect(unitTriNormal[1]).toBeCloseTo(face.normal[1], 5);
        expect(unitTriNormal[2]).toBeCloseTo(face.normal[2], 5);

        for (let v = 0; v < 3; v += 1) {
          expect(buffers.normals[offset + v * 3]).toBeCloseTo(
            face.normal[0],
            6,
          );
          expect(buffers.normals[offset + v * 3 + 1]).toBeCloseTo(
            face.normal[1],
            6,
          );
          expect(buffers.normals[offset + v * 3 + 2]).toBeCloseTo(
            face.normal[2],
            6,
          );
        }

        const poleIdx = buffers.triangleToPoleIndex[t];
        expect(poleIdx).toBeGreaterThanOrEqual(0);
        expect(cube.projection.poles[poleIdx].faceIndex).toBe(faceIdx);
      }

      const expectedNormalLen =
        0.35 * Math.max(cube.mesh.boundingRadius, 1);
      for (let f = 0; f < cube.mesh.faces.length; f += 1) {
        const face = cube.mesh.faces[f];
        const nBase = f * 6;
        const start: Vec3 = [
          buffers.normalPositions[nBase],
          buffers.normalPositions[nBase + 1],
          buffers.normalPositions[nBase + 2],
        ];
        const end: Vec3 = [
          buffers.normalPositions[nBase + 3],
          buffers.normalPositions[nBase + 4],
          buffers.normalPositions[nBase + 5],
        ];
        const seg = subVec3(end, start);
        expect(start[0]).toBeCloseTo(face.centroid[0], 5);
        expect(start[1]).toBeCloseTo(face.centroid[1], 5);
        expect(start[2]).toBeCloseTo(face.centroid[2], 5);
        expect(normVec3(seg)).toBeCloseTo(expectedNormalLen, 5);
        expect(dotVec3(normalizeVec3(seg), face.normal)).toBeCloseTo(1, 5);
      }
    });

    it('корректно сопоставляет все 14 граней и полюсы комбинации куб + октаэдр', () => {
      const combo = buildCrystal({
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
          {
            id: 'oct',
            hkl: [1, 1, 1],
            distance: 1.2,
            color: '#16a34a',
            visible: true,
          },
        ],
      });

      expect(combo.mesh.faces).toHaveLength(14);

      const buffers = buildCrystalGeometryBuffers(
        combo.mesh,
        combo.projection.poles,
      );
      expect(buffers.triangleCount).toBeGreaterThanOrEqual(28);
      expect(buffers.normalPositions).toHaveLength(14 * 6);

      const seenFaces = new Set<number>();
      for (let t = 0; t < buffers.triangleCount; t += 1) {
        const faceIdx = buffers.triangleToFaceIndex[t];
        const poleIdx = buffers.triangleToPoleIndex[t];
        seenFaces.add(faceIdx);
        expect(poleIdx).toBeGreaterThanOrEqual(0);
        expect(combo.projection.poles[poleIdx].faceIndex).toBe(faceIdx);
      }
      expect(seenFaces.size).toBe(14);

      const withoutPoles = buildCrystalGeometryBuffers(combo.mesh, []);
      for (let t = 0; t < withoutPoles.triangleCount; t += 1) {
        expect(withoutPoles.triangleToPoleIndex[t]).toBe(-1);
      }
    });

    it('возвращает пустые типизированные буферы для пустого меша', () => {
      const empty = buildCrystal({
        cell: { a: 5, b: 5, c: 5, alpha: 90, beta: 90, gamma: 90 },
        symmetry: 'm-3m',
        forms: [],
      });

      const buffers = buildCrystalGeometryBuffers(
        empty.mesh,
        empty.projection.poles,
      );

      expect(buffers.triangleCount).toBe(0);
      expect(buffers.positions).toBeInstanceOf(Float32Array);
      expect(buffers.positions).toHaveLength(0);
      expect(buffers.normals).toBeInstanceOf(Float32Array);
      expect(buffers.normals).toHaveLength(0);
      expect(buffers.triangleToFaceIndex).toBeInstanceOf(Int32Array);
      expect(buffers.triangleToFaceIndex).toHaveLength(0);
      expect(buffers.triangleToPoleIndex).toBeInstanceOf(Int32Array);
      expect(buffers.triangleToPoleIndex).toHaveLength(0);
      expect(buffers.edgePositions).toBeInstanceOf(Float32Array);
      expect(buffers.edgePositions).toHaveLength(0);
      expect(buffers.normalPositions).toBeInstanceOf(Float32Array);
      expect(buffers.normalPositions).toHaveLength(0);
    });
  });

  describe('buildFaceColorBuffer', () => {
    it('различает активную грань, эквивалентную форму и остальные грани с учётом highlightEquivalentForm и приоритета hover', () => {
      const cubeHex = '#2563eb';
      const octHex = '#10b981';
      const combo = buildCrystal({
        cell: { a: 5, b: 5, c: 5, alpha: 90, beta: 90, gamma: 90 },
        symmetry: 'm-3m',
        forms: [
          {
            id: 'cube',
            hkl: [1, 0, 0],
            distance: 1.0,
            color: cubeHex,
            visible: true,
          },
          {
            id: 'oct',
            hkl: [1, 1, 1],
            distance: 1.2,
            color: octHex,
            visible: true,
          },
        ],
      });

      const geom = buildCrystalGeometryBuffers(
        combo.mesh,
        combo.projection.poles,
      );

      const cubePole = combo.projection.poles.find(
        (p) => p.formId === 'cube' && p.faceIndex !== null,
      );
      const octPole = combo.projection.poles.find(
        (p) => p.formId === 'oct' && p.faceIndex !== null,
      );
      expect(cubePole).toBeDefined();
      expect(octPole).toBeDefined();
      if (cubePole === undefined || octPole === undefined) {
        return;
      }

      const colorsWithEquiv = buildFaceColorBuffer(
        combo.mesh,
        combo.projection.poles,
        { hoveredPoleIndex: null, selectedPoleIndex: cubePole.poleIndex },
        true,
      );
      expect(colorsWithEquiv).toHaveLength(geom.triangleCount * 9);

      let directTriIdx = -1;
      let equivTriIdx = -1;
      let otherFormTriIdx = -1;

      for (let t = 0; t < geom.triangleCount; t += 1) {
        const face = combo.mesh.faces[geom.triangleToFaceIndex[t]];
        if (face.faceIndex === cubePole.faceIndex && directTriIdx === -1) {
          directTriIdx = t;
        } else if (
          face.formId === 'cube' &&
          face.faceIndex !== cubePole.faceIndex &&
          equivTriIdx === -1
        ) {
          equivTriIdx = t;
        } else if (face.formId === 'oct' && otherFormTriIdx === -1) {
          otherFormTriIdx = t;
        }
      }

      expect(directTriIdx).toBeGreaterThanOrEqual(0);
      expect(equivTriIdx).toBeGreaterThanOrEqual(0);
      expect(otherFormTriIdx).toBeGreaterThanOrEqual(0);

      const directColor = readTriangleColor(colorsWithEquiv, directTriIdx);
      const equivColor = readTriangleColor(colorsWithEquiv, equivTriIdx);
      const otherColor = readTriangleColor(colorsWithEquiv, otherFormTriIdx);

      const expectedBaseCube = new Color(cubeHex);
      const expectedDirectCube = new Color(cubeHex).lerp(
        new Color('#fde047'),
        0.55,
      );
      const expectedEquivCube = new Color(cubeHex).lerp(
        new Color('#ffffff'),
        0.32,
      );
      const expectedBaseOct = new Color(octHex);

      expect(directColor[0]).toBeCloseTo(expectedDirectCube.r, 5);
      expect(directColor[1]).toBeCloseTo(expectedDirectCube.g, 5);
      expect(directColor[2]).toBeCloseTo(expectedDirectCube.b, 5);

      expect(equivColor[0]).toBeCloseTo(expectedEquivCube.r, 5);
      expect(equivColor[1]).toBeCloseTo(expectedEquivCube.g, 5);
      expect(equivColor[2]).toBeCloseTo(expectedEquivCube.b, 5);

      expect(otherColor[0]).toBeCloseTo(expectedBaseOct.r, 5);
      expect(otherColor[1]).toBeCloseTo(expectedBaseOct.g, 5);
      expect(otherColor[2]).toBeCloseTo(expectedBaseOct.b, 5);

      expect(rgbDistance(directColor, equivColor)).toBeGreaterThan(0.05);
      expect(rgbDistance(directColor, otherColor)).toBeGreaterThan(0.05);
      expect(rgbDistance(equivColor, otherColor)).toBeGreaterThan(0.05);

      // При highlightEquivalentForm = false эквивалентные грани сохраняют исходный базовый цвет
      const colorsWithoutEquiv = buildFaceColorBuffer(
        combo.mesh,
        combo.projection.poles,
        { hoveredPoleIndex: null, selectedPoleIndex: cubePole.poleIndex },
        false,
      );
      const directNoEquiv = readTriangleColor(colorsWithoutEquiv, directTriIdx);
      const equivNoEquiv = readTriangleColor(colorsWithoutEquiv, equivTriIdx);

      expect(directNoEquiv[0]).toBeCloseTo(expectedDirectCube.r, 5);
      expect(directNoEquiv[1]).toBeCloseTo(expectedDirectCube.g, 5);
      expect(directNoEquiv[2]).toBeCloseTo(expectedDirectCube.b, 5);

      expect(equivNoEquiv[0]).toBeCloseTo(expectedBaseCube.r, 5);
      expect(equivNoEquiv[1]).toBeCloseTo(expectedBaseCube.g, 5);
      expect(equivNoEquiv[2]).toBeCloseTo(expectedBaseCube.b, 5);
      expect(rgbDistance(equivColor, equivNoEquiv)).toBeGreaterThan(0.05);

      // Приоритет hoveredPoleIndex над selectedPoleIndex
      const colorsHoverPriority = buildFaceColorBuffer(
        combo.mesh,
        combo.projection.poles,
        {
          hoveredPoleIndex: octPole.poleIndex,
          selectedPoleIndex: cubePole.poleIndex,
        },
      );
      const cubeUnderOctHover = readTriangleColor(
        colorsHoverPriority,
        directTriIdx,
      );
      expect(cubeUnderOctHover[0]).toBeCloseTo(expectedBaseCube.r, 5);
      expect(cubeUnderOctHover[1]).toBeCloseTo(expectedBaseCube.g, 5);
      expect(cubeUnderOctHover[2]).toBeCloseTo(expectedBaseCube.b, 5);

      const octDirectTriIdx = Array.from(
        { length: geom.triangleCount },
        (_, idx) => idx,
      ).find((idx) => geom.triangleToFaceIndex[idx] === octPole.faceIndex);
      expect(octDirectTriIdx).toBeDefined();
      if (octDirectTriIdx !== undefined) {
        const expectedDirectOct = new Color(octHex).lerp(
          new Color('#fde047'),
          0.55,
        );
        const hoveredOctColor = readTriangleColor(
          colorsHoverPriority,
          octDirectTriIdx,
        );
        expect(hoveredOctColor[0]).toBeCloseTo(expectedDirectOct.r, 5);
        expect(hoveredOctColor[1]).toBeCloseTo(expectedDirectOct.g, 5);
        expect(hoveredOctColor[2]).toBeCloseTo(expectedDirectOct.b, 5);
      }
    });
  });

  describe('buildFaceOutlinePositions', () => {
    it('возвращает пустой буфер для null и индексов вне диапазона и строит сдвинутый контур из 24 чисел для грани куба', () => {
      const cube = buildCrystal({
        cell: { a: 5, b: 5, c: 5, alpha: 90, beta: 90, gamma: 90 },
        symmetry: 'm-3m',
        forms: [
          {
            id: 'cube',
            hkl: [1, 0, 0],
            distance: 1,
            color: '#3b82f6',
            visible: true,
          },
        ],
      });

      expect(buildFaceOutlinePositions(cube.mesh, null)).toHaveLength(0);
      expect(buildFaceOutlinePositions(cube.mesh, -1)).toHaveLength(0);
      expect(
        buildFaceOutlinePositions(cube.mesh, cube.mesh.faces.length),
      ).toHaveLength(0);
      expect(buildFaceOutlinePositions(cube.mesh, 99)).toHaveLength(0);

      const faceIndex = 0;
      const face = cube.mesh.faces[faceIndex];
      const outline = buildFaceOutlinePositions(cube.mesh, faceIndex);
      expect(outline).toHaveLength(24);

      const expectedOffset = Math.max(cube.mesh.boundingRadius, 1) * 0.004;
      expect(expectedOffset).toBeGreaterThan(0);

      const m = face.vertexIndices.length;
      for (let i = 0; i < m; i += 1) {
        const base = i * 6;
        const startPt: Vec3 = [
          outline[base],
          outline[base + 1],
          outline[base + 2],
        ];
        const endPt: Vec3 = [
          outline[base + 3],
          outline[base + 4],
          outline[base + 5],
        ];
        const nextBase = ((i + 1) % m) * 6;
        const nextStartPt: Vec3 = [
          outline[nextBase],
          outline[nextBase + 1],
          outline[nextBase + 2],
        ];

        // Замкнутость контура рёбер
        expect(endPt[0]).toBeCloseTo(nextStartPt[0], 6);
        expect(endPt[1]).toBeCloseTo(nextStartPt[1], 6);
        expect(endPt[2]).toBeCloseTo(nextStartPt[2], 6);

        // Строгий сдвиг вершины наружу вдоль face.normal на offset > 0
        const origVertex = cube.mesh.vertices[face.vertexIndices[i]];
        const shift = subVec3(startPt, origVertex);
        const normalShift = dotVec3(shift, face.normal);
        expect(normalShift).toBeGreaterThan(0);
        expect(normalShift).toBeCloseTo(expectedOffset, 5);
        expect(normVec3(shift)).toBeCloseTo(expectedOffset, 5);
      }
    });
  });

  describe('buildCrystallographicAxes', () => {
    it('строит ортогональные оси a, b, c для кубической решётки и корректно масштабирует их длину', () => {
      const cubicLattice = buildLattice({
        a: 5.64,
        b: 5.64,
        c: 5.64,
        alpha: 90,
        beta: 90,
        gamma: 90,
      });

      const axesAtZero = buildCrystallographicAxes(cubicLattice, 0);
      expect(axesAtZero).toHaveLength(3);
      expect(axesAtZero.map((item) => item.axis)).toEqual(['a', 'b', 'c']);
      expect(axesAtZero.map((item) => item.color)).toEqual([
        '#ef4444',
        '#22c55e',
        '#3b82f6',
      ]);
      expect(axesAtZero[0].direction).toEqual([1, 0, 0]);
      expect(axesAtZero[1].direction).toEqual([0, 1, 0]);
      expect(axesAtZero[2].direction).toEqual([0, 0, 1]);

      const expectedLenZero = 1 * 1.45;
      for (const spec of axesAtZero) {
        expect(dotVec3(spec.start, spec.direction)).toBeCloseTo(
          -0.3 * expectedLenZero,
          10,
        );
        expect(dotVec3(spec.end, spec.direction)).toBeCloseTo(
          expectedLenZero,
          10,
        );
        expect(dotVec3(spec.labelPosition, spec.direction)).toBeCloseTo(
          1.14 * expectedLenZero,
          10,
        );
      }

      const axesAt25 = buildCrystallographicAxes(cubicLattice, 2.5);
      const expectedLen25 = 2.5 * 1.45;
      for (const spec of axesAt25) {
        expect(normVec3(spec.end)).toBeCloseTo(expectedLen25, 10);
        expect(dotVec3(spec.start, spec.direction)).toBeCloseTo(
          -0.3 * expectedLen25,
          10,
        );
        expect(dotVec3(spec.labelPosition, spec.direction)).toBeCloseTo(
          1.14 * expectedLen25,
          10,
        );
      }
    });

    it('соблюдает угол 120° между осями a и b в тригональной гексагональной установке (Корунд)', () => {
      const corundumLattice = buildLattice({
        a: 4.754,
        b: 4.754,
        c: 12.99,
        alpha: 90,
        beta: 90,
        gamma: 120,
      });

      const [axisA, axisB, axisC] = buildCrystallographicAxes(
        corundumLattice,
        1.5,
      );

      expect(normVec3(axisA.direction)).toBeCloseTo(1, 12);
      expect(normVec3(axisB.direction)).toBeCloseTo(1, 12);
      expect(normVec3(axisC.direction)).toBeCloseTo(1, 12);

      expect(angleDegBetween(axisA.direction, axisB.direction)).toBeCloseTo(
        120,
        10,
      );
      expect(angleDegBetween(axisA.direction, axisC.direction)).toBeCloseTo(
        90,
        10,
      );
      expect(angleDegBetween(axisB.direction, axisC.direction)).toBeCloseTo(
        90,
        10,
      );
    });

    it('соблюдает моноклинный угол beta = 118.43° между a и c при b ∥ +Y и c ∥ +Z (Гипс)', () => {
      const gypsumLattice = buildLattice({
        a: 5.679,
        b: 15.202,
        c: 6.522,
        alpha: 90,
        beta: 118.43,
        gamma: 90,
      });

      const [axisA, axisB, axisC] = buildCrystallographicAxes(
        gypsumLattice,
        2.0,
      );

      expect(axisB.direction).toEqual([0, 1, 0]);
      expect(axisC.direction).toEqual([0, 0, 1]);
      expect(axisA.direction[1]).toBe(0);
      expect(angleDegBetween(axisA.direction, axisC.direction)).toBeCloseTo(
        118.43,
        10,
      );
      expect(angleDegBetween(axisA.direction, axisB.direction)).toBeCloseTo(
        90,
        10,
      );
    });
  });

  describe('computeCameraPresetPose', () => {
    it('вычисляет корректную дистанцию, орто-размер и ортонормированный базис камеры для всех 4 пресетов', () => {
      const presets: readonly CameraPresetView[] = [
        'isometric',
        'top-z',
        'front-x',
        'side-y',
      ];
      const boundingRadius = 2.0;
      const expectedDist = boundingRadius * 3.8;
      const expectedOrthoHalfSize = boundingRadius * 1.65;

      for (const preset of presets) {
        const pose = computeCameraPresetPose(preset, boundingRadius);
        expect(pose.target).toEqual([0, 0, 0]);
        expect(pose.orthoHalfSize).toBeCloseTo(expectedOrthoHalfSize, 10);

        const toTarget = subVec3(pose.target, pose.position);
        expect(normVec3(toTarget)).toBeCloseTo(expectedDist, 10);

        const forward = normalizeVec3(toTarget);
        const rawRight = crossVec3(forward, pose.up);
        expect(normVec3(rawRight)).toBeGreaterThan(0.85);

        const right = normalizeVec3(rawRight);
        const cameraUp = crossVec3(right, forward);

        // Ортогональность локального базиса камеры (forward, right, cameraUp)
        expect(dotVec3(forward, right)).toBeCloseTo(0, 12);
        expect(dotVec3(forward, cameraUp)).toBeCloseTo(0, 12);
        expect(dotVec3(right, cameraUp)).toBeCloseTo(0, 12);

        if (preset !== 'isometric') {
          expect(dotVec3(forward, pose.up)).toBeCloseTo(0, 12);
        }
      }

      // Проверка минимального масштаба scale = 1 при малом boundingRadius < 1
      const smallPose = computeCameraPresetPose('front-x', 0.25);
      expect(normVec3(smallPose.position)).toBeCloseTo(3.8, 10);
      expect(smallPose.orthoHalfSize).toBeCloseTo(1.65, 10);
    });

    it('строго согласует ракурс top-z со стереопроекцией (+Z на зрителя, +Y вправо, +X вниз)', () => {
      const pose = computeCameraPresetPose('top-z', 1.5);
      const forward = normalizeVec3(subVec3(pose.target, pose.position));
      expect(forward).toEqual([0, 0, -1]);

      const right = crossVec3(forward, pose.up);
      const down: Vec3 = [
        pose.up[0] === 0 ? 0 : -pose.up[0],
        pose.up[1] === 0 ? 0 : -pose.up[1],
        pose.up[2] === 0 ? 0 : -pose.up[2],
      ];

      expect(dotVec3(forward, pose.up)).toBe(0);
      expect(right).toEqual([0, 1, 0]);
      expect(down).toEqual([1, 0, 0]);
    });
  });
});