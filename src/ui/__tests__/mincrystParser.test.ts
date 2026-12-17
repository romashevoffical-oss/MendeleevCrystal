import { describe, expect, it } from 'vitest';
import {
  buildCrystal,
  buildLattice,
  computePlane,
  resolveSymmetry,
} from '../../core/index';
import type { UnitCellParams } from '../../core/index';
import {
  candidatesToSimpleForms,
  parseMincrystTable,
} from '../mincrystParser';

const TOURMALINE_CELL: UnitCellParams = {
  a: 15.951,
  b: 15.951,
  c: 7.24,
  alpha: 90,
  beta: 90,
  gamma: 120,
};

const HALITE_CELL: UnitCellParams = {
  a: 5.64,
  b: 5.64,
  c: 5.64,
  alpha: 90,
  beta: 90,
  gamma: 90,
};

const CORUNDUM_CELL: UnitCellParams = {
  a: 4.754,
  b: 4.754,
  c: 12.99,
  alpha: 90,
  beta: 90,
  gamma: 120,
};

describe('mincrystParser — реальный многострочный буфер обмена MINCRYST и прямой перенос d', () => {
  it('корректно разбирает реальный многострочный буфер MINCRYST для Турмалина (R3m, 3m1) и строит замкнутый кристалл', () => {
    const lattice = buildLattice(TOURMALINE_CELL);
    const { pointGroup } = resolveSymmetry('R3m', '3m1');

    const rawMincrystClipboard = [
      '1\t5\t0\t-1\t',
      '2.58124',
      '100.00',
      '2\t2\t1\t-2\t',
      '2.97491',
      '84.00',
      '3\t2\t2\t0\t',
      '3.98775',
      '70.70',
      '4\t2\t1\t1\t',
      '4.23485',
      '63.10',
    ].join('\n');

    const result = parseMincrystTable(rawMincrystClipboard, lattice, pointGroup);

    expect(result.detectedLayout).toBe('mincryst-multiline');
    expect(result.skippedLines).toHaveLength(0);
    expect(result.rows).toHaveLength(4);
    expect(result.forms).toHaveLength(4);

    // Номера начальных строк блоков и объединённый rawLine
    expect(result.rows.map((r) => r.lineNumber)).toEqual([1, 4, 7, 10]);
    expect(result.rows[0].rawLine).toBe('1\t5\t0\t-1 | 2.58124 | 100.00');

    // Исходный порядок первого появления в таблице сохранён
    expect(result.forms.map((f) => f.primitiveHkl)).toEqual([
      [5, 0, -1],
      [2, 1, -2],
      [1, 1, 0],
      [2, 1, 1],
    ]);

    // Кратный рефлекс (2 2 0) сокращён до (1 1 0) с сохранением representativeRawHkl
    expect(result.forms[2].representativeRawHkl).toEqual([2, 2, 0]);
    expect(result.forms[2].wasReduced).toBe(true);
    expect(result.forms[0].wasReduced).toBe(false);

    // Буквальный перенос d из таблицы без деления на dMax и без обрезки до 3.0
    const expectedDistances = [2.58124, 2.97491, 3.98775, 4.23485];
    expect(result.forms.map((f) => f.dObserved)).toEqual(expectedDistances);
    expect(result.forms.map((f) => f.dEffective)).toEqual(expectedDistances);
    expect(result.forms.map((f) => f.suggestedDistance)).toEqual(
      expectedDistances,
    );

    // Интенсивности
    expect(result.forms.map((f) => f.maxIntensity)).toEqual([
      100, 84, 70.7, 63.1,
    ]);

    // Теоретические dCalculated совпадают с табличными dObserved в пределах 1e-3 Å
    for (const form of result.forms) {
      expect(form.dObserved).not.toBeNull();
      expect(Math.abs(form.dCalculated - (form.dObserved ?? 0))).toBeLessThan(
        1e-3,
      );
    }

    // Сквозное построение полиэдра Вульфа через buildCrystal
    const simpleForms = candidatesToSimpleForms(result.forms);
    expect(simpleForms).toHaveLength(4);
    expect(simpleForms.every((f) => f.visible)).toBe(true);
    expect(simpleForms.map((f) => f.distance)).toEqual(expectedDistances);

    const crystal = buildCrystal({
      cell: TOURMALINE_CELL,
      symmetry: 'R3m',
      setting: '3m1',
      forms: simpleForms,
    });

    expect(crystal.mesh.isClosed).toBe(true);
    expect(crystal.diagnostics.isClosed).toBe(true);
    expect(crystal.mesh.volume).not.toBeNull();
    expect((crystal.mesh.volume ?? 0) > 0).toBe(true);
    expect(crystal.mesh.surfaceArea).not.toBeNull();
    expect((crystal.mesh.surfaceArea ?? 0) > 0).toBe(true);
    const vCount = crystal.mesh.vertices.length;
    const eCount = crystal.mesh.edges.length;
    const fCount = crystal.mesh.faces.length;
    expect(vCount - eCount + fCount).toBe(2);
  });

  it('распознаёт многострочный MINCRYST без колонки № (Вариант Б: 3 целых + d + опционально I)', () => {
    const lattice = buildLattice(TOURMALINE_CELL);
    const { pointGroup } = resolveSymmetry('R3m', '3m1');

    const rawNoRowNum = [
      '5\t0\t-1',
      '2.58124',
      '100.00',
      '2\t1\t-2',
      '2.97491',
      '2\t2\t0',
      '3.98775',
      '70.70',
    ].join('\n');

    const result = parseMincrystTable(rawNoRowNum, lattice, pointGroup);

    expect(result.detectedLayout).toBe('mincryst-multiline');
    expect(result.skippedLines).toHaveLength(0);
    expect(result.rows).toHaveLength(3);
    expect(result.forms.map((f) => f.primitiveHkl)).toEqual([
      [5, 0, -1],
      [2, 1, -2],
      [1, 1, 0],
    ]);
    expect(result.forms.map((f) => f.suggestedDistance)).toEqual([
      2.58124, 2.97491, 3.98775,
    ]);
    expect(result.forms.map((f) => f.maxIntensity)).toEqual([100, null, 70.7]);
  });

  it('распознаёт многострочные 4-индексные (hkil) блоки без № и Вариант В с 5 целыми (№ h k i l)', () => {
    const lattice = buildLattice(CORUNDUM_CELL);
    const { pointGroup } = resolveSymmetry('R-3c');

    // Вариант В: 5 целых (№ h k i l) + d + I
    const rawFiveInts = [
      '1\t0\t1\t-1\t2',
      '3.479',
      '75',
      '2\t1\t0\t-1\t4',
      '2.551',
      '90',
    ].join('\n');

    const resFive = parseMincrystTable(rawFiveInts, lattice, pointGroup);
    expect(resFive.detectedLayout).toBe('mincryst-multiline');
    expect(resFive.skippedLines).toHaveLength(0);
    expect(resFive.forms.map((f) => f.primitiveHkl)).toEqual([
      [0, 1, 2],
      [1, 0, 4],
    ]);
    expect(resFive.forms.map((f) => f.suggestedDistance)).toEqual([
      3.479, 2.551,
    ]);

    // Чисто 4-индексные (h k i l) без № (t0 + t1 + t2 === 0 и t0 не идут как 1, 2, 3...)
    const rawPureHkil = [
      '0\t1\t-1\t2',
      '3.479',
      '75',
      '1\t1\t-2\t0',
      '2.379',
      '40',
    ].join('\n');

    const resPureHkil = parseMincrystTable(rawPureHkil, lattice, pointGroup);
    expect(resPureHkil.detectedLayout).toBe('mincryst-multiline');
    expect(resPureHkil.skippedLines).toHaveLength(0);
    expect(resPureHkil.forms.map((f) => f.primitiveHkl)).toEqual([
      [0, 1, 2],
      [1, 1, 0],
    ]);
    expect(resPureHkil.forms.map((f) => f.suggestedDistance)).toEqual([
      3.479, 2.379,
    ]);
  });

  it('распознаёт однострочный MINCRYST с ведущей колонкой номера № без точки/скобки', () => {
    const lattice = buildLattice(TOURMALINE_CELL);
    const { pointGroup } = resolveSymmetry('R3m', '3m1');

    const singleLineNumbered = [
      '1\t5\t0\t-1\t2.58124\t100.00',
      '2\t2\t1\t-2\t2.97491\t84.00',
      '3\t2\t2\t0\t3.98775\t70.70',
      '4\t2\t1\t1\t4.23485\t63.10',
    ].join('\n');

    const result = parseMincrystTable(singleLineNumbered, lattice, pointGroup);

    expect(result.detectedLayout).toBe('hkl-d-i');
    expect(result.skippedLines).toHaveLength(0);
    expect(result.rows).toHaveLength(4);
    expect(result.forms.map((f) => f.primitiveHkl)).toEqual([
      [5, 0, -1],
      [2, 1, -2],
      [1, 1, 0],
      [2, 1, 1],
    ]);
    expect(result.forms.map((f) => f.dObserved)).toEqual([
      2.58124, 2.97491, 3.98775, 4.23485,
    ]);
    expect(result.forms.map((f) => f.suggestedDistance)).toEqual([
      2.58124, 2.97491, 3.98775, 4.23485,
    ]);
    expect(result.forms.map((f) => f.maxIntensity)).toEqual([
      100, 84, 70.7, 63.1,
    ]);
  });
});

