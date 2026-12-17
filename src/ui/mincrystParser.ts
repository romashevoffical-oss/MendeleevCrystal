import {
  computePlane,
  generateMillerOrbit,
  reduceMillerIndices,
} from '../core/index';
import type {
  LatticeData,
  MillerIndices,
  PointGroupData,
  SimpleFormInput,
} from '../core/index';

/**
 * Контрастная научная палитра из 12 HEX-цветов для автоматической окраски
 * импортированных простых кристаллографических форм `{hkl}`.
 */
export const FORM_COLOR_PALETTE: readonly string[] = [
  '#3b82f6',
  '#f59e0b',
  '#10b981',
  '#ef4444',
  '#8b5cf6',
  '#ec4899',
  '#06b6d4',
  '#84cc16',
  '#f97316',
  '#6366f1',
  '#14b8a6',
  '#e11d48',
];

/** Формат расположения колонок дифракционной таблицы JCPDS / MINCRYST. */
export type TableColumnLayout =
  | 'auto'
  | 'mincryst-multiline'
  | 'hkl-d-i'
  | 'd-i-hkl'
  | '2theta-d-i-hkl'
  | 'hkl-only';

/**
 * Режим расчёта стартовых центральных расстояний `D` для импортированных простых форм:
 * - `'table-d-direct'` — прямой буквальный перенос табличного `d` в Å (без деления на `dMax` и без клампинга);
 * - `'bfdh-reflection'` — закон БФДХ с учётом погасаний (по исходному рефлексу с максимальным `d_hkl`);
 * - `'bravais-primitive'` — классический закон Бравэ по примитивным индексам `d_{hkl, prim}`.
 */
export type BfdhDistanceMode =
  | 'table-d-direct'
  | 'bfdh-reflection'
  | 'bravais-primitive';

/** Разобранная строка дифракционного рефлекса из входной текстовой таблицы. */
export interface ParsedReflectionRow {
  /** Номер строки в исходном тексте (начиная с `1`; для многострочного блока — номер первой строки). */
  readonly lineNumber: number;
  /** Исходный текст строки (для многострочного блока — строки блока через `' | '`). */
  readonly rawLine: string;
  /** Исходные целочисленные индексы Миллера рефлекса `(h, k, l)`. */
  readonly originalHkl: MillerIndices;
  /** Приведённые взаимно простые индексы Миллера `(h/g, k/g, l/g)`. */
  readonly primitiveHkl: MillerIndices;
  /** Признак сокращения кратного рефлекса (`true`, если `gcd(|h|, |k|, |l|) > 1`). */
  readonly wasReduced: boolean;
  /** Наблюдаемое межплоскостное расстояние `d` из таблицы в Å (`null`, если отсутствует). */
  readonly dObserved: number | null;
  /** Относительная интенсивность рефлекса `I` из таблицы (`null`, если отсутствует). */
  readonly intensity: number | null;
  /** Угол дифракции `2theta` в градусах из таблицы (`null`, если отсутствует). */
  readonly twoTheta: number | null;
}

/** Дедуплицированный по точечной симметрии кандидат простой кристаллографической формы `{hkl}`. */
export interface ParsedSimpleFormCandidate {
  /** Примитивные индексы Миллера базовой грани простой формы. */
  readonly primitiveHkl: MillerIndices;
  /** Исходный рефлекс данной формы с наибольшим теоретическим `dSpacing` (например, `[2, 0, 0]` из `(200)` и `(400)`). */
  readonly representativeRawHkl: MillerIndices;
  /** Канонический строковый ключ симметрийной орбиты в активной точечной группе. */
  readonly orbitKey: string;
  /** Кратность (число граней) простой формы в заданной `pointGroup`. */
  readonly multiplicity: number;
  /** Наибольшее буквальное табличное `d` (в Å) среди объединённых строк этой простой формы (`null`, если колонка `d` отсутствует). */
  readonly dObserved: number | null;
  /** Теоретическое межплоскостное расстояние `computePlane(lattice, representativeRawHkl).dSpacing` в Å. */
  readonly dCalculated: number;
  /** Эффективное межплоскостное расстояние в Å, использованное в выбранном режиме расчёта `D`. */
  readonly dEffective: number;
  /** Теоретическое межплоскостное расстояние примитивной плоскости в Å (`computePlane(lattice, primitiveHkl).dSpacing`). */
  readonly dPrimitive: number;
  /** Рекомендуемое стартовое центральное расстояние `D` (буквальное `d` до 5 знаков в `'table-d-direct'` или БФДХ в `[1.0, maxDistance]`). */
  readonly suggestedDistance: number;
  /** Максимальная табличная интенсивность среди всех объединённых рефлексов формы (`null`, если интенсивности не заданы). */
  readonly maxIntensity: number | null;
  /** Количество строк исходной таблицы, объединившихся в данную простую форму. */
  readonly mergedReflectionsCount: number;
  /** Сокращался ли хотя бы один рефлекс, вошедший в данную простую форму. */
  readonly wasReduced: boolean;
  /** Назначенный цвет простой формы из `FORM_COLOR_PALETTE`. */
  readonly color: string;
}

/** Дополнительные параметры разбора таблицы рефлексов и расчёта стартовых расстояний `D`. */
export interface MincrystParseOptions {
  /** Формат колонок входной таблицы (по умолчанию `'auto'`). */
  readonly layout?: TableColumnLayout;
  /** Режим расчёта стартовых расстояний `D` (по умолчанию `'table-d-direct'`). */
  readonly distanceMode?: BfdhDistanceMode;
  /** Верхнее ограничение стартового центрального расстояния `D` в режимах БФДХ (по умолчанию `3.0`, минимум `1.0`). */
  readonly maxDistance?: number;
}

/** Полный результат разбора таблицы рефлексов JCPDS / MINCRYST и группировки простых форм. */
export interface MincrystParseResult {
  /** Фактически использованный или автоматически определённый формат колонок таблицы. */
  readonly detectedLayout: Exclude<TableColumnLayout, 'auto'>;
  /** Все успешно распознанные строки рефлексов в порядке следования в таблице. */
  readonly rows: readonly ParsedReflectionRow[];
  /** Уникальные простые формы (в исходном порядке таблицы для `'table-d-direct'` или по убыванию `dEffective` для БФДХ). */
  readonly forms: readonly ParsedSimpleFormCandidate[];
  /** Нераспознанные или кристаллографически невалидные строки с номером и причиной пропуска на русском языке. */
  readonly skippedLines: readonly {
    readonly lineNumber: number;
    readonly text: string;
    readonly reason: string;
  }[];
  /** Сводные информационные предупреждения и подсказки по результатам импорта. */
  readonly warnings: readonly string[];
}

/** Однострочные форматы таблиц (без `'auto'` и `'mincryst-multiline'`). */
type SingleLineColumnLayout = Exclude<
  TableColumnLayout,
  'auto' | 'mincryst-multiline'
>;

