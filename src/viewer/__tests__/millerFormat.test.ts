import { describe, expect, it } from 'vitest';
import type { MillerIndices } from '../../core/index';
import { buildStructuredMillerLabel } from '../millerFormat';

describe('buildStructuredMillerLabel', () => {
  it('формирует трёхиндексные токены для кубической сингонии и нормализует -0', () => {
    const res = buildStructuredMillerLabel([1, -0, 0], 'cubic', false);

    expect(res.openBracket).toBe('(');
    expect(res.closeBracket).toBe(')');
    expect(res.separated).toBe(false);
    expect(res.plainText).toBe('(100)');
    expect(res.plainText).not.toContain('\u0305');
    expect(res.tokens).toEqual([
      { value: 1, digits: '1', isNegative: false },
      { value: 0, digits: '0', isNegative: false },
      { value: 0, digits: '0', isNegative: false },
    ]);
    expect(Object.is(res.tokens[1].value, 0)).toBe(true);

    // В не-тригональной и не-гексагональной сингонии useBravaisMiller = true сохраняет 3 индекса
    const cubicFourFlag = buildStructuredMillerLabel([1, 0, 0], 'cubic', true);
    expect(cubicFourFlag.tokens).toHaveLength(3);
    expect(cubicFourFlag.plainText).toBe('(100)');
  });

  it('формирует четырёхиндексные токены (hkil) для trigonal / hexagonal при useBravaisMiller = true и 3 токена при false', () => {
    const fourIndex = buildStructuredMillerLabel(
      [2, 0, -1],
      'trigonal',
      true,
      'form',
      'overline',
    );

    expect(fourIndex.openBracket).toBe('{');
    expect(fourIndex.closeBracket).toBe('}');
    expect(fourIndex.tokens).toEqual([
      { value: 2, digits: '2', isNegative: false },
      { value: 0, digits: '0', isNegative: false },
      { value: -2, digits: '2', isNegative: true },
      { value: -1, digits: '1', isNegative: true },
    ]);
    expect(fourIndex.tokens.map((t) => t.isNegative)).toEqual([
      false,
      false,
      true,
      true,
    ]);
    expect(fourIndex.separated).toBe(false);
    expect(fourIndex.plainText).toBe('{2 0 -2 -1}');
    expect(fourIndex.plainText).not.toContain('\u0305');

    const threeIndex = buildStructuredMillerLabel(
      [2, 0, -1],
      'trigonal',
      false,
      'pole',
      'overline',
    );

    expect(threeIndex.tokens).toEqual([
      { value: 2, digits: '2', isNegative: false },
      { value: 0, digits: '0', isNegative: false },
      { value: -1, digits: '1', isNegative: true },
    ]);
    expect(threeIndex.plainText).toBe('(2 0 -1)');
    expect(threeIndex.plainText).not.toContain('\u0305');

    // Несокращённый рефлекс (220) сохраняет исходный порядок
    const nonReduced = buildStructuredMillerLabel([2, 2, 0], 'cubic', false);
    expect(nonReduced.tokens.map((t) => t.value)).toEqual([2, 2, 0]);
    expect(nonReduced.plainText).toBe('(220)');
  });

  it('корректно выбирает скобки pole (...) и form {...}', () => {
    const pole = buildStructuredMillerLabel([0, 0, 1], 'hexagonal', true, 'pole');
    expect(pole.openBracket).toBe('(');
    expect(pole.closeBracket).toBe(')');
    expect(pole.plainText).toBe('(0001)');

    const form = buildStructuredMillerLabel([0, 0, 1], 'hexagonal', true, 'form');
    expect(form.openBracket).toBe('{');
    expect(form.closeBracket).toBe('}');
    expect(form.plainText).toBe('{0001}');
  });

  it('вычисляет флаг separated для стилей overline / minus и многозначных индексов |v| >= 10', () => {
    // [2, 0, -1] в overline → separated = false, в minus → separated = true
    const overlineNeg = buildStructuredMillerLabel(
      [2, 0, -1],
      'trigonal',
      true,
      'pole',
      'overline',
    );
    expect(overlineNeg.separated).toBe(false);

    const minusNeg = buildStructuredMillerLabel(
      [2, 0, -1],
      'trigonal',
      true,
      'pole',
      'minus',
    );
    expect(minusNeg.separated).toBe(true);

    // Положительные однозначные индексы в стиле minus не требуют пробелов
    const minusPos = buildStructuredMillerLabel(
      [1, 0, 0],
      'cubic',
      false,
      'pole',
      'minus',
    );
    expect(minusPos.separated).toBe(false);

    // Многозначные индексы [10, -2, 1] требуют пробелы в обоих стилях
    const multiOverline = buildStructuredMillerLabel(
      [10, -2, 1],
      'orthorhombic',
      false,
      'pole',
      'overline',
    );
    const multiMinus = buildStructuredMillerLabel(
      [10, -2, 1],
      'orthorhombic',
      false,
      'pole',
      'minus',
    );
    expect(multiOverline.separated).toBe(true);
    expect(multiMinus.separated).toBe(true);
    expect(multiOverline.plainText).toBe('(10 -2 1)');
    expect(multiMinus.plainText).toBe('(10 -2 1)');

    // [6, 5, 1] в hexagonal: i = -(6 + 5) = -11 (|i| >= 10) → separated = true в обоих стилях
    const hexLargeIOverline = buildStructuredMillerLabel(
      [6, 5, 1],
      'hexagonal',
      true,
      'form',
      'overline',
    );
    const hexLargeIMinus = buildStructuredMillerLabel(
      [6, 5, 1],
      'hexagonal',
      true,
      'form',
      'minus',
    );
    expect(hexLargeIOverline.tokens.map((t) => t.value)).toEqual([6, 5, -11, 1]);
    expect(hexLargeIOverline.separated).toBe(true);
    expect(hexLargeIMinus.separated).toBe(true);
    expect(hexLargeIOverline.plainText).toBe('{6 5 -11 1}');
    expect(hexLargeIMinus.plainText).toBe('{6 5 -11 1}');
  });

  it('формирует чистый plainText строго без combining overline (\\u0305)', () => {
    const cases: readonly {
      readonly hkl: MillerIndices;
      readonly system: 'cubic' | 'trigonal' | 'hexagonal';
      readonly bravais: boolean;
      readonly brackets: 'pole' | 'form';
      readonly expected: string;
    }[] = [
      {
        hkl: [1, 0, 0],
        system: 'cubic',
        bravais: false,
        brackets: 'pole',
        expected: '(100)',
      },
      {
        hkl: [2, 0, -1],
        system: 'trigonal',
        bravais: true,
        brackets: 'form',
        expected: '{2 0 -2 -1}',
      },
      {
        hkl: [1, -1, 0],
        system: 'cubic',
        bravais: false,
        brackets: 'pole',
        expected: '(1 -1 0)',
      },
      {
        hkl: [1, -1, 0],
        system: 'cubic',
        bravais: false,
        brackets: 'form',
        expected: '{1 -1 0}',
      },
      {
        hkl: [10, -2, 1],
        system: 'cubic',
        bravais: false,
        brackets: 'pole',
        expected: '(10 -2 1)',
      },
    ];

    for (const item of cases) {
      const res = buildStructuredMillerLabel(
        item.hkl,
        item.system,
        item.bravais,
        item.brackets,
      );
      expect(res.plainText).toBe(item.expected);
      expect(res.plainText).not.toContain('\u0305');
    }
  });

  it('выбрасывает Error на нулевых (0, 0, 0) и нецелых индексах', () => {
    expect(() =>
      buildStructuredMillerLabel([0, 0, 0], 'cubic', false),
    ).toThrow(Error);
    expect(() =>
      buildStructuredMillerLabel([0, 0, 0], 'trigonal', true),
    ).toThrow(Error);
    expect(() =>
      buildStructuredMillerLabel([1.5, 0, 0], 'cubic', false),
    ).toThrow(Error);
    expect(() =>
      buildStructuredMillerLabel([Number.NaN, 1, 0], 'hexagonal', true),
    ).toThrow(Error);
  });
});