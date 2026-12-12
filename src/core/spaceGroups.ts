import { POINT_GROUP_LIST, getPointGroup } from './symmetry';
import type {
  CrystalSystem,
  PointGroupSymbol,
  ResolvedSymmetry,
  SpaceGroupEntry,
  SymmetrySetting,
} from './types';

/** Минимальный допустимый номер пространственной группы по ITA. */
const MIN_SPACE_GROUP_NUMBER = 1;

/** Максимальный допустимый номер пространственной группы по ITA. */
const MAX_SPACE_GROUP_NUMBER = 230;

/** Регулярное выражение для замены Unicode-минусов и тире на ASCII-дефис '-'. */
const UNICODE_DASH_REGEX = /[−–—]/g;

/** Регулярное выражение явного префикса номера пространственной группы ('#2', '№160', 'SG 222'). */
const EXPLICIT_SG_NUMBER_REGEX = /^(?:#|№|sg)\s*([+-]?\d+)$/i;

/** Регулярное выражение целочисленной строки номера группы ('160', '+66', '231'). */
const INTEGER_STRING_REGEX = /^[+-]?\d+$/;

/** Разрешённые суффиксы установки после двоеточия в символах Германа — Могена. */
const ALLOWED_COLON_SUFFIXES: ReadonlySet<string> = new Set(['H', '1', '2']);

/**
 * Упорядоченный по номеру ITA (1..230) список канонических символов Германа — Могена,
 * согласованный с `pymatgen` (`SpaceGroup.from_int_number`, без суффиксов `:H` / `:1` / `:2`).
 */
const ITA_SPACE_GROUP_SYMBOLS: readonly string[] = [
  // 1..2: Триклинная сингония
  'P1', 'P-1',
  // 3..15: Моноклинная сингония (полные символы ITA для unique_b, как в pymatgen)
  'P121', 'P12_11', 'C121',
  'P1m1', 'P1c1', 'C1m1', 'C1c1',
  'P12/m1', 'P12_1/m1', 'C12/m1', 'P12/c1', 'P12_1/c1', 'C12/c1',
  // 16..24: Орторомбическая сингония (222)
  'P222', 'P222_1', 'P2_12_12', 'P2_12_12_1',
  'C222_1', 'C222', 'F222', 'I222', 'I2_12_12_1',
  // 25..46: Орторомбическая сингония (mm2, современная нотация IUCr Aem2/Aea2)
  'Pmm2', 'Pmc2_1', 'Pcc2', 'Pma2', 'Pca2_1',
  'Pnc2', 'Pmn2_1', 'Pba2', 'Pna2_1', 'Pnn2',
  'Cmm2', 'Cmc2_1', 'Ccc2',
  'Amm2', 'Aem2', 'Ama2', 'Aea2',
  'Fmm2', 'Fdd2',
  'Imm2', 'Iba2', 'Ima2',
  // 47..74: Орторомбическая сингония (mmm, современная нотация IUCr Cmce/Cmme/Ccce)
  'Pmmm', 'Pnnn', 'Pccm', 'Pban',
  'Pmma', 'Pnna', 'Pmna', 'Pcca',
  'Pbam', 'Pccn', 'Pbcm', 'Pnnm',
  'Pmmn', 'Pbcn', 'Pbca', 'Pnma',
  'Cmcm', 'Cmce', 'Cmmm', 'Cccm', 'Cmme', 'Ccce',
  'Fmmm', 'Fddd',
  'Immm', 'Ibam', 'Ibca', 'Imma',
  // 75..88: Тетрагональная сингония (4, -4, 4/m)
  'P4', 'P4_1', 'P4_2', 'P4_3', 'I4', 'I4_1',
  'P-4', 'I-4',
  'P4/m', 'P4_2/m', 'P4/n', 'P4_2/n', 'I4/m', 'I4_1/a',
  // 89..98: Тетрагональная сингония (422)
  'P422', 'P42_12', 'P4_122', 'P4_12_12',
  'P4_222', 'P4_22_12', 'P4_322', 'P4_32_12',
  'I422', 'I4_122',
  // 99..110: Тетрагональная сингония (4mm)
  'P4mm', 'P4bm', 'P4_2cm', 'P4_2nm',
  'P4cc', 'P4nc', 'P4_2mc', 'P4_2bc',
  'I4mm', 'I4cm', 'I4_1md', 'I4_1cd',
  // 111..122: Тетрагональная сингония (-42m / -4m2)
  'P-42m', 'P-42c', 'P-42_1m', 'P-42_1c',
  'P-4m2', 'P-4c2', 'P-4b2', 'P-4n2',
  'I-4m2', 'I-4c2', 'I-42m', 'I-42d',
  // 123..142: Тетрагональная сингония (4/mmm)
  'P4/mmm', 'P4/mcc', 'P4/nbm', 'P4/nnc',
  'P4/mbm', 'P4/mnc', 'P4/nmm', 'P4/ncc',
  'P4_2/mmc', 'P4_2/mcm', 'P4_2/nbc', 'P4_2/nnm',
  'P4_2/mbc', 'P4_2/mnm', 'P4_2/nmc', 'P4_2/ncm',
  'I4/mmm', 'I4/mcm', 'I4_1/amd', 'I4_1/acd',
  // 143..167: Тригональная сингония (3, -3, 32, 3m, -3m в гексагональной установке)
  'P3', 'P3_1', 'P3_2', 'R3',
  'P-3', 'R-3',
  'P312', 'P321', 'P3_112', 'P3_121', 'P3_212', 'P3_221', 'R32',
  'P3m1', 'P31m', 'P3c1', 'P31c', 'R3m', 'R3c',
  'P-31m', 'P-31c', 'P-3m1', 'P-3c1', 'R-3m', 'R-3c',
  // 168..194: Гексагональная сингония (6, -6, 6/m, 622, 6mm, -6m2, 6/mmm)
  'P6', 'P6_1', 'P6_5', 'P6_2', 'P6_4', 'P6_3',
  'P-6',
  'P6/m', 'P6_3/m',
  'P622', 'P6_122', 'P6_522', 'P6_222', 'P6_422', 'P6_322',
  'P6mm', 'P6cc', 'P6_3cm', 'P6_3mc',
  'P-6m2', 'P-6c2', 'P-62m', 'P-62c',
  'P6/mmm', 'P6/mcc', 'P6_3/mcm', 'P6_3/mmc',
  // 195..230: Кубическая сингония (23, m-3, 432, -43m, m-3m)
  'P23', 'F23', 'I23', 'P2_13', 'I2_13',
  'Pm-3', 'Pn-3', 'Fm-3', 'Fd-3', 'Im-3', 'Pa-3', 'Ia-3',
  'P432', 'P4_232', 'F432', 'F4_132', 'I432', 'P4_332', 'P4_132', 'I4_132',
  'P-43m', 'F-43m', 'I-43m', 'P-43n', 'F-43c', 'I-43d',
  'Pm-3m', 'Pn-3n', 'Pm-3n', 'Pn-3m',
  'Fm-3m', 'Fm-3c', 'Fd-3m', 'Fd-3c',
  'Im-3m', 'Ia-3d',
];

/** Краткие символы Германа — Могена для 13 моноклинных групп ITA (#3..#15, установка `unique_b`). */
const MONOCLINIC_SHORT_SYNONYMS: readonly (readonly [string, number])[] = [
  ['P2', 3],
  ['P2_1', 4],
  ['C2', 5],
  ['Pm', 6],
  ['Pc', 7],
  ['Cm', 8],
  ['Cc', 9],
  ['P2/m', 10],
  ['P2_1/m', 11],
  ['C2/m', 12],
  ['P2/c', 13],
  ['P2_1/c', 14],
  ['C2/c', 15],
];

/** Традиционные синонимы IUCr (до 1992 г.) со скользящим отражением `a`/`b` вместо `e` для 5 орторомбических групп. */
const ORTHORHOMBIC_AB_GLIDE_SYNONYMS: readonly (readonly [string, number])[] = [
  ['Abm2', 39],
  ['Aba2', 41],
  ['Cmca', 64],
  ['Cmma', 67],
  ['Ccca', 68],
];

/** Описание неканонического ориентированного алиаса установки точечной группы. */
interface OrientedPointGroupAlias {
  readonly pointGroup: PointGroupSymbol;
  readonly setting: SymmetrySetting;
}

/** 10 неканонических ориентированных символов установок точечных групп (ключи в нижнем регистре). */
const ORIENTED_POINT_GROUP_ALIASES: Readonly<Record<string, OrientedPointGroupAlias>> = {
  '3m1': { pointGroup: '3m', setting: '3m1' },
  '31m': { pointGroup: '3m', setting: '31m' },
  '-3m1': { pointGroup: '-3m', setting: '-3m1' },
  '-31m': { pointGroup: '-3m', setting: '-31m' },
  '321': { pointGroup: '32', setting: '321' },
  '312': { pointGroup: '32', setting: '312' },
  '-4m2': { pointGroup: '-42m', setting: '-4m2' },
  '-62m': { pointGroup: '-6m2', setting: '-62m' },
  m2m: { pointGroup: 'mm2', setting: 'm2m' },
  '2mm': { pointGroup: 'mm2', setting: '2mm' },
};

/** Классификация пространственной группы по её номеру ITA (1..230). */
interface SpaceGroupClassification {
  readonly system: CrystalSystem;
  readonly pointGroup: PointGroupSymbol;
  readonly setting: SymmetrySetting;
}

/** Вычисляет сингонию, точечную группу и установку по номеру пространственной группы ITA (1..230). */
function deriveSpaceGroupClassification(n: number): SpaceGroupClassification {
  // Триклинная сингония (1..2)
  if (n === 1) {
    return { system: 'triclinic', pointGroup: '1', setting: 'standard' };
  }
  if (n === 2) {
    return { system: 'triclinic', pointGroup: '-1', setting: 'standard' };
  }

  // Моноклинная сингония (3..15, стандартная установка ITA unique_b)
  if (n <= 5) {
    return { system: 'monoclinic', pointGroup: '2', setting: 'unique_b' };
  }
  if (n <= 9) {
    return { system: 'monoclinic', pointGroup: 'm', setting: 'unique_b' };
  }
  if (n <= 15) {
    return { system: 'monoclinic', pointGroup: '2/m', setting: 'unique_b' };
  }

  // Орторомбическая сингония (16..74)
  if (n <= 24) {
    return { system: 'orthorhombic', pointGroup: '222', setting: 'standard' };
  }
  if (n <= 46) {
    return { system: 'orthorhombic', pointGroup: 'mm2', setting: 'mm2' };
  }
  if (n <= 74) {
    return { system: 'orthorhombic', pointGroup: 'mmm', setting: 'standard' };
  }

  // Тетрагональная сингония (75..142)
  if (n <= 80) {
    return { system: 'tetragonal', pointGroup: '4', setting: 'standard' };
  }
  if (n <= 82) {
    return { system: 'tetragonal', pointGroup: '-4', setting: 'standard' };
  }
  if (n <= 88) {
    return { system: 'tetragonal', pointGroup: '4/m', setting: 'standard' };
  }
  if (n <= 98) {
    return { system: 'tetragonal', pointGroup: '422', setting: 'standard' };
  }
  if (n <= 110) {
    return { system: 'tetragonal', pointGroup: '4mm', setting: 'standard' };
  }
  if (n <= 122) {
    const setting: SymmetrySetting = n >= 115 && n <= 120 ? '-4m2' : '-42m';
    return { system: 'tetragonal', pointGroup: '-42m', setting };
  }
  if (n <= 142) {
    return { system: 'tetragonal', pointGroup: '4/mmm', setting: 'standard' };
  }

  // Тригональная сингония (143..167, гексагональная установка)
  if (n <= 146) {
    return { system: 'trigonal', pointGroup: '3', setting: 'standard' };
  }
  if (n <= 148) {
    return { system: 'trigonal', pointGroup: '-3', setting: 'standard' };
  }
  if (n <= 155) {
    const setting: SymmetrySetting =
      n === 149 || n === 151 || n === 153 ? '312' : '321';
    return { system: 'trigonal', pointGroup: '32', setting };
  }
  if (n <= 161) {
    const setting: SymmetrySetting = n === 157 || n === 159 ? '31m' : '3m1';
    return { system: 'trigonal', pointGroup: '3m', setting };
  }
  if (n <= 167) {
    const setting: SymmetrySetting = n === 162 || n === 163 ? '-31m' : '-3m1';
    return { system: 'trigonal', pointGroup: '-3m', setting };
  }

  // Гексагональная сингония (168..194)
  if (n <= 173) {
    return { system: 'hexagonal', pointGroup: '6', setting: 'standard' };
  }
  if (n === 174) {
    return { system: 'hexagonal', pointGroup: '-6', setting: 'standard' };
  }
  if (n <= 176) {
    return { system: 'hexagonal', pointGroup: '6/m', setting: 'standard' };
  }
  if (n <= 182) {
    return { system: 'hexagonal', pointGroup: '622', setting: 'standard' };
  }
  if (n <= 186) {
    return { system: 'hexagonal', pointGroup: '6mm', setting: 'standard' };
  }
  if (n <= 190) {
    const setting: SymmetrySetting = n <= 188 ? '-6m2' : '-62m';
    return { system: 'hexagonal', pointGroup: '-6m2', setting };
  }
  if (n <= 194) {
    return { system: 'hexagonal', pointGroup: '6/mmm', setting: 'standard' };
  }

  // Кубическая сингония (195..230)
  if (n <= 199) {
    return { system: 'cubic', pointGroup: '23', setting: 'standard' };
  }
  if (n <= 206) {
    return { system: 'cubic', pointGroup: 'm-3', setting: 'standard' };
  }
  if (n <= 214) {
    return { system: 'cubic', pointGroup: '432', setting: 'standard' };
  }
  if (n <= 220) {
    return { system: 'cubic', pointGroup: '-43m', setting: 'standard' };
  }
  return { system: 'cubic', pointGroup: 'm-3m', setting: 'standard' };
}

/** Приводит базовый символ пространственной группы (без суффикса `:`) к компактному ключу поиска. */
function toCompactSymbolKey(rawBaseSymbol: string): string {
  return rawBaseSymbol
    .replace(UNICODE_DASH_REGEX, '-')
    .replace(/[\s_]+/g, '')
    .toLowerCase();
}

/** Строит неизменяемый массив всех 230 пространственных групп ITA. */
function buildSpaceGroupList(): readonly SpaceGroupEntry[] {
  if (ITA_SPACE_GROUP_SYMBOLS.length !== MAX_SPACE_GROUP_NUMBER) {
    throw new Error(
      `Внутренняя ошибка таблицы ITA: ожидалось ${MAX_SPACE_GROUP_NUMBER} символов, получено ${ITA_SPACE_GROUP_SYMBOLS.length}.`,
    );
  }

  const entries: SpaceGroupEntry[] = ITA_SPACE_GROUP_SYMBOLS.map(
    (symbol, idx) => {
      const number = idx + 1;
      const { system, pointGroup, setting } =
        deriveSpaceGroupClassification(number);
      return Object.freeze({
        number,
        symbol,
        pointGroup,
        setting,
        system,
      });
    },
  );

  return Object.freeze(entries);
}

/**
 * Упорядоченный по возрастанию номера ITA (`1..230`) неизменяемый справочник
 * всех 230 кристаллографических пространственных групп.
 *
 * Все тригональные (ромбоэдрические `R`) группы представлены в стандартной
 * гексагональной установке (`a = b`, `gamma = 120°`), моноклинные — в установке `unique_b`.
 */
export const SPACE_GROUP_LIST: readonly SpaceGroupEntry[] = buildSpaceGroupList();

/** Строит предвычисленный `O(1)` индекс поиска пространственных групп по нормализованным ключам. */
function buildSpaceGroupSymbolIndex(
  list: readonly SpaceGroupEntry[],
): ReadonlyMap<string, SpaceGroupEntry> {
  const index = new Map<string, SpaceGroupEntry>();

  const registerKey = (key: string, entry: SpaceGroupEntry): void => {
    const existing = index.get(key);
    if (existing !== undefined && existing.number !== entry.number) {
      throw new Error(
        `Коллизия нормализованного ключа "${key}" между группами #${existing.number} и #${entry.number}.`,
      );
    }
    index.set(key, entry);
  };

  for (const entry of list) {
    registerKey(toCompactSymbolKey(entry.symbol), entry);
  }

  // Краткие символы моноклинных групп (#3..#15: 'P2', 'P2_1', 'P2_1/c', 'C2/m' и др.)
  for (const [synonym, sgNumber] of MONOCLINIC_SHORT_SYNONYMS) {
    registerKey(toCompactSymbolKey(synonym), list[sgNumber - 1]);
  }

  // Синонимы скользящего отражения a/b <-> e IUCr для 5 орторомбических групп (#39, #41, #64, #67, #68)
  for (const [synonym, sgNumber] of ORTHORHOMBIC_AB_GLIDE_SYNONYMS) {
    registerKey(toCompactSymbolKey(synonym), list[sgNumber - 1]);
  }

  return index;
}

/** Предвычисленный индекс `нормализованный ключ -> SpaceGroupEntry` для поиска за `O(1)`. */
const SPACE_GROUP_BY_KEY: ReadonlyMap<string, SpaceGroupEntry> =
  buildSpaceGroupSymbolIndex(SPACE_GROUP_LIST);

/** Лениво инициализируемый индекс канонических символов 32 точечных групп (в нижнем регистре). */
let canonicalPointGroupMapCache: ReadonlyMap<string, PointGroupSymbol> | null =
  null;

/** Возвращает индекс канонических символов 32 точечных групп `lowercase -> PointGroupSymbol`. */
function getCanonicalPointGroupMap(): ReadonlyMap<string, PointGroupSymbol> {
  if (canonicalPointGroupMapCache === null) {
    const map = new Map<string, PointGroupSymbol>();
    for (const pg of POINT_GROUP_LIST) {
      map.set(pg.toLowerCase(), pg);
    }
    canonicalPointGroupMapCache = map;
  }
  return canonicalPointGroupMapCache;
}

/** Проверяет совместимость явно запрошенной установки со стандартной установкой группы ITA. */
function buildResolvedSpaceGroup(
  inputStr: string,
  spaceGroup: SpaceGroupEntry,
  requestedSetting?: SymmetrySetting,
): ResolvedSymmetry {
  if (
    requestedSetting !== undefined &&
    requestedSetting !== spaceGroup.setting
  ) {
    throw new Error(
      `Запрошенная установка "${requestedSetting}" конфликтует со стандартной установкой ITA "${spaceGroup.setting}" пространственной группы #${spaceGroup.number} (${spaceGroup.symbol}).`,
    );
  }

  const pointGroup = getPointGroup(spaceGroup.pointGroup, spaceGroup.setting);
  return {
    input: inputStr,
    source: 'space-group',
    spaceGroup,
    pointGroup,
  };
}

/**
 * Возвращает запись пространственной группы по её целочисленному номеру ITA (`1..230`).
 *
 * @param number Целый номер пространственной группы по International Tables (`1..230`).
 * @returns Неизменяемая запись `SpaceGroupEntry`.
 * @throws {Error} Если номер не является целым конечным числом или выходит за пределы `1..230`.
 */
export function getSpaceGroupByNumber(number: number): SpaceGroupEntry {
  if (
    !Number.isInteger(number) ||
    number < MIN_SPACE_GROUP_NUMBER ||
    number > MAX_SPACE_GROUP_NUMBER
  ) {
    throw new Error(
      `Номер пространственной группы ITA должен быть целым числом в диапазоне ${MIN_SPACE_GROUP_NUMBER}..${MAX_SPACE_GROUP_NUMBER}, получено: ${String(number)}.`,
    );
  }
  return SPACE_GROUP_LIST[number - 1];
}

/**
 * Находит пространственную группу по символу Германа — Могена за `O(1)`.
 *
 * Поддерживает форматы с пробелами и без символов подчёркивания (`'P 21/c'`, `'P21/c'`, `'P2_1/c'`),
 * развёрнутые моноклинные символы CIF для `unique_b` (`'P 1 21/c 1'`, `'C 1 2/m 1'`, `'P12_1/c1'`),
 * обе нотации IUCr со скользящим отражением `e ↔ a/b` (`'Aem2'`/`'Abm2'`, `'Cmce'`/`'Cmca'` и др.),
 * Unicode-минусы (`'R−3c'`) и суффиксы установок `':H'`, `':1'`, `':2'`.
 * Ромбоэдрическая примитивная установка `':R'` явно отклоняется с поясняющей ошибкой.
 *
 * @param symbol Строковый символ пространственной группы по Герману — Могену.
 * @returns Неизменяемая запись `SpaceGroupEntry` с каноническим символом группы.
 * @throws {Error} Если строка пуста, содержит неподдерживаемый суффикс (включая `':R'`) или символ неизвестен.
 */
export function getSpaceGroupBySymbol(symbol: string): SpaceGroupEntry {
  if (typeof symbol !== 'string') {
    throw new Error('Символ пространственной группы должен быть строкой.');
  }

  const trimmed = symbol.trim();
  if (trimmed.length === 0) {
    throw new Error('Символ пространственной группы не может быть пустым.');
  }

  const dashNormalized = trimmed.replace(UNICODE_DASH_REGEX, '-');
  let baseSymbol = dashNormalized;

  if (dashNormalized.includes(':')) {
    const parts = dashNormalized.split(':');
    if (parts.length !== 2) {
      throw new Error(
        `Некорректный формат суффикса установки в символе пространственной группы "${trimmed}".`,
      );
    }

    baseSymbol = parts[0].trim();
    const rawSuffix = parts[1].trim();
    const upperSuffix = rawSuffix.toUpperCase();

    if (baseSymbol.length === 0 || rawSuffix.length === 0) {
      throw new Error(
        `Некорректный суффикс установки в символе пространственной группы "${trimmed}".`,
      );
    }

    if (upperSuffix === 'R') {
      throw new Error(
        `Ромбоэдрическая примитивная установка ":R" ("${trimmed}") не поддерживается: тригональные группы поддерживаются только в гексагональной установке (базис a = b, gamma = 120°, суффикс ":H").`,
      );
    }

    if (!ALLOWED_COLON_SUFFIXES.has(upperSuffix)) {
      throw new Error(
        `Неизвестный суффикс установки ":${rawSuffix}" в символе "${trimmed}". Поддерживаются только суффиксы ":H", ":1", ":2".`,
      );
    }
  }

  const lookupKey = toCompactSymbolKey(baseSymbol);
  const entry = SPACE_GROUP_BY_KEY.get(lookupKey);
  if (entry === undefined) {
    throw new Error(`Неизвестный символ пространственной группы: "${trimmed}".`);
  }

  return entry;
}

/**
 * Универсальный детерминированный резолвер точечной или пространственной группы симметрии.
 *
 * Приоритет распознавания защищает от коллизий обозначений `'1'`, `'2'`, `'3'`, `'4'`, `'6'`,
 * `'23'`, `'32'`, `'222'` между точечными группами и номерами пространственных групп ITA:
 * 1. Числовой ввод (`typeof input === 'number'`) трактуется строго как номер пространственной группы (`1..230`).
 * 2. Строка с явным префиксом номера (`'#2'`, `'№160'`, `'SG 222'`) → номер пространственной группы ITA.
 * 3. Канонический символ одной из 32 точечных групп (`PointGroupSymbol`, регистронезависимо) → точечная группа.
 * 4. Один из 10 ориентированных алиасов установки точечной группы (`'31m'`, `'-31m'`, `'321'`, `'312'`,
 *    `'-4m2'`, `'-62m'`, `'m2m'`, `'2mm'`, `'3m1'`, `'-3m1'`) → точечная группа в соответствующей установке.
 * 5. Целочисленная строка (`'160'`, `'225'`) → номер пространственной группы ITA.
 * 6. Любая иная непустая строка → поиск пространственной группы по символу Германа — Могена.
 *
 * @param input Номер пространственной группы ITA (`number`) или строковый символ / номер группы (`string`).
 * @param setting Опциональная кристаллографическая установка `SymmetrySetting`.
 * @returns Структура `ResolvedSymmetry` с источником распознавания и матрицами точечной группы.
 * @throws {Error} При пустом/неизвестном вводе, выходе номера за `1..230`, установке `:R` или конфликте установок.
 */
export function resolveSymmetry(
  input: string | number,
  setting?: SymmetrySetting,
): ResolvedSymmetry {
  if (typeof input === 'number') {
    const spaceGroup = getSpaceGroupByNumber(input);
    return buildResolvedSpaceGroup(String(input).trim(), spaceGroup, setting);
  }

  if (typeof input !== 'string') {
    throw new Error(
      'Обозначение группы симметрии должно быть строкой или числом.',
    );
  }

  const trimmedInput = input.trim();
  if (trimmedInput.length === 0) {
    throw new Error('Обозначение группы симметрии не может быть пустым.');
  }

  const normalized = trimmedInput.replace(UNICODE_DASH_REGEX, '-');

  // 2a. Явный префикс номера пространственной группы (#2, №160, SG 222)
  const explicitSgMatch = EXPLICIT_SG_NUMBER_REGEX.exec(normalized);
  if (explicitSgMatch !== null) {
    const sgNumber = Number(explicitSgMatch[1]);
    const spaceGroup = getSpaceGroupByNumber(sgNumber);
    return buildResolvedSpaceGroup(trimmedInput, spaceGroup, setting);
  }

  const lowerNormalized = normalized.toLowerCase();

  // 2b. Канонический символ одной из 32 точечных групп
  const canonicalPg = getCanonicalPointGroupMap().get(lowerNormalized);
  if (canonicalPg !== undefined) {
    const pointGroup = getPointGroup(canonicalPg, setting);
    return {
      input: trimmedInput,
      source: 'point-group',
      pointGroup,
    };
  }

  // 2c. Один из 10 ориентированных алиасов установки точечной группы
  if (
    Object.prototype.hasOwnProperty.call(
      ORIENTED_POINT_GROUP_ALIASES,
      lowerNormalized,
    )
  ) {
    const alias = ORIENTED_POINT_GROUP_ALIASES[lowerNormalized];
    if (setting !== undefined && setting !== alias.setting) {
      throw new Error(
        `Конфликт установок точечной группы: символ "${trimmedInput}" подразумевает установку "${alias.setting}", но явно передана "${setting}".`,
      );
    }
    const pointGroup = getPointGroup(alias.pointGroup, alias.setting);
    return {
      input: trimmedInput,
      source: 'point-group',
      pointGroup,
    };
  }

  // 2d. Чистое целое число в виде строки ('160', '225', '0', '231')
  if (INTEGER_STRING_REGEX.test(normalized)) {
    const sgNumber = Number(normalized);
    const spaceGroup = getSpaceGroupByNumber(sgNumber);
    return buildResolvedSpaceGroup(trimmedInput, spaceGroup, setting);
  }

  // 2e. Символ пространственной группы по Герману — Могену
  const spaceGroup = getSpaceGroupBySymbol(normalized);
  return buildResolvedSpaceGroup(trimmedInput, spaceGroup, setting);
}