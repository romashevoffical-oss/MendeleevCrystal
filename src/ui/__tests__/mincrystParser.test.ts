import { describe, expect, it } from 'vitest';
import {
  buildCrystal,
  buildLattice,
  resolveSymmetry,
} from '../../core/index';
import type { UnitCellParams } from '../../core/index';
import {
  FORM_COLOR_PALETTE,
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

describe('parseMincrystTable и candidatesToSimpleForms (Этап 4.1)', () => {
  it('корректно разбирает формат MINCRYST (h k l d I) для полярного Турмалина (R3m, 3m1)', () => {
    const lattice = buildLattice(TOURMALINE_CELL);
    const { pointGroup } = resolveSymmetry('R3m', '3m1');

    const rawTable = `
      # Карточка MINCRYST: Турмалин (R3m)
      h  k  l     d      I
      ---------------------
      2  0 −1   3.480   70
      4  0 -2   1.740   25
      1  1  0   7.975   40
      2  2  0   3.988   60
      2  0  1   3.480   50
    `;

    const result = parseMincrystTable(rawTable, lattice, pointGroup);

    expect(result.detectedLayout).toBe('hkl-d-i');
    expect(result.skippedLines).toHaveLength(0);
    expect(result.rows).toHaveLength(5);

    // Проверка сокращения строковых рефлексов (4, 0, -2) и (2, 2, 0)
    expect(result.rows[0].originalHkl).toEqual([2, 0, -1]);
    expect(result.rows[0].wasReduced).toBe(false);
    expect(result.rows[1].originalHkl).toEqual([4, 0, -2]);
    expect(result.rows[1].primitiveHkl).toEqual([2, 0, -1]);
    expect(result.rows[1].wasReduced).toBe(true);
    expect(result.rows[3].originalHkl).toEqual([2, 2, 0]);
    expect(result.rows[3].primitiveHkl).toEqual([1, 1, 0]);
    expect(result.rows[3].wasReduced).toBe(true);

    // В полярном классе 3m1 рефлексы (2, 0, -1) и (2, 0, 1) остаются разными простыми формами
    expect(result.forms).toHaveLength(3);

    // 1-я форма по убыванию dEffective: призма {110} (слились 1 1 0 и 2 2 0, кратность 6)
    const prism110 = result.forms[0];
    expect(prism110.primitiveHkl).toEqual([1, 1, 0]);
    expect(prism110.representativeRawHkl).toEqual([1, 1, 0]);
    expect(prism110.multiplicity).toBe(6);
    expect(prism110.mergedReflectionsCount).toBe(2);
    expect(prism110.maxIntensity).toBe(60);
    expect(prism110.wasReduced).toBe(true);
    expect(prism110.suggestedDistance).toBe(1.0);
    expect(prism110.color).toBe(FORM_COLOR_PALETTE[0]);

    // 2-я форма: тригональная пирамида {2, 0, -1} (I = 70 > 50 при равном dEffective)
    const pyrNeg = result.forms[1];
    expect(pyrNeg.primitiveHkl).toEqual([2, 0, -1]);
    expect(pyrNeg.representativeRawHkl).toEqual([2, 0, -1]);
    expect(pyrNeg.multiplicity).toBe(3);
    expect(pyrNeg.mergedReflectionsCount).toBe(2);
    expect(pyrNeg.maxIntensity).toBe(70);
    expect(pyrNeg.wasReduced).toBe(true);

    // 3-я форма: отдельная полярная тригональная пирамида {2, 0, 1} (I = 50, кратность 3)
    const pyrPos = result.forms[2];
    expect(pyrPos.primitiveHkl).toEqual([2, 0, 1]);
    expect(pyrPos.representativeRawHkl).toEqual([2, 0, 1]);
    expect(pyrPos.multiplicity).toBe(3);
    expect(pyrPos.mergedReflectionsCount).toBe(1);
    expect(pyrPos.maxIntensity).toBe(50);
    expect(pyrPos.wasReduced).toBe(false);
    expect(pyrPos.orbitKey).not.toBe(pyrNeg.orbitKey);

    expect(result.warnings.length).toBeGreaterThanOrEqual(2);
  });

  it('разбирает классический JCPDS (d I h k l, Галит Fm-3m) и сравнивает режимы bfdh-reflection и bravais-primitive', () => {
    const lattice = buildLattice(HALITE_CELL);
    const { pointGroup } = resolveSymmetry('Fm-3m');

    const jcpdsText = `
      3.256 13 1 1 1
      2.821 100 2 0 0
      1.994 55 2 2 0
      1.410 15 4 0 0
      2.821 80 0 2 0
    `;

    // 1. Режим по умолчанию: 'bfdh-reflection' (с учётом погасаний ГЦК-решётки)
    const bfdhResult = parseMincrystTable(jcpdsText, lattice, pointGroup);

    expect(bfdhResult.detectedLayout).toBe('d-i-hkl');
    expect(bfdhResult.skippedLines).toHaveLength(0);
    expect(bfdhResult.rows).toHaveLength(5);
    expect(bfdhResult.forms).toHaveLength(3);

    const octBfdh = bfdhResult.forms[0];
    expect(octBfdh.primitiveHkl).toEqual([1, 1, 1]);
    expect(octBfdh.multiplicity).toBe(8);
    expect(octBfdh.suggestedDistance).toBe(1.0);

    // (2, 0, 0), (4, 0, 0) и (0, 2, 0) сливаются в куб {1, 0, 0} с представителем [2, 0, 0]
    const cubeBfdh = bfdhResult.forms[1];
    expect(cubeBfdh.primitiveHkl).toEqual([1, 0, 0]);
    expect(cubeBfdh.representativeRawHkl).toEqual([2, 0, 0]);
    expect(cubeBfdh.mergedReflectionsCount).toBe(3);
    expect(cubeBfdh.maxIntensity).toBe(100);
    expect(cubeBfdh.multiplicity).toBe(6);
    expect(cubeBfdh.wasReduced).toBe(true);
    expect(cubeBfdh.suggestedDistance).toBeCloseTo(1.15, 2);

    // Проверяем, что куб {100} и октаэдр {111} одновременно выходят на кристалл Вульфа
    const crystal = buildCrystal({
      cell: HALITE_CELL,
      symmetry: 'Fm-3m',
      forms: candidatesToSimpleForms(bfdhResult.forms.slice(0, 2)),
    });
    expect(crystal.diagnostics.isClosed).toBe(true);
    expect(crystal.diagnostics.degenerateFormIds).toHaveLength(0);
    expect(crystal.mesh.faces).toHaveLength(14);

    // 2. Классический режим Бравэ: 'bravais-primitive' (без учёта погасаний)
    const bravaisResult = parseMincrystTable(jcpdsText, lattice, pointGroup, {
      distanceMode: 'bravais-primitive',
    });

    expect(bravaisResult.forms[0].primitiveHkl).toEqual([1, 0, 0]);
    expect(bravaisResult.forms[0].suggestedDistance).toBe(1.0);

    const octBravais = bravaisResult.forms.find(
      (f) =>
        f.primitiveHkl[0] === 1 &&
        f.primitiveHkl[1] === 1 &&
        f.primitiveHkl[2] === 1,
    );
    expect(octBravais).toBeDefined();
    expect(octBravais?.suggestedDistance).toBeCloseTo(1.73, 2);
  });

  it('поддерживает формат 2theta-d-i-hkl (Корунд R-3c), табуляцию, точку с запятой и русские запятые', () => {
    const lattice = buildLattice(CORUNDUM_CELL);
    const { pointGroup } = resolveSymmetry('R-3c');

    const tsvWithCommas = [
      '2Theta\td, Å\tInt\th\tk\tl',
      '25,58\t3,479\t75\t0\t1\t2',
      '35,15\t2,551\t90\t1\t0\t4',
      '37,78\t2,377\t40\t1\t1\t0',
      '41,68\t2,165\t2\t0\t0\t6',
      '52,55\t1,740\t45\t0\t2\t4',
    ].join('\n');

    const tsvResult = parseMincrystTable(tsvWithCommas, lattice, pointGroup);

    expect(tsvResult.detectedLayout).toBe('2theta-d-i-hkl');
    expect(tsvResult.skippedLines).toHaveLength(0);
    expect(tsvResult.rows).toHaveLength(5);
    expect(tsvResult.rows[1].twoTheta).toBeCloseTo(35.15, 5);
    expect(tsvResult.rows[1].dObserved).toBeCloseTo(2.551, 5);
    expect(tsvResult.rows[1].intensity).toBe(90);

    // (0 2 4) сливается с (0 1 2), а (0 0 6) сокращается до пинакоида {0 0 1} (кратность 2)
    expect(tsvResult.forms).toHaveLength(4);
    const pinacoid = tsvResult.forms.find(
      (f) =>
        f.primitiveHkl[0] === 0 &&
        f.primitiveHkl[1] === 0 &&
        Math.abs(f.primitiveHkl[2]) === 1,
    );
    expect(pinacoid).toBeDefined();
    expect(pinacoid?.multiplicity).toBe(2);
    expect(pinacoid?.representativeRawHkl).toEqual([0, 0, 6]);
    expect(pinacoid?.wasReduced).toBe(true);

    // Проверка разделителя ';' без заголовка с нумерацией строк
    const semicolonText = [
      '1) 35,15; 2,551; 90; 1; 0; 4',
      '2. 37,78; 2,377; 40; (1 1 0)',
    ].join('\n');

    const semiResult = parseMincrystTable(semicolonText, lattice, pointGroup);
    expect(semiResult.detectedLayout).toBe('2theta-d-i-hkl');
    expect(semiResult.skippedLines).toHaveLength(0);
    expect(semiResult.forms).toHaveLength(2);
  });

  it('разбирает список индексов hkl-only, скобки и 4-индексные символы Бравэ — Миллера (hkil)', () => {
    const lattice = buildLattice(CORUNDUM_CELL);
    const { pointGroup } = resolveSymmetry('R-3c');

    const hklList = `
      (1 0 -1 4)
      {1, 1, -2, 0}
      [0, 0, 0, 2]
      1. 0, 1, 2
      (1 1 0 4)
    `;

    const result = parseMincrystTable(hklList, lattice, pointGroup);

    expect(result.detectedLayout).toBe('hkl-only');
    expect(result.rows).toHaveLength(4);
    expect(result.rows[0].originalHkl).toEqual([1, 0, 4]);
    expect(result.rows[1].originalHkl).toEqual([1, 1, 0]);
    expect(result.rows[2].originalHkl).toEqual([0, 0, 2]);
    expect(result.rows[2].primitiveHkl).toEqual([0, 0, 1]);
    expect(result.rows[2].wasReduced).toBe(true);
    expect(result.rows[3].originalHkl).toEqual([0, 1, 2]);

    // Строка (1 1 0 4) нарушает тождество h + k + i = 0 и попадает в skippedLines
    expect(result.skippedLines).toHaveLength(1);
    expect(result.skippedLines[0].text).toBe('(1 1 0 4)');
  });

  it('безопасно обрабатывает краевые случаи, (0 0 0), мусорные строки и конвертацию candidatesToSimpleForms', () => {
    const lattice = buildLattice(HALITE_CELL);
    const { pointGroup } = resolveSymmetry('Fm-3m');

    // Пустой ввод и комментарии не вызывают исключений
    const emptyResult = parseMincrystTable(
      '   \n# только комментарий\n// ещё строка\n=====\n',
      lattice,
      pointGroup,
    );
    expect(emptyResult.rows).toHaveLength(0);
    expect(emptyResult.forms).toHaveLength(0);
    expect(emptyResult.skippedLines).toHaveLength(0);
    expect(emptyResult.warnings).toHaveLength(0);

    // Нулевые индексы (0 0 0) и мусорные строки попадают в skippedLines, валидные формы сохраняются
    const dirtyTable = [
      'h k l',
      '1 0 0',
      '(0 0 0)',
      '1 1 0',
      'некорректная мусорная строка xyz',
      '1 1 1',
      '2 1 0',
      '2 1 1',
      '2 2 1',
      '3 2 1',
      '12 34',
    ].join('\n');

    const parsed = parseMincrystTable(dirtyTable, lattice, pointGroup, {
      maxDistance: 2.2,
    });

    expect(parsed.detectedLayout).toBe('hkl-only');
    expect(parsed.rows).toHaveLength(7);
    expect(parsed.forms).toHaveLength(7);
    expect(parsed.skippedLines).toHaveLength(3);
    expect(parsed.skippedLines[0]).toEqual({
      lineNumber: 3,
      text: '(0 0 0)',
      reason: 'Нулевые индексы (0, 0, 0) недопустимы',
    });

    // Проверка верхнего клампа maxDistance = 2.2 для высокоиндексной формы {3, 2, 1}
    const highOrderForm = parsed.forms[parsed.forms.length - 1];
    expect(highOrderForm.suggestedDistance).toBe(2.2);

    // Проверка лимита видимости по умолчанию (6) и кастомного maxVisibleCount (3)
    const defaultSimpleForms = candidatesToSimpleForms(parsed.forms);
    expect(defaultSimpleForms).toHaveLength(7);
    expect(defaultSimpleForms.filter((f) => f.visible)).toHaveLength(6);
    expect(defaultSimpleForms[6].visible).toBe(false);

    const top3SimpleForms = candidatesToSimpleForms(parsed.forms, 3);
    expect(top3SimpleForms.map((f) => f.visible)).toEqual([
      true,
      true,
      true,
      false,
      false,
      false,
      false,
    ]);

    // Все сгенерированные id уникальны и безошибочно принимаются buildCrystal
    const uniqueIds = new Set(defaultSimpleForms.map((f) => f.id));
    expect(uniqueIds.size).toBe(defaultSimpleForms.length);

    const built = buildCrystal({
      cell: HALITE_CELL,
      symmetry: 'Fm-3m',
      forms: defaultSimpleForms,
    });
    expect(built.diagnostics.isClosed).toBe(true);
  });
});