describe('mincrystParser — обратная совместимость однострочных форматов и режимы БФДХ', () => {
  it('hkl-d-i: в режиме table-d-direct переносит наибольшее табличное d для объединённой орбиты и сохраняет порядок', () => {
    const lattice = buildLattice(HALITE_CELL);
    const { pointGroup } = resolveSymmetry('Fm-3m');

    const table = [
      'h;k;l;d(A);I',
      '4;0;0;1,410;6',
      '2;0;0;2,821;100',
      '1;1;1;3,256;12',
      '2;2;0;1,994;55',
    ].join('\n');

    const result = parseMincrystTable(table, lattice, pointGroup);

    expect(result.detectedLayout).toBe('hkl-d-i');
    expect(result.skippedLines).toHaveLength(0);
    expect(result.rows).toHaveLength(4);
    expect(result.forms).toHaveLength(3);

    // Порядок первого появления: {100} (из 400 и 200), затем {111}, затем {110}
    expect(result.forms.map((f) => f.primitiveHkl)).toEqual([
      [1, 0, 0],
      [1, 1, 1],
      [1, 1, 0],
    ]);

    // Из (400) с 1.410 и (200) с 2.821 побеждает максимальное табличное d = 2.821
    expect(result.forms[0].mergedReflectionsCount).toBe(2);
    expect(result.forms[0].wasReduced).toBe(true);
    expect(result.forms[0].representativeRawHkl).toEqual([2, 0, 0]);
    expect(result.forms[0].dObserved).toBe(2.821);
    expect(result.forms[0].dEffective).toBe(2.821);
    expect(result.forms[0].suggestedDistance).toBe(2.821);
    expect(result.forms[0].dCalculated).toBeCloseTo(2.82, 5);
    expect(result.forms[0].dPrimitive).toBeCloseTo(5.64, 5);

    // {111} не обрезается до 3.0 в режиме table-d-direct
    expect(result.forms[1].suggestedDistance).toBe(3.256);
    expect(result.forms[2].suggestedDistance).toBe(1.994);
  });

  it('d-i-hkl (JCPDS) и 2theta-d-i-hkl: автоопределение и буквальный перенос d по умолчанию', () => {
    const lattice = buildLattice(HALITE_CELL);
    const { pointGroup } = resolveSymmetry('Fm-3m');

    const jcpdsText = [
      'd(A)   I    h  k  l',
      '2.821  100  2  0  0',
      '1.994  55   2  2  0',
      '3.256  12   1  1  1',
    ].join('\n');

    const jcpdsRes = parseMincrystTable(jcpdsText, lattice, pointGroup);
    expect(jcpdsRes.detectedLayout).toBe('d-i-hkl');
    expect(jcpdsRes.skippedLines).toHaveLength(0);
    expect(jcpdsRes.forms.map((f) => f.primitiveHkl)).toEqual([
      [1, 0, 0],
      [1, 1, 0],
      [1, 1, 1],
    ]);
    expect(jcpdsRes.forms.map((f) => f.suggestedDistance)).toEqual([
      2.821, 1.994, 3.256,
    ]);

    const twoThetaText = [
      '2theta  d      I    h  k  l',
      '31.69   2.821  100  2  0  0',
      '45.45   1.994  55   2  2  0',
      '27.37   3.256  12   1  1  1',
    ].join('\n');

    const thetaRes = parseMincrystTable(twoThetaText, lattice, pointGroup);
    expect(thetaRes.detectedLayout).toBe('2theta-d-i-hkl');
    expect(thetaRes.skippedLines).toHaveLength(0);
    expect(thetaRes.rows[0].twoTheta).toBe(31.69);
    expect(thetaRes.forms.map((f) => f.suggestedDistance)).toEqual([
      2.821, 1.994, 3.256,
    ]);
  });

  it('hkl-only: использует расчётное dCalculated и добавляет единичное предупреждение об отсутствии колонки d', () => {
    const lattice = buildLattice(HALITE_CELL);
    const { pointGroup } = resolveSymmetry('Fm-3m');

    const hklOnlyText = ['2 0 0', '1 1 1', '0 0 0', 'невалидная строка'].join(
      '\n',
    );

    const result = parseMincrystTable(hklOnlyText, lattice, pointGroup);

    expect(result.detectedLayout).toBe('hkl-only');
    expect(result.rows).toHaveLength(2);
    expect(result.forms).toHaveLength(2);
    expect(result.skippedLines).toHaveLength(2);

    const d200 = computePlane(lattice, [2, 0, 0]).dSpacing;
    const d111 = computePlane(lattice, [1, 1, 1]).dSpacing;

    expect(result.forms[0].dObserved).toBeNull();
    expect(result.forms[0].dCalculated).toBeCloseTo(d200, 10);
    expect(result.forms[0].dEffective).toBeCloseTo(d200, 10);
    expect(result.forms[0].suggestedDistance).toBe(
      Math.round(d200 * 100000) / 100000,
    );

    expect(result.forms[1].dObserved).toBeNull();
    expect(result.forms[1].dCalculated).toBeCloseTo(d111, 10);
    expect(result.forms[1].suggestedDistance).toBe(
      Math.round(d111 * 100000) / 100000,
    );

    const missingDWarnings = result.warnings.filter((w) =>
      w.includes('В таблице отсутствует колонка d'),
    );
    expect(missingDWarnings).toHaveLength(1);
    expect(missingDWarnings[0]).toBe(
      'В таблице отсутствует колонка d: для стартовых расстояний D использовано расчётное межплоскостное расстояние d_hkl по параметрам ячейки.',
    );
  });

  it('поддерживает режимы авторасчёта БФДХ (bfdh-reflection и bravais-primitive) с сортировкой и клампингом maxDistance', () => {
    const lattice = buildLattice(HALITE_CELL);
    const { pointGroup } = resolveSymmetry('Fm-3m');

    const table = [
      'h  k  l  d(A)   I',
      '2  0  0  2.820  100',
      '1  1  1  3.256  12',
      '2  2  0  1.994  55',
      '6  2  0  0.892  5',
    ].join('\n');

    // 1. Режим bfdh-reflection: сортировка по убыванию dCalculated (111 > 200 > 220 > 620)
    const bfdhRes = parseMincrystTable(table, lattice, pointGroup, {
      distanceMode: 'bfdh-reflection',
      maxDistance: 2.5,
    });

    expect(bfdhRes.forms.map((f) => f.primitiveHkl)).toEqual([
      [1, 1, 1],
      [1, 0, 0],
      [1, 1, 0],
      [3, 1, 0],
    ]);
    expect(bfdhRes.forms[0].suggestedDistance).toBe(1.0);
    expect(bfdhRes.forms[1].suggestedDistance).toBe(1.15);
    expect(bfdhRes.forms[2].suggestedDistance).toBe(1.63);
    // (620) имеет dMax / d_eff ≈ 3.65 > maxDistance (2.5) → обрезается до 2.5
    expect(bfdhRes.forms[3].suggestedDistance).toBe(2.5);

    // 2. Режим bravais-primitive: сортировка по убыванию dPrimitive (100 > 110 > 111 > 310)
    const bravaisRes = parseMincrystTable(table, lattice, pointGroup, {
      distanceMode: 'bravais-primitive',
      maxDistance: 2.8,
    });

    expect(bravaisRes.forms.map((f) => f.primitiveHkl)).toEqual([
      [1, 0, 0],
      [1, 1, 0],
      [1, 1, 1],
      [3, 1, 0],
    ]);
    expect(bravaisRes.forms[0].suggestedDistance).toBe(1.0);
    expect(bravaisRes.forms[1].suggestedDistance).toBe(1.41);
    expect(bravaisRes.forms[2].suggestedDistance).toBe(1.73);
    // (310) имеет dMax / d_prim = sqrt(10) ≈ 3.16 > maxDistance (2.8) → обрезается до 2.8
    expect(bravaisRes.forms[3].suggestedDistance).toBe(2.8);
  });
});