/** Верхний предел центрального расстояния `D` по умолчанию для режимов БФДХ. */
const DEFAULT_MAX_DISTANCE = 3.0;
/** Число видимых по умолчанию главных форм при конвертации в `SimpleFormInput[]`. */
const DEFAULT_MAX_VISIBLE_FORMS = 6;
/** Допуск равенства теоретических межплоскостных расстояний `d` (в Å) при сортировке и выборе представителя. */
const D_SPACING_TIE_EPS = 1e-9;
/** Максимальное число первых валидных строк, анализируемых при эвристическом определении формата колонок. */
const MAX_HEURISTIC_SAMPLE_LINES = 12;
/** Текст предупреждения при отсутствии табличной колонки `d` в режиме `'table-d-direct'`. */
const MISSING_D_COLUMN_WARNING =
  'В таблице отсутствует колонка d: для стартовых расстояний D использовано расчётное межплоскостное расстояние d_hkl по параметрам ячейки.';
/** Регулярное выражение для замены различных Unicode-минусов и тире на ASCII-дефис `'-'`. */
const UNICODE_MINUS_REGEX = /[−–—\u2212\u2010-\u2015\uFE58\uFE63\uFF0D]/g;
/** Регулярное выражение горизонтальных линий-разделителей таблиц (`---`, `===`, `|---|---|`). */
const SEPARATOR_LINE_REGEX = /^(?:[-=_*+|─━═]\s*){3,}$/;
/** Регулярное выражение начального порядкового номера строки (`1) `, `2. `, `10); `). */
const LEADING_ROW_NUMBER_REGEX = /^\d+[.)](?:\s+|;\s*)/;
/** Регулярное выражение одиночного числового токена (целого или с десятичной точкой / экспонентой). */
const NUMERIC_TOKEN_REGEX = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
/** Регулярное выражение строго целочисленного токена без десятичной точки. */
const INTEGER_TOKEN_REGEX = /^[+-]?\d+$/;
/** Регулярное выражение числовой ячейки с точкой или русской десятичной запятой. */
const SINGLE_CELL_NUMBER_REGEX = /^[+-]?\d+(?:[.,]\d+)?(?:[eE][+-]?\d+)?$/;
/** Регулярное выражение компактной записи 3 или 4 целых индексов через запятую (`1,0,-1` или `1,0,-1,4`). */
const COMPACT_COMMA_INDICES_REGEX = /^[+-]?\d+(?:,[+-]?\d+){2,3}$/;
/** Регулярное выражение пары цифр через одну запятую (`2,821`, `31,69`, `3,5`, `1,0`). */
const SINGLE_COMMA_DIGITS_REGEX = /^[+-]?\d+,\d+$/;

/** Распознанный числовой токен строки с признаком строгой целочисленной записи. */
interface NumericToken {
  readonly value: number;
  readonly isInt: boolean;
}

/** Предварительно токенизированная строка с данными для этапа эвристики и разбора колонок. */
interface PreprocessedDataLine {
  readonly lineNumber: number;
  readonly rawLine: string;
  readonly trimmedText: string;
  readonly tokensResult:
    | { readonly ok: true; readonly tokens: readonly NumericToken[] }
    | { readonly ok: false; readonly reason: string };
}

/** Свёрнутый многострочный блок MINCRYST (`[№] h k [i] l` + `d` + опционально `I`). */
interface FoldedMultilineBlock {
  readonly kind: 'block';
  readonly lineNumber: number;
  readonly rawLine: string;
  readonly trimmedText: string;
  readonly firstTokens: readonly NumericToken[];
  readonly dObserved: number;
  readonly intensity: number | null;
}

/** Несвёрнутая строка при сканировании многострочных блоков MINCRYST. */
interface FoldedUnmatchedLine {
  readonly kind: 'unmatched';
  readonly line: PreprocessedDataLine;
}

/** Элемент потока после попытки свёртки многострочных блоков MINCRYST. */
type FoldedMultilineItem = FoldedMultilineBlock | FoldedUnmatchedLine;

/** Извлечённые из одной строки значения колонок до проверки `(0, 0, 0)` и симметрии. */
interface ExtractedColumns {
  readonly hkl: MillerIndices;
  readonly dObserved: number | null;
  readonly intensity: number | null;
  readonly twoTheta: number | null;
}

/** Нормализует знаковый нуль `-0` в `+0` для детерминированных кортежей и тестов. */
function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

/** Округляет буквальное межплоскостное расстояние `d` до 5 знаков после запятой. */
function roundDirectDistance(value: number): number {
  return normalizeZero(Math.round(value * 100000) / 100000);
}

/** Лексикографически сравнивает две тройки индексов Миллера `(h, k, l)`. */
function compareMillerIndices(a: MillerIndices, b: MillerIndices): number {
  if (a[0] !== b[0]) {
    return a[0] - b[0];
  }
  if (a[1] !== b[1]) {
    return a[1] - b[1];
  }
  return a[2] - b[2];
}

/**
 * Проверяет, является ли строка заголовком таблицы рефлексов, и при успехе
 * возвращает соответствующий однострочный формат колонок (иначе `null`).
 */
function detectHeaderLayout(
  dashNormalizedLine: string,
): SingleLineColumnLayout | null {
  const preCleaned = dashNormalizedLine
    .toLowerCase()
    .replace(/\b2\s*(?:theta|θ|th)\b/g, '2theta')
    .replace(/\bi\s*\/\s*i(?:0|100|max)?\b/g, 'int')
    .replace(/[([]\s*(?:a|å|ang|angstrom|deg|°|%)\s*[)\]]/g, ' ');
  const rawWords = preCleaned
    .replace(/[,;:|()[\]{}]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0);
  if (rawWords.length === 0) {
    return null;
  }
  // Наличие самостоятельных чисел исключает трактовку строки как заголовка
  for (const word of rawWords) {
    if (NUMERIC_TOKEN_REGEX.test(word)) {
      return null;
    }
  }
  let hklPos = rawWords.findIndex((w) => w === 'hkl' || w === 'hkil');
  if (hklPos === -1) {
    const hIdx = rawWords.indexOf('h');
    const kIdx = hIdx !== -1 ? rawWords.indexOf('k', hIdx + 1) : -1;
    const lIdx = kIdx !== -1 ? rawWords.indexOf('l', kIdx + 1) : -1;
    if (hIdx !== -1 && kIdx !== -1 && lIdx !== -1) {
      hklPos = hIdx;
    }
  }
  if (hklPos === -1) {
    return null;
  }
  const thetaTokens = new Set([
    '2theta',
    '2-theta',
    'twotheta',
    'theta',
    '2θ',
    'θ',
    '2th',
  ]);
  const dTokens = new Set([
    'd',
    'dhkl',
    'd_hkl',
    'd-hkl',
    'dobs',
    'd_obs',
    'dcalc',
    'd_calc',
    'dspacing',
    'd-spacing',
  ]);
  const thetaPos = rawWords.findIndex((w) => thetaTokens.has(w));
  const dPos = rawWords.findIndex((w) => dTokens.has(w));
  if (thetaPos !== -1 && dPos !== -1 && thetaPos < dPos && dPos < hklPos) {
    return '2theta-d-i-hkl';
  }
  if (thetaPos !== -1 && dPos === -1 && thetaPos < hklPos) {
    return '2theta-d-i-hkl';
  }
  if (dPos !== -1 && dPos < hklPos) {
    return 'd-i-hkl';
  }
  if (dPos !== -1 && hklPos < dPos) {
    return 'hkl-d-i';
  }
  if (dPos === -1 && thetaPos === -1) {
    return 'hkl-only';
  }
  return 'hkl-d-i';
}

/** Разбивает фрагмент строки с пробельным/запятым разделением на строковые числовые токены. */
function splitSpaceAndCommaSegment(segment: string): readonly string[] {
  const cleaned = segment
    .replace(/[()[\]{}]/g, ' ')
    .replace(/,(?=\s|$)/g, ' ')
    .replace(/\s+,/g, ' ')
    .trim();
  if (cleaned.length === 0) {
    return [];
  }
  const preliminary: string[] = [];
  for (const part of cleaned.split(/\s+/)) {
    if (COMPACT_COMMA_INDICES_REGEX.test(part)) {
      preliminary.push(...part.split(','));
    } else {
      preliminary.push(part);
    }
  }
  const totalCount = preliminary.length;
  const resolved: string[] = [];
  for (const part of preliminary) {
    if (SINGLE_COMMA_DIGITS_REGEX.test(part)) {
      const commaIdx = part.indexOf(',');
      const decimalsCount = part.length - commaIdx - 1;
      // Одиночное число на строке, >= 2 цифр после запятой или >= 3 токенов трактуются как русская десятичная запятая
      if (totalCount === 1 || decimalsCount >= 2 || totalCount >= 3) {
        resolved.push(part.replace(',', '.'));
      } else {
        resolved.push(...part.split(','));
      }
    } else {
      resolved.push(part);
    }
  }
  return resolved;
}

/** Извлекает массив типизированных числовых токенов из нормализованной строки данных. */
function tokenizeNumericLine(
  dashNormalizedLine: string,
):
  | { readonly ok: true; readonly tokens: readonly NumericToken[] }
  | { readonly ok: false; readonly reason: string } {
  const body = dashNormalizedLine.replace(LEADING_ROW_NUMBER_REGEX, '').trim();
  if (body.length === 0) {
    return {
      ok: false,
      reason: 'Строка не содержит числовых данных',
    };
  }
  const rawStringTokens: string[] = [];
  if (body.includes('\t') || body.includes(';')) {
    const cells = body.split(/[\t;]+/);
    for (const rawCell of cells) {
      const strippedCell = rawCell.replace(/[()[\]{}]/g, ' ').trim();
      if (strippedCell.length === 0) {
        continue;
      }
      if (SINGLE_CELL_NUMBER_REGEX.test(strippedCell)) {
        rawStringTokens.push(strippedCell.replace(',', '.'));
      } else {
        rawStringTokens.push(...splitSpaceAndCommaSegment(strippedCell));
      }
    }
  } else {
    rawStringTokens.push(...splitSpaceAndCommaSegment(body));
  }
  if (rawStringTokens.length === 0) {
    return {
      ok: false,
      reason: 'Строка не содержит числовых данных',
    };
  }
  const tokens: NumericToken[] = [];
  for (const strTok of rawStringTokens) {
    if (!NUMERIC_TOKEN_REGEX.test(strTok)) {
      return {
        ok: false,
        reason: 'Не удалось распознать числовые значения в строке',
      };
    }
    const num = Number(strTok);
    if (!Number.isFinite(num)) {
      return {
        ok: false,
        reason: 'Некорректное числовое значение в строке',
      };
    }
    const isInt = INTEGER_TOKEN_REGEX.test(strTok) && Number.isSafeInteger(num);
    tokens.push({
      value: normalizeZero(num),
      isInt,
    });
  }
  return { ok: true, tokens };
}

/** Проверяет, образуют ли 3 числовых токена небольшую тройку типичных индексов Миллера. */
function hasTypicalMillerMagnitude(
  t0: NumericToken,
  t1: NumericToken,
  t2: NumericToken,
): boolean {
  return (
    Math.abs(t0.value) <= 20 &&
    Math.abs(t1.value) <= 20 &&
    Math.abs(t2.value) <= 20
  );
}

/**
 * Определяет, трактовать ли пакет 4-целых строк (`t0, t1, t2, t3`) как `№ h k l`
 * (вместо 4-индексного `(h, k, i, l)`).
 *
 * Возвращает `true`, если хотя бы у одной строки `t0 + t1 + t2 !== 0`,
 * либо в пакете из >= 2 строк первые токены `t0 >= 1` строго возрастают (`1, 2, 3...`).
 */
function shouldTreatFourIntBatchAsRowNumbered(
  fourIntTokenLists: readonly (readonly NumericToken[])[],
): boolean {
  if (fourIntTokenLists.length === 0) {
    return false;
  }
  const hasNonHkilSum = fourIntTokenLists.some(
    (t) => t[0].value + t[1].value + t[2].value !== 0,
  );
  if (hasNonHkilSum) {
    return true;
  }
  if (fourIntTokenLists.length < 2) {
    return false;
  }
  for (let idx = 0; idx < fourIntTokenLists.length; idx += 1) {
    const cur = fourIntTokenLists[idx][0].value;
    if (cur < 1) {
      return false;
    }
    if (idx > 0 && cur <= fourIntTokenLists[idx - 1][0].value) {
      return false;
    }
  }
  return true;
}

/**
 * Проверяет, может ли первая строка начинать многострочный блок MINCRYST:
 * 3 целых (`h k l`), 4 целых (`№ h k l` или `h k i l`) либо 5 целых (`№ h k i l` при `t1 + t2 + t3 === 0`).
 */
function isMultilineHklHeaderTokens(tokens: readonly NumericToken[]): boolean {
  if (tokens.length < 3 || tokens.length > 5) {
    return false;
  }
  for (const tok of tokens) {
    if (!tok.isInt) {
      return false;
    }
  }
  if (tokens.length === 5) {
    return (
      tokens[0].value >= 1 &&
      tokens[1].value + tokens[2].value + tokens[3].value === 0
    );
  }
  return true;
}

/**
 * Выполняет проход распознавания и свёртки многострочных блоков буфера обмена MINCRYST
 * (строка целых индексов + строка с 1 положительным числом `d` + опционально строка с 1 числом `I >= 0`).
 */
function foldMincrystMultilineBlocks(
  lines: readonly PreprocessedDataLine[],
): {
  readonly items: readonly FoldedMultilineItem[];
  readonly blockCount: number;
} {
  const items: FoldedMultilineItem[] = [];
  let blockCount = 0;
  let idx = 0;
  while (idx < lines.length) {
    const line0 = lines[idx];
    const line1 = lines[idx + 1];
    if (
      line0.tokensResult.ok &&
      line1 !== undefined &&
      line1.tokensResult.ok &&
      isMultilineHklHeaderTokens(line0.tokensResult.tokens) &&
      line1.tokensResult.tokens.length === 1 &&
      line1.tokensResult.tokens[0].value > 0
    ) {
      const dObserved = line1.tokensResult.tokens[0].value;
      const line2 = lines[idx + 2];
      let intensity: number | null = null;
      let consumed = 2;
      const blockTexts: string[] = [line0.trimmedText, line1.trimmedText];
      if (
        line2 !== undefined &&
        line2.tokensResult.ok &&
        line2.tokensResult.tokens.length === 1 &&
        line2.tokensResult.tokens[0].value >= 0
      ) {
        intensity = line2.tokensResult.tokens[0].value;
        consumed = 3;
        blockTexts.push(line2.trimmedText);
      }
      const combinedText = blockTexts.join(' | ');
      items.push({
        kind: 'block',
        lineNumber: line0.lineNumber,
        rawLine: combinedText,
        trimmedText: combinedText,
        firstTokens: line0.tokensResult.tokens,
        dObserved,
        intensity,
      });
      blockCount += 1;
      idx += consumed;
    } else {
      items.push({
        kind: 'unmatched',
        line: line0,
      });
      idx += 1;
    }
  }
  return { items, blockCount };
}

/** Извлекает `(h, k, l)` из первой строки свёрнутого многострочного блока MINCRYST. */
function extractMultilineBlockHkl(
  firstTokens: readonly NumericToken[],
  batchFourIntIsRowNumbered: boolean,
):
  | { readonly ok: true; readonly hkl: MillerIndices }
  | { readonly ok: false; readonly reason: string } {
  // Вариант Б: 3 целых (h, k, l) без колонки №
  if (firstTokens.length === 3) {
    return {
      ok: true,
      hkl: [
        normalizeZero(firstTokens[0].value),
        normalizeZero(firstTokens[1].value),
        normalizeZero(firstTokens[2].value),
      ],
    };
  }
  // Вариант А: 4 целых (№ h k l или 4-индексный h k i l)
  if (firstTokens.length === 4) {
    if (batchFourIntIsRowNumbered && firstTokens[0].value >= 1) {
      return {
        ok: true,
        hkl: [
          normalizeZero(firstTokens[1].value),
          normalizeZero(firstTokens[2].value),
          normalizeZero(firstTokens[3].value),
        ],
      };
    }
    if (
      firstTokens[0].value + firstTokens[1].value + firstTokens[2].value ===
      0
    ) {
      return {
        ok: true,
        hkl: [
          normalizeZero(firstTokens[0].value),
          normalizeZero(firstTokens[1].value),
          normalizeZero(firstTokens[3].value),
        ],
      };
    }
    return {
      ok: false,
      reason:
        'Четырёхиндексный символ Бравэ — Миллера (hkil) должен удовлетворять условию h + k + i = 0',
    };
  }
  // Вариант В: 5 целых (№ h k i l) с проверкой t1 + t2 + t3 === 0
  if (
    firstTokens.length === 5 &&
    firstTokens[0].value >= 1 &&
    firstTokens[1].value + firstTokens[2].value + firstTokens[3].value === 0
  ) {
    return {
      ok: true,
      hkl: [
        normalizeZero(firstTokens[1].value),
        normalizeZero(firstTokens[2].value),
        normalizeZero(firstTokens[4].value),
      ],
    };
  }
  return {
    ok: false,
    reason: 'Не удалось извлечь индексы Миллера из многострочного блока MINCRYST',
  };
}

/** Эвристически определяет однострочный формат колонок таблицы по первым валидным числовым строкам. */
function detectLayoutHeuristically(
  lines: readonly PreprocessedDataLine[],
): SingleLineColumnLayout {
  const scores: Record<SingleLineColumnLayout, number> = {
    'hkl-d-i': 0,
    'd-i-hkl': 0,
    '2theta-d-i-hkl': 0,
    'hkl-only': 0,
  };
  let sampled = 0;
  for (const line of lines) {
    if (!line.tokensResult.ok) {
      continue;
    }
    const t = line.tokensResult.tokens;
    if (t.length < 3) {
      continue;
    }
    sampled += 1;
    // 1. hkl-only: ровно 3 целых (h k l) или 4 целых (h k i l) с h + k + i = 0
    if (t.length === 3 && t[0].isInt && t[1].isInt && t[2].isInt) {
      scores['hkl-only'] += 6;
    } else if (
      t.length === 4 &&
      t[0].isInt &&
      t[1].isInt &&
      t[2].isInt &&
      t[3].isInt &&
      t[0].value + t[1].value + t[2].value === 0
    ) {
      scores['hkl-only'] += 6;
    }
    // 2. hkl-d-i: стандартный h k l d I [2theta], 4-индексный h k i l d I или однострочный MINCRYST № h k l d I
    if (
      t.length === 6 &&
      t[0].isInt &&
      t[0].value >= 1 &&
      t[1].isInt &&
      t[2].isInt &&
      t[3].isInt &&
      t[4].value > 0 &&
      t[5].value >= 0
    ) {
      let pts = 3;
      if (!t[4].isInt) {
        pts += 4;
      }
      if (hasTypicalMillerMagnitude(t[1], t[2], t[3])) {
        pts += 2;
      }
      if (t[0].value + t[1].value + t[2].value !== 0) {
        pts += 2;
      }
      scores['hkl-d-i'] += pts;
    } else if (
      t.length >= 5 &&
      t[0].isInt &&
      t[1].isInt &&
      t[2].isInt &&
      t[3].value > 0 &&
      t[4].value >= 0 &&
      (t.length < 6 || (t[5].value > 0 && t[5].value < 180))
    ) {
      let pts = 3;
      if (!t[3].isInt) {
        pts += 4;
      }
      if (t.length >= 6 && !t[5].isInt) {
        pts += 3;
      }
      if (hasTypicalMillerMagnitude(t[0], t[1], t[2])) {
        pts += 2;
      }
      scores['hkl-d-i'] += pts;
    } else if (
      t.length >= 6 &&
      t[0].isInt &&
      t[1].isInt &&
      t[2].isInt &&
      t[3].isInt &&
      t[0].value + t[1].value + t[2].value === 0 &&
      t[4].value > 0 &&
      t[5].value >= 0
    ) {
      scores['hkl-d-i'] += !t[4].isInt ? 6 : 3;
    }
    // 3. d-i-hkl: 5 чисел (d, I, h, k, l) либо 6 чисел с 4-индексным (h k i l)
    if (
      t.length === 5 &&
      t[0].value > 0 &&
      t[1].value >= 0 &&
      t[2].isInt &&
      t[3].isInt &&
      t[4].isInt
    ) {
      let pts = 3;
      if (!t[0].isInt) {
        pts += 4;
      }
      if (hasTypicalMillerMagnitude(t[2], t[3], t[4])) {
        pts += 2;
      }
      scores['d-i-hkl'] += pts;
    } else if (
      t.length === 6 &&
      !t[0].isInt &&
      t[0].value > 0 &&
      t[1].value >= 0 &&
      t[2].isInt &&
      t[3].isInt &&
      t[4].isInt &&
      t[5].isInt &&
      t[2].value + t[3].value + t[4].value === 0
    ) {
      scores['d-i-hkl'] += 4;
    }
    // 4. 2theta-d-i-hkl: 6 чисел (2theta, d, I, h, k, l) либо 7 чисел с 4-индексным (h k i l)
    if (
      t.length === 6 &&
      t[0].value > 0 &&
      t[0].value < 180 &&
      t[1].value > 0 &&
      t[2].value >= 0 &&
      t[3].isInt &&
      t[4].isInt &&
      t[5].isInt
    ) {
      let pts = 3;
      if (!t[0].isInt) {
        pts += 4;
      }
      if (!t[1].isInt) {
        pts += 4;
      }
      if (hasTypicalMillerMagnitude(t[3], t[4], t[5])) {
        pts += 2;
      }
      scores['2theta-d-i-hkl'] += pts;
    } else if (
      t.length === 7 &&
      t[0].value > 0 &&
      t[0].value < 180 &&
      t[1].value > 0 &&
      t[2].value >= 0 &&
      t[3].isInt &&
      t[4].isInt &&
      t[5].isInt &&
      t[6].isInt &&
      t[3].value + t[4].value + t[5].value === 0
    ) {
      scores['2theta-d-i-hkl'] += 8;
    }
    if (sampled >= MAX_HEURISTIC_SAMPLE_LINES) {
      break;
    }
  }
  const orderedLayouts: readonly SingleLineColumnLayout[] = [
    'hkl-d-i',
    'd-i-hkl',
    '2theta-d-i-hkl',
    'hkl-only',
  ];
  let bestLayout: SingleLineColumnLayout = 'hkl-d-i';
  let bestScore = scores['hkl-d-i'];
  for (const candidate of orderedLayouts) {
    if (scores[candidate] > bestScore) {
      bestScore = scores[candidate];
      bestLayout = candidate;
    }
  }
  return bestLayout;
}

/** Извлекает тройку `(h, k, l)` из 3- или 4-индексного среза целочисленных токенов. */
function parseMillerSlice(
  slice: readonly NumericToken[],
):
  | { readonly ok: true; readonly hkl: MillerIndices }
  | { readonly ok: false; readonly reason: string } {
  if (slice.length === 3) {
    if (!slice[0].isInt || !slice[1].isInt || !slice[2].isInt) {
      return {
        ok: false,
        reason: 'Индексы Миллера (h, k, l) должны быть целыми числами',
      };
    }
    return {
      ok: true,
      hkl: [
        normalizeZero(slice[0].value),
        normalizeZero(slice[1].value),
        normalizeZero(slice[2].value),
      ],
    };
  }
  if (slice.length === 4) {
    if (
      !slice[0].isInt ||
      !slice[1].isInt ||
      !slice[2].isInt ||
      !slice[3].isInt
    ) {
      return {
        ok: false,
        reason:
          'Индексы Бравэ — Миллера (h, k, i, l) должны быть целыми числами',
      };
    }
    if (slice[0].value + slice[1].value + slice[2].value !== 0) {
      return {
        ok: false,
        reason:
          'Четырёхиндексный символ Бравэ — Миллера (hkil) должен удовлетворять условию h + k + i = 0',
      };
    }
    return {
      ok: true,
      hkl: [
        normalizeZero(slice[0].value),
        normalizeZero(slice[1].value),
        normalizeZero(slice[3].value),
      ],
    };
  }
  return {
    ok: false,
    reason:
      'Ожидались 3 индекса Миллера (h k l) или 4 индекса Бравэ — Миллера (h k i l)',
  };
}

/** Извлекает значения колонок из числовых токенов строки согласно выбранному однострочному `layout`. */
function extractRowByLayout(
  tokens: readonly NumericToken[],
  layout: SingleLineColumnLayout,
  hklDiLeadingNumberedBatch: boolean,
):
  | { readonly ok: true; readonly data: ExtractedColumns }
  | { readonly ok: false; readonly reason: string } {
  switch (layout) {
    case 'hkl-only': {
      const parsedHkl = parseMillerSlice(tokens);
      if (!parsedHkl.ok) {
        return parsedHkl;
      }
      return {
        ok: true,
        data: {
          hkl: parsedHkl.hkl,
          dObserved: null,
          intensity: null,
          twoTheta: null,
        },
      };
    }
    case 'hkl-d-i': {
      if (tokens.length < 4) {
        return {
          ok: false,
          reason:
            'Недостаточно колонок для формата hkl-d-i (ожидались h, k, l, d, I)',
        };
      }
      // Однострочный MINCRYST с ведущей колонкой номера без точки/скобки: № h k l d I
      if (
        tokens.length === 6 &&
        tokens[0].isInt &&
        tokens[0].value >= 1 &&
        tokens[1].isInt &&
        tokens[2].isInt &&
        tokens[3].isInt &&
        tokens[4].value > 0 &&
        tokens[5].value >= 0 &&
        (hklDiLeadingNumberedBatch ||
          tokens[0].value + tokens[1].value + tokens[2].value !== 0)
      ) {
        return {
          ok: true,
          data: {
            hkl: [
              normalizeZero(tokens[1].value),
              normalizeZero(tokens[2].value),
              normalizeZero(tokens[3].value),
            ],
            dObserved: tokens[4].value,
            intensity: tokens[5].value,
            twoTheta: null,
          },
        };
      }
      // Однострочный MINCRYST с ведущей колонкой номера и 4-индексным символом: № h k i l d I
      if (
        tokens.length === 7 &&
        tokens[0].isInt &&
        tokens[0].value >= 1 &&
        tokens[1].isInt &&
        tokens[2].isInt &&
        tokens[3].isInt &&
        tokens[4].isInt &&
        tokens[0].value + tokens[1].value + tokens[2].value !== 0 &&
        tokens[1].value + tokens[2].value + tokens[3].value === 0 &&
        tokens[5].value > 0 &&
        tokens[6].value >= 0
      ) {
        return {
          ok: true,
          data: {
            hkl: [
              normalizeZero(tokens[1].value),
              normalizeZero(tokens[2].value),
              normalizeZero(tokens[4].value),
            ],
            dObserved: tokens[5].value,
            intensity: tokens[6].value,
            twoTheta: null,
          },
        };
      }
      // Проверка 4-индексной записи Бравэ — Миллера: h k i l d I [2theta]
      const isFourIndexRow =
        tokens.length >= 6 &&
        tokens[0].isInt &&
        tokens[1].isInt &&
        tokens[2].isInt &&
        tokens[3].isInt &&
        tokens[0].value + tokens[1].value + tokens[2].value === 0 &&
        (!tokens[4].isInt || tokens.length >= 7);
      const hklLen = isFourIndexRow ? 4 : 3;
      const parsedHkl = parseMillerSlice(tokens.slice(0, hklLen));
      if (!parsedHkl.ok) {
        return parsedHkl;
      }
      const dToken = tokens[hklLen];
      if (dToken === undefined || dToken.value <= 0) {
        return {
          ok: false,
          reason:
            'Межплоскостное расстояние d должно быть положительным числом',
        };
      }
      const iToken = tokens[hklLen + 1];
      if (iToken !== undefined && iToken.value < 0) {
        return {
          ok: false,
          reason: 'Интенсивность рефлекса I не может быть отрицательной',
        };
      }
      const thetaToken = tokens[hklLen + 2];
      if (
        thetaToken !== undefined &&
        (thetaToken.value <= 0 || thetaToken.value >= 180)
      ) {
        return {
          ok: false,
          reason: 'Угол дифракции 2theta должен лежать в интервале (0°, 180°)',
        };
      }
      return {
        ok: true,
        data: {
          hkl: parsedHkl.hkl,
          dObserved: dToken.value,
          intensity: iToken !== undefined ? iToken.value : null,
          twoTheta: thetaToken !== undefined ? thetaToken.value : null,
        },
      };
    }
    case 'd-i-hkl': {
      if (tokens.length !== 5 && tokens.length !== 6) {
        return {
          ok: false,
          reason:
            'Неверное число колонок для формата d-i-hkl (ожидались d, I, h, k, l)',
        };
      }
      const dVal = tokens[0].value;
      const iVal = tokens[1].value;
      if (dVal <= 0) {
        return {
          ok: false,
          reason:
            'Межплоскостное расстояние d должно быть положительным числом',
        };
      }
      if (iVal < 0) {
        return {
          ok: false,
          reason: 'Интенсивность рефлекса I не может быть отрицательной',
        };
      }
      const parsedHkl = parseMillerSlice(tokens.slice(2));
      if (!parsedHkl.ok) {
        return parsedHkl;
      }
      return {
        ok: true,
        data: {
          hkl: parsedHkl.hkl,
          dObserved: dVal,
          intensity: iVal,
          twoTheta: null,
        },
      };
    }
    case '2theta-d-i-hkl': {
      if (tokens.length !== 6 && tokens.length !== 7) {
        return {
          ok: false,
          reason:
            'Неверное число колонок для формата 2theta-d-i-hkl (ожидались 2theta, d, I, h, k, l)',
        };
      }
      const twoThetaVal = tokens[0].value;
      const dVal = tokens[1].value;
      const iVal = tokens[2].value;
      if (twoThetaVal <= 0 || twoThetaVal >= 180) {
        return {
          ok: false,
          reason: 'Угол дифракции 2theta должен лежать в интервале (0°, 180°)',
        };
      }
      if (dVal <= 0) {
        return {
          ok: false,
          reason:
            'Межплоскостное расстояние d должно быть положительным числом',
        };
      }
      if (iVal < 0) {
        return {
          ok: false,
          reason: 'Интенсивность рефлекса I не может быть отрицательной',
        };
      }
      const parsedHkl = parseMillerSlice(tokens.slice(3));
      if (!parsedHkl.ok) {
        return parsedHkl;
      }
      return {
        ok: true,
        data: {
          hkl: parsedHkl.hkl,
          dObserved: dVal,
          intensity: iVal,
          twoTheta: twoThetaVal,
        },
      };
    }
  }
}

/**
 * Разбирает текстовую дифракционную таблицу рефлексов JCPDS / MINCRYST, автоматически приводит
 * кратные отражения к примитивным индексам Миллера, дедуплицирует эквивалентные грани по орбитам
 * точечной группы и формирует стартовые центральные расстояния `D`.
 *
 * Поддерживаются многострочный буфер обмена сайта MINCRYST (`mincryst-multiline`), однострочные
 * форматы `hkl-d-i` (включая строки с ведущим номером `№`), `d-i-hkl` (классический JCPDS),
 * `2theta-d-i-hkl`, списки `hkl-only`, четырёхиндексные символы `(hkil)`, разделители пробелами,
 * табуляцией (`\t`), точкой с запятой (`;`) и русская десятичная запятая (`2,821`).
 *
 * По умолчанию используется режим `'table-d-direct'` (прямой перенос табличного `d` в Å с
 * сохранением исходного порядка форм); дополнительно доступны режимы авторасчёта БФДХ
 * `'bfdh-reflection'` и `'bravais-primitive'`.
 *
 * @param rawText Исходный многострочный текст таблицы из буфера обмена.
 * @param lattice Предвычисленные метрические данные элементарной ячейки `LatticeData`.
 * @param pointGroup Активная точечная кристаллографическая группа `PointGroupData`.
 * @param options Опциональные настройки формата колонок, режима расчёта `D` и верхнего порога `maxDistance`.
 * @returns Полный результат разбора `MincrystParseResult` со строками, формами, пропусками и подсказками.
 */
export function parseMincrystTable(
  rawText: string,
  lattice: LatticeData,
  pointGroup: PointGroupData,
  options?: MincrystParseOptions,
): MincrystParseResult {
  const requestedLayout: TableColumnLayout = options?.layout ?? 'auto';
  const distanceMode: BfdhDistanceMode =
    options?.distanceMode ?? 'table-d-direct';
  const rawMaxDist = options?.maxDistance ?? DEFAULT_MAX_DISTANCE;
  const maxDistance =
    Number.isFinite(rawMaxDist) && rawMaxDist >= 1.0
      ? rawMaxDist
      : rawMaxDist < 1.0
        ? 1.0
        : DEFAULT_MAX_DISTANCE;

  const rawLines = rawText.split(/\r\n|\r|\n/);
  const preprocessedLines: PreprocessedDataLine[] = [];
  let headerLayout: SingleLineColumnLayout | null = null;

  for (let idx = 0; idx < rawLines.length; idx += 1) {
    const lineNumber = idx + 1;
    const rawLine = rawLines[idx];
    const trimmedText = rawLine.trim();
    if (trimmedText.length === 0) {
      continue;
    }
    const dashNormalized = trimmedText.replace(UNICODE_MINUS_REGEX, '-');
    if (dashNormalized.startsWith('#') || dashNormalized.startsWith('//')) {
      continue;
    }
    if (SEPARATOR_LINE_REGEX.test(dashNormalized)) {
      continue;
    }
    const maybeHeader = detectHeaderLayout(dashNormalized);
    if (maybeHeader !== null) {
      if (headerLayout === null) {
        headerLayout = maybeHeader;
      }
      continue;
    }
    preprocessedLines.push({
      lineNumber,
      rawLine,
      trimmedText,
      tokensResult: tokenizeNumericLine(dashNormalized),
    });
  }

  const rows: ParsedReflectionRow[] = [];
  const skippedLines: {
    readonly lineNumber: number;
    readonly text: string;
    readonly reason: string;
  }[] = [];

  const multilineFold =
    requestedLayout === 'mincryst-multiline' || requestedLayout === 'auto'
      ? foldMincrystMultilineBlocks(preprocessedLines)
      : null;

  const useMultilineMode =
    requestedLayout === 'mincryst-multiline' ||
    (requestedLayout === 'auto' &&
      multilineFold !== null &&
      multilineFold.blockCount > 0);

  let detectedLayout: Exclude<TableColumnLayout, 'auto'>;

  if (useMultilineMode && multilineFold !== null) {
    detectedLayout = 'mincryst-multiline';
    const fourIntTokenLists: (readonly NumericToken[])[] = [];
    for (const item of multilineFold.items) {
      if (item.kind === 'block' && item.firstTokens.length === 4) {
        fourIntTokenLists.push(item.firstTokens);
      }
    }
    const batchFourIntIsRowNumbered =
      shouldTreatFourIntBatchAsRowNumbered(fourIntTokenLists);

    for (const item of multilineFold.items) {
      if (item.kind === 'unmatched') {
        skippedLines.push({
          lineNumber: item.line.lineNumber,
          text: item.line.trimmedText,
          reason: item.line.tokensResult.ok
            ? 'Ожидался многострочный блок MINCRYST (индексы h k l, затем строка d и опционально строка I)'
            : item.line.tokensResult.reason,
        });
        continue;
      }
      const extractedHkl = extractMultilineBlockHkl(
        item.firstTokens,
        batchFourIntIsRowNumbered,
      );
      if (!extractedHkl.ok) {
        skippedLines.push({
          lineNumber: item.lineNumber,
          text: item.trimmedText,
          reason: extractedHkl.reason,
        });
        continue;
      }
      const { hkl } = extractedHkl;
      if (hkl[0] === 0 && hkl[1] === 0 && hkl[2] === 0) {
        skippedLines.push({
          lineNumber: item.lineNumber,
          text: item.trimmedText,
          reason: 'Нулевые индексы (0, 0, 0) недопустимы',
        });
        continue;
      }
      const primitiveHkl = reduceMillerIndices(hkl);
      const wasReduced =
        hkl[0] !== primitiveHkl[0] ||
        hkl[1] !== primitiveHkl[1] ||
        hkl[2] !== primitiveHkl[2];
      rows.push({
        lineNumber: item.lineNumber,
        rawLine: item.rawLine,
        originalHkl: hkl,
        primitiveHkl,
        wasReduced,
        dObserved: item.dObserved,
        intensity: item.intensity,
        twoTheta: null,
      });
    }
  } else {
    let singleLineLayout: SingleLineColumnLayout;
    if (requestedLayout !== 'auto' && requestedLayout !== 'mincryst-multiline') {
      singleLineLayout = requestedLayout;
    } else if (headerLayout !== null) {
      singleLineLayout = headerLayout;
    } else {
      singleLineLayout = detectLayoutHeuristically(preprocessedLines);
    }
    detectedLayout = singleLineLayout;

    // Пакетная проверка ведущей колонки № для однострочного формата hkl-d-i (6 чисел: № h k l d I)
    let hklDiLeadingNumberedBatch = false;
    if (singleLineLayout === 'hkl-d-i') {
      const sixIntHeadRows: (readonly NumericToken[])[] = [];
      for (const item of preprocessedLines) {
        if (!item.tokensResult.ok) {
          continue;
        }
        const t = item.tokensResult.tokens;
        if (
          t.length === 6 &&
          t[0].isInt &&
          t[1].isInt &&
          t[2].isInt &&
          t[3].isInt &&
          t[4].value > 0 &&
          t[5].value >= 0
        ) {
          sixIntHeadRows.push(t.slice(0, 4));
        }
      }
      hklDiLeadingNumberedBatch =
        shouldTreatFourIntBatchAsRowNumbered(sixIntHeadRows);
    }

    for (const item of preprocessedLines) {
      if (!item.tokensResult.ok) {
        skippedLines.push({
          lineNumber: item.lineNumber,
          text: item.trimmedText,
          reason: item.tokensResult.reason,
        });
        continue;
      }
      const extracted = extractRowByLayout(
        item.tokensResult.tokens,
        singleLineLayout,
        hklDiLeadingNumberedBatch,
      );
      if (!extracted.ok) {
        skippedLines.push({
          lineNumber: item.lineNumber,
          text: item.trimmedText,
          reason: extracted.reason,
        });
        continue;
      }
      const { hkl, dObserved, intensity, twoTheta } = extracted.data;
      if (hkl[0] === 0 && hkl[1] === 0 && hkl[2] === 0) {
        skippedLines.push({
          lineNumber: item.lineNumber,
          text: item.trimmedText,
          reason: 'Нулевые индексы (0, 0, 0) недопустимы',
        });
        continue;
      }
      const primitiveHkl = reduceMillerIndices(hkl);
      const wasReduced =
        hkl[0] !== primitiveHkl[0] ||
        hkl[1] !== primitiveHkl[1] ||
        hkl[2] !== primitiveHkl[2];
      rows.push({
        lineNumber: item.lineNumber,
        rawLine: item.rawLine,
        originalHkl: hkl,
        primitiveHkl,
        wasReduced,
        dObserved,
        intensity,
        twoTheta,
      });
    }
  }

  interface MutableOrbitGroup {
    readonly orbitKey: string;
    readonly multiplicity: number;
    primitiveHkl: MillerIndices;
    representativeRawHkl: MillerIndices;
    maxDRaw: number;
    maxDObserved: number | null;
    representativeIntensity: number;
    maxIntensity: number | null;
    mergedReflectionsCount: number;
    wasReduced: boolean;
  }

  const groupsByOrbitKey = new Map<string, MutableOrbitGroup>();
  for (const row of rows) {
    const orbit = generateMillerOrbit(pointGroup, row.primitiveHkl, {
      reduce: true,
    });
    const orbitKey = orbit.map((v) => v.join(',')).join(';');
    const dRaw = computePlane(lattice, row.originalHkl).dSpacing;
    const rowIntensityScore = row.intensity ?? Number.NEGATIVE_INFINITY;
    const existing = groupsByOrbitKey.get(orbitKey);
    if (existing === undefined) {
      groupsByOrbitKey.set(orbitKey, {
        orbitKey,
        multiplicity: orbit.length,
        primitiveHkl: row.primitiveHkl,
        representativeRawHkl: row.originalHkl,
        maxDRaw: dRaw,
        maxDObserved: row.dObserved,
        representativeIntensity: rowIntensityScore,
        maxIntensity: row.intensity,
        mergedReflectionsCount: 1,
        wasReduced: row.wasReduced,
      });
    } else {
      existing.mergedReflectionsCount += 1;
      if (row.wasReduced) {
        existing.wasReduced = true;
      }
      if (
        row.dObserved !== null &&
        (existing.maxDObserved === null ||
          row.dObserved > existing.maxDObserved)
      ) {
        existing.maxDObserved = row.dObserved;
      }
      if (
        row.intensity !== null &&
        (existing.maxIntensity === null ||
          row.intensity > existing.maxIntensity)
      ) {
        existing.maxIntensity = row.intensity;
      }
      const isStrictlyLargerD = dRaw > existing.maxDRaw + D_SPACING_TIE_EPS;
      const isTiedDWithHigherIntensity =
        Math.abs(dRaw - existing.maxDRaw) <= D_SPACING_TIE_EPS &&
        rowIntensityScore > existing.representativeIntensity;
      if (isStrictlyLargerD || isTiedDWithHigherIntensity) {
        existing.maxDRaw = dRaw;
        existing.representativeRawHkl = row.originalHkl;
        existing.primitiveHkl = row.primitiveHkl;
        existing.representativeIntensity = rowIntensityScore;
      }
    }
  }

  interface ProvisionalCandidate {
    readonly primitiveHkl: MillerIndices;
    readonly representativeRawHkl: MillerIndices;
    readonly orbitKey: string;
    readonly multiplicity: number;
    readonly dObserved: number | null;
    readonly dCalculated: number;
    readonly dEffective: number;
    readonly dPrimitive: number;
    readonly maxIntensity: number | null;
    readonly mergedReflectionsCount: number;
    readonly wasReduced: boolean;
  }

  const provisional: ProvisionalCandidate[] = [];
  let dMax = 0;
  let usedCalculatedFallbackForMissingD = false;

  for (const group of groupsByOrbitKey.values()) {
    const dCalculated = computePlane(
      lattice,
      group.representativeRawHkl,
    ).dSpacing;
    const dPrimitive = computePlane(lattice, group.primitiveHkl).dSpacing;
    const dObserved = group.maxDObserved;

    let dEffective: number;
    if (distanceMode === 'table-d-direct') {
      if (dObserved !== null) {
        dEffective = dObserved;
      } else {
        dEffective = dCalculated;
        usedCalculatedFallbackForMissingD = true;
      }
    } else if (distanceMode === 'bravais-primitive') {
      dEffective = dPrimitive;
    } else {
      dEffective = dCalculated;
    }

    if (dEffective > dMax) {
      dMax = dEffective;
    }

    provisional.push({
      primitiveHkl: group.primitiveHkl,
      representativeRawHkl: group.representativeRawHkl,
      orbitKey: group.orbitKey,
      multiplicity: group.multiplicity,
      dObserved,
      dCalculated,
      dEffective,
      dPrimitive,
      maxIntensity: group.maxIntensity,
      mergedReflectionsCount: group.mergedReflectionsCount,
      wasReduced: group.wasReduced,
    });
  }

  if (distanceMode !== 'table-d-direct') {
    provisional.sort((a, b) => {
      if (Math.abs(b.dEffective - a.dEffective) > D_SPACING_TIE_EPS) {
        return b.dEffective - a.dEffective;
      }
      const intA = a.maxIntensity ?? Number.NEGATIVE_INFINITY;
      const intB = b.maxIntensity ?? Number.NEGATIVE_INFINITY;
      if (intB !== intA) {
        return intB - intA;
      }
      return compareMillerIndices(a.primitiveHkl, b.primitiveHkl);
    });
  }

  const forms: ParsedSimpleFormCandidate[] = provisional.map((cand, idx) => {
    let suggestedDistance: number;
    if (distanceMode === 'table-d-direct') {
      suggestedDistance = roundDirectDistance(cand.dEffective);
    } else {
      const rawD = dMax > 0 ? dMax / cand.dEffective : 1.0;
      const clamped = Math.min(maxDistance, Math.max(1.0, rawD));
      suggestedDistance = Math.round(clamped * 100) / 100;
    }
    return {
      primitiveHkl: cand.primitiveHkl,
      representativeRawHkl: cand.representativeRawHkl,
      orbitKey: cand.orbitKey,
      multiplicity: cand.multiplicity,
      dObserved: cand.dObserved,
      dCalculated: cand.dCalculated,
      dEffective: cand.dEffective,
      dPrimitive: cand.dPrimitive,
      suggestedDistance,
      maxIntensity: cand.maxIntensity,
      mergedReflectionsCount: cand.mergedReflectionsCount,
      wasReduced: cand.wasReduced,
      color: FORM_COLOR_PALETTE[idx % FORM_COLOR_PALETTE.length],
    };
  });

  const warnings: string[] = [];
  if (distanceMode === 'table-d-direct' && usedCalculatedFallbackForMissingD) {
    warnings.push(MISSING_D_COLUMN_WARNING);
  }
  const reducedRowsCount = rows.filter((r) => r.wasReduced).length;
  if (reducedRowsCount > 0) {
    warnings.push(
      `Сокращено кратных рефлексов высших порядков до примитивных индексов: ${reducedRowsCount}.`,
    );
  }
  const mergedExtraCount = rows.length - forms.length;
  if (mergedExtraCount > 0) {
    warnings.push(
      `Объединено симметрийно-эквивалентных и кратных рефлексов в общие простые формы: ${mergedExtraCount} (уникальных форм: ${forms.length}).`,
    );
  }
  if (skippedLines.length > 0) {
    warnings.push(
      `Пропущено некорректных или нераспознанных строк: ${skippedLines.length}.`,
    );
  }

  return {
    detectedLayout,
    rows,
    forms,
    skippedLines,
    warnings,
  };
}

/**
 * Преобразует кандидатов простых форм из парсера MINCRYST / JCPDS
 * во входной массив `SimpleFormInput[]` для математического ядра (`buildCrystal`).
 *
 * Первые `maxVisibleCount` (по умолчанию `6`) форм получают `visible: true`,
 * остальные — `visible: false`.
 *
 * @param candidates Список кандидатов простых форм `ParsedSimpleFormCandidate`.
 * @param maxVisibleCount Максимальное число изначально включённых форм (по умолчанию `6`).
 * @returns Неизменяемый массив `SimpleFormInput[]` с гарантированно уникальными `id`.
 */
export function candidatesToSimpleForms(
  candidates: readonly ParsedSimpleFormCandidate[],
  maxVisibleCount: number = DEFAULT_MAX_VISIBLE_FORMS,
): readonly SimpleFormInput[] {
  const safeMaxVisible = Number.isFinite(maxVisibleCount)
    ? Math.max(0, Math.floor(maxVisibleCount))
    : DEFAULT_MAX_VISIBLE_FORMS;
  const usedIds = new Set<string>();
  return candidates.map((candidate, idx): SimpleFormInput => {
    const [h, k, l] = candidate.primitiveHkl;
    const baseId = `import-${h}_${k}_${l}`;
    let uniqueId = baseId;
    let suffix = 2;
    while (usedIds.has(uniqueId)) {
      uniqueId = `${baseId}-${suffix}`;
      suffix += 1;
    }
    usedIds.add(uniqueId);
    return {
      id: uniqueId,
      hkl: candidate.primitiveHkl,
      distance: candidate.suggestedDistance,
      color: candidate.color,
      visible: idx < safeMaxVisible,
    };
  });
}