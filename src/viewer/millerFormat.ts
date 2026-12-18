import { reduceMillerIndices, toBravaisMiller } from '../core/index';
import type { CrystalSystem, MillerIndices } from '../core/index';

/** Тип скобок кристаллографического обозначения: `'pole'` для грани `(hkl)` или `'form'` для простой формы `{hkl}`. */
export type MillerBracketKind = 'pole' | 'form';

/** Стиль визуального отображения отрицательных индексов Миллера: надстрочная черта или знак минуса. */
export type NegativeIndexStyle = 'overline' | 'minus';

/** Структурированный токен одного целочисленного индекса Миллера или Бравэ — Миллера. */
export interface MillerIndexToken {
  /** Исходное целое значение индекса с нормализацией знакового нуля `-0` в `0`. */
  readonly value: number;
  /** Строковая запись модуля индекса (`String(Math.abs(value))`). */
  readonly digits: string;
  /** Признак отрицательного индекса (`value < 0`). */
  readonly isNegative: boolean;
}

/**
 * Структурированное представление кристаллографического символа `(hkl)` / `{hkl}` / `(hkil)` / `{hkil}`
 * для типографской отрисовки в HTML, SVG и Canvas 2D без Unicode combining overline (`\u0305`).
 */
export interface StructuredMillerLabel {
  /** Открывающая скобка (`'('` для полюса/грани или `'{'` для простой формы). */
  readonly openBracket: '(' | '{';
  /** Закрывающая скобка (`')'` для полюса/грани или `'}'` для простой формы). */
  readonly closeBracket: ')' | '}';
  /** Упорядоченный массив токенов индексов (3 для `(hkl)` или 4 для `(hkil)`). */
  readonly tokens: readonly MillerIndexToken[];
  /**
   * Требуется ли пробельный разделитель между токенами при визуальном рендере:
   * `true`, если `|value| >= 10` хотя бы у одного индекса либо `style === 'minus'` при наличии отрицательных индексов.
   */
  readonly separated: boolean;
  /**
   * Чистая текстовая запись без `\u0305` (например, `'(100)'`, `'{1 -1 0}'`, `'{2 0 -2 -1}'`, `'(10 -2 1)'`),
   * пригодная для `title`, `aria-label` и копирования в буфер обмена.
   */
  readonly plainText: string;
}

/** Нормализует знаковый нуль `-0` в `+0` для детерминированных токенов и сравнений. */
function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

/**
 * Преобразует целочисленные индексы Миллера `(h, k, l)` в структурированный набор токенов
 * с учётом сингонии, четырёхиндексной записи Бравэ — Миллера, типа скобок и стиля отрицательных индексов.
 *
 * Исходный порядок отражения (например, `(220)`) сохраняется без сокращения на НОД, но проходит
 * строгую валидацию целочисленности и неравенства `(0, 0, 0)` через функции математического ядра.
 *
 * @param hkl Целочисленные ненулевые индексы Миллера `(h, k, l)`.
 * @param system Кристаллографическая сингония (`CrystalSystem`).
 * @param useBravaisMiller Использовать ли четырёхиндексную запись `(hkil)` для `trigonal` и `hexagonal`.
 * @param bracketKind Тип скобок (`'pole'` → `(...)`, `'form'` → `{...}`, по умолчанию `'pole'`).
 * @param style Стиль отображения отрицательных индексов (`'overline'` или `'minus'`, по умолчанию `'overline'`).
 * @returns Структурированное описание `StructuredMillerLabel` без символа `\u0305`.
 * @throws {Error} Если `hkl` не является кортежем из 3 целых ненулевых чисел.
 */
export function buildStructuredMillerLabel(
  hkl: MillerIndices,
  system: CrystalSystem,
  useBravaisMiller: boolean,
  bracketKind: MillerBracketKind = 'pole',
  style: NegativeIndexStyle = 'overline',
): StructuredMillerLabel {
  if (!Array.isArray(hkl) || hkl.length !== 3) {
    throw new Error(
      'Индексы Миллера должны быть кортежем из трёх целых чисел.',
    );
  }

  const shouldUseFourIndex =
    useBravaisMiller && (system === 'trigonal' || system === 'hexagonal');

  let indices: readonly number[];
  if (shouldUseFourIndex) {
    indices = toBravaisMiller(hkl);
  } else {
    // Валидация целочисленности и неравенства (0, 0, 0) через ядро без сокращения исходного порядка
    reduceMillerIndices(hkl);
    indices = [
      normalizeZero(hkl[0]),
      normalizeZero(hkl[1]),
      normalizeZero(hkl[2]),
    ];
  }

  const tokens: readonly MillerIndexToken[] = indices.map((rawValue) => {
    const value = normalizeZero(rawValue);
    return {
      value,
      digits: String(Math.abs(value)),
      isNegative: value < 0,
    };
  });

  const hasMultiDigit = tokens.some((token) => Math.abs(token.value) >= 10);
  const hasNegative = tokens.some((token) => token.isNegative);
  const separated = hasMultiDigit || (style === 'minus' && hasNegative);

  const openBracket: '(' | '{' = bracketKind === 'form' ? '{' : '(';
  const closeBracket: ')' | '}' = bracketKind === 'form' ? '}' : ')';

  const plainSeparator = hasMultiDigit || hasNegative ? ' ' : '';
  const plainBody = tokens
    .map((token) => (token.isNegative ? `-${token.digits}` : token.digits))
    .join(plainSeparator);

  return {
    openBracket,
    closeBracket,
    tokens,
    separated,
    plainText: `${openBracket}${plainBody}${closeBracket}`,
  };
}