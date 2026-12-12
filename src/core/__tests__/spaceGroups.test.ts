import { describe, expect, it } from 'vitest';
import referenceData from '../../../oracle/reference_cases.json';
import {
  SPACE_GROUP_LIST,
  generateMillerOrbit,
  getSpaceGroupByNumber,
  getSpaceGroupBySymbol,
  resolveSymmetry,
} from '../index';
import type {
  CrystalSystem,
  MillerIndices,
  PointGroupSymbol,
  SymmetrySetting,
} from '../index';

interface OracleSpaceGroupRow {
  readonly number: number;
  readonly symbol: string;
  readonly pointGroup: PointGroupSymbol;
  readonly setting: SymmetrySetting;
  readonly system: CrystalSystem;
  readonly order: number;
}

interface OracleMineralForm {
  readonly hkl: readonly number[];
  readonly multiplicity: number;
  readonly orbit: readonly (readonly number[])[];
}

interface OracleMineralRegressionCase {
  readonly name: string;
  readonly spaceGroupNumber: number;
  readonly spaceGroupSymbol: string;
  readonly pointGroup: PointGroupSymbol;
  readonly setting: SymmetrySetting;
  readonly system: CrystalSystem;
  readonly forms: readonly OracleMineralForm[];
  readonly orbits: Readonly<Record<string, readonly (readonly number[])[]>>;
}

interface OracleReferenceV2 {
  readonly schemaVersion: number;
  readonly spaceGroupTable: readonly OracleSpaceGroupRow[];
  readonly mineralRegressionCases: readonly OracleMineralRegressionCase[];
}

function toMiller(arr: readonly number[]): MillerIndices {
  if (arr.length !== 3) {
    throw new Error(`Ожидалось 3 индекса Миллера, получено: ${arr.length}.`);
  }
  return [arr[0], arr[1], arr[2]];
}

describe('src/core/spaceGroups — сверка всех 230 пространственных групп ITA с Python-оракулом', () => {
  const oracle = referenceData as unknown as OracleReferenceV2;

  it('содержит ровно 230 записей (1..230) и на 100% совпадает с oracle.spaceGroupTable', () => {
    expect(oracle.schemaVersion).toBeGreaterThanOrEqual(2);
    expect(oracle.spaceGroupTable).toHaveLength(230);
    expect(SPACE_GROUP_LIST).toHaveLength(230);
    expect(Object.isFrozen(SPACE_GROUP_LIST)).toBe(true);

    for (let idx = 0; idx < 230; idx += 1) {
      const entry = SPACE_GROUP_LIST[idx];
      const ref = oracle.spaceGroupTable[idx];

      expect(entry.number).toBe(idx + 1);
      expect(entry.number).toBe(ref.number);
      expect(entry.symbol).toBe(ref.symbol);
      expect(entry.pointGroup).toBe(ref.pointGroup);
      expect(entry.setting).toBe(ref.setting);
      expect(entry.system).toBe(ref.system);
      expect(Object.isFrozen(entry)).toBe(true);

      expect(getSpaceGroupByNumber(ref.number)).toBe(entry);
      expect(getSpaceGroupBySymbol(ref.symbol)).toBe(entry);

      const resolvedByNumber = resolveSymmetry(ref.number);
      expect(resolvedByNumber.source).toBe('space-group');
      expect(resolvedByNumber.input).toBe(String(ref.number));
      expect(resolvedByNumber.spaceGroup).toBe(entry);
      expect(resolvedByNumber.pointGroup.symbol).toBe(ref.pointGroup);
      expect(resolvedByNumber.pointGroup.setting).toBe(ref.setting);
      expect(resolvedByNumber.pointGroup.system).toBe(ref.system);
      expect(resolvedByNumber.pointGroup.order).toBe(ref.order);

      const resolvedBySymbol = resolveSymmetry(ref.symbol);
      expect(resolvedBySymbol.source).toBe('space-group');
      expect(resolvedBySymbol.input).toBe(ref.symbol);
      expect(resolvedBySymbol.spaceGroup).toBe(entry);
      expect(resolvedBySymbol.pointGroup).toBe(resolvedByNumber.pointGroup);

      const resolvedWithMatchingSetting = resolveSymmetry(
        ref.symbol,
        ref.setting,
      );
      expect(resolvedWithMatchingSetting.spaceGroup).toBe(entry);
      expect(resolvedWithMatchingSetting.pointGroup).toBe(
        resolvedByNumber.pointGroup,
      );
    }
  });

  it('проходит сквозную регрессию минералов (Турмалин #160 R3m, Корунд #167 R-3c, Кордиерит #66 Cccm) через resolveSymmetry', () => {
    expect(oracle.mineralRegressionCases).toHaveLength(3);
    expect(
      oracle.mineralRegressionCases.map((item) => item.spaceGroupNumber),
    ).toEqual([160, 167, 66]);

    for (const mineral of oracle.mineralRegressionCases) {
      const byNumber = resolveSymmetry(mineral.spaceGroupNumber);
      const bySymbol = resolveSymmetry(mineral.spaceGroupSymbol);

      for (const resolved of [byNumber, bySymbol]) {
        expect(resolved.source).toBe('space-group');
        expect(resolved.spaceGroup).toEqual({
          number: mineral.spaceGroupNumber,
          symbol: mineral.spaceGroupSymbol,
          pointGroup: mineral.pointGroup,
          setting: mineral.setting,
          system: mineral.system,
        });
        expect(resolved.pointGroup.symbol).toBe(mineral.pointGroup);
        expect(resolved.pointGroup.setting).toBe(mineral.setting);
        expect(resolved.pointGroup.system).toBe(mineral.system);

        for (const form of mineral.forms) {
          const orbit = generateMillerOrbit(
            resolved.pointGroup,
            toMiller(form.hkl),
          );
          expect(orbit).toHaveLength(form.multiplicity);
          expect(orbit).toEqual(form.orbit);
        }
      }
    }
  });
});

describe('src/core/spaceGroups — разрешение коллизий, нормализация символов и алиасы', () => {
  it('детерминированно разрешает 8 коллизий (1, 2, 3, 4, 6, 23, 32, 222) между точечными и пространственными группами', () => {
    const collidingValues = [1, 2, 3, 4, 6, 23, 32, 222] as const;

    for (const val of collidingValues) {
      const strInput = String(val);
      const pgResolved = resolveSymmetry(strInput);
      expect(pgResolved.source).toBe('point-group');
      expect(pgResolved.input).toBe(strInput);
      expect(pgResolved.spaceGroup).toBeUndefined();
      expect(pgResolved.pointGroup.symbol).toBe(strInput);

      const sgResolved = resolveSymmetry(val);
      expect(sgResolved.source).toBe('space-group');
      expect(sgResolved.input).toBe(strInput);
      expect(sgResolved.spaceGroup?.number).toBe(val);
    }

    // Ключевая проверка коллизии '2' (класс 2) vs 2 / '#2' (группа #2 P-1, класс -1)
    expect(resolveSymmetry('2').pointGroup.symbol).toBe('2');
    expect(resolveSymmetry('2').pointGroup.setting).toBe('unique_b');
    expect(resolveSymmetry(2).pointGroup.symbol).toBe('-1');
    expect(resolveSymmetry(2).spaceGroup?.symbol).toBe('P-1');

    const prefixedCases: readonly {
      readonly raw: string;
      readonly expectedNumber: number;
      readonly expectedSymbol: string;
      readonly expectedPg: PointGroupSymbol;
    }[] = [
      {
        raw: '#2',
        expectedNumber: 2,
        expectedSymbol: 'P-1',
        expectedPg: '-1',
      },
      {
        raw: '#23',
        expectedNumber: 23,
        expectedSymbol: 'I222',
        expectedPg: '222',
      },
      {
        raw: '№32',
        expectedNumber: 32,
        expectedSymbol: 'Pba2',
        expectedPg: 'mm2',
      },
      {
        raw: 'SG 222',
        expectedNumber: 222,
        expectedSymbol: 'Pn-3n',
        expectedPg: 'm-3m',
      },
      {
        raw: 'sg160',
        expectedNumber: 160,
        expectedSymbol: 'R3m',
        expectedPg: '3m',
      },
    ];

    for (const testCase of prefixedCases) {
      const res = resolveSymmetry(testCase.raw);
      expect(res.source).toBe('space-group');
      expect(res.spaceGroup?.number).toBe(testCase.expectedNumber);
      expect(res.spaceGroup?.symbol).toBe(testCase.expectedSymbol);
      expect(res.pointGroup.symbol).toBe(testCase.expectedPg);
    }

    // Неколлизирующие целочисленные строки распознаются как номера групп ITA
    expect(resolveSymmetry('160').spaceGroup?.number).toBe(160);
    expect(resolveSymmetry('167').spaceGroup?.number).toBe(167);
    expect(resolveSymmetry('66').spaceGroup?.number).toBe(66);
    expect(resolveSymmetry('225').spaceGroup?.symbol).toBe('Fm-3m');
  });

  it('нормализует пробелы, отсутствие подчёркиваний, развёрнутую моноклинную запись CIF, суффиксы :H/:1/:2 и Unicode-минусы', () => {
    const symbolCases: readonly (readonly [string, number])[] = [
      // Пробелы и отсутствие '_' (форматы CIF / MINCRYST / учебников)
      ['P 21/c', 14],
      ['P21/c', 14],
      ['P2_1/c', 14],
      ['P -4 21 m', 113],
      ['P 63/m m c', 194],
      ['F d -3 m', 227],
      ['R -3 c', 167],
      // Развёрнутая моноклинная запись CIF для unique_b ('<L> 1 <op> 1')
      ['P 1 21/c 1', 14],
      ['C 1 2/m 1', 12],
      ['C 1 c 1', 9],
      ['P 1 21 1', 4],
      // Разрешённые суффиксы установок ':H', ':1', ':2'
      ['R-3c:H', 167],
      ['R-3c:h', 167],
      ['Fd-3m:2', 227],
      ['Pnnn:1', 48],
      // Unicode-минусы / тире и регистронезависимость
      ['R−3c', 167],
      ['R–3c', 167],
      ['r3m', 160],
      ['fd-3m', 227],
    ];

    for (const [rawSymbol, expectedNumber] of symbolCases) {
      const sg = getSpaceGroupBySymbol(rawSymbol);
      expect(sg.number).toBe(expectedNumber);

      const resolved = resolveSymmetry(rawSymbol);
      expect(resolved.source).toBe('space-group');
      expect(resolved.spaceGroup?.number).toBe(expectedNumber);
    }

    // Сохранение канонической заглавной буквы решётки Браве в SpaceGroupEntry.symbol
    expect(getSpaceGroupBySymbol('r3m').symbol).toBe('R3m');
    expect(getSpaceGroupBySymbol('fd-3m').symbol).toBe('Fd-3m');

    // Unicode-минус в символе точечной группы
    const pgMinus3m = resolveSymmetry('  −3m  ');
    expect(pgMinus3m.source).toBe('point-group');
    expect(pgMinus3m.input).toBe('−3m');
    expect(pgMinus3m.pointGroup.symbol).toBe('-3m');
    expect(pgMinus3m.pointGroup.setting).toBe('-3m1');
  });

  it('поддерживает все 5 пар орторомбических синонимов IUCr (плоскость скольжения e <-> a/b)', () => {
    const synonymPairs: readonly (readonly [string, string, number])[] = [
      ['Aem2', 'Abm2', 39],
      ['Aea2', 'Aba2', 41],
      ['Cmce', 'Cmca', 64],
      ['Cmme', 'Cmma', 67],
      ['Ccce', 'Ccca', 68],
    ];

    for (const [eVariant, abVariant, expectedNumber] of synonymPairs) {
      const sgE = getSpaceGroupBySymbol(eVariant);
      const sgAb = getSpaceGroupBySymbol(abVariant);
      expect(sgE.number).toBe(expectedNumber);
      expect(sgAb).toBe(sgE);

      expect(resolveSymmetry(eVariant).spaceGroup?.number).toBe(expectedNumber);
      expect(resolveSymmetry(abVariant).spaceGroup?.number).toBe(
        expectedNumber,
      );
    }
  });

  it('распознаёт все 10 ориентированных алиасов установок точечных групп и явный параметр setting', () => {
    const orientedAliases: readonly (readonly [
      string,
      PointGroupSymbol,
      SymmetrySetting,
    ])[] = [
      ['3m1', '3m', '3m1'],
      ['31m', '3m', '31m'],
      ['-3m1', '-3m', '-3m1'],
      ['-31m', '-3m', '-31m'],
      ['321', '32', '321'],
      ['312', '32', '312'],
      ['-4m2', '-42m', '-4m2'],
      ['-62m', '-6m2', '-62m'],
      ['m2m', 'mm2', 'm2m'],
      ['2mm', 'mm2', '2mm'],
    ];

    for (const [alias, expectedPg, expectedSetting] of orientedAliases) {
      const resolved = resolveSymmetry(alias);
      expect(resolved.source).toBe('point-group');
      expect(resolved.spaceGroup).toBeUndefined();
      expect(resolved.pointGroup.symbol).toBe(expectedPg);
      expect(resolved.pointGroup.setting).toBe(expectedSetting);

      const upperResolved = resolveSymmetry(alias.toUpperCase(), expectedSetting);
      expect(upperResolved.source).toBe('point-group');
      expect(upperResolved.pointGroup).toBe(resolved.pointGroup);
    }

    const mm2In2mm = resolveSymmetry('mm2', '2mm');
    expect(mm2In2mm.source).toBe('point-group');
    expect(mm2In2mm.pointGroup.symbol).toBe('mm2');
    expect(mm2In2mm.pointGroup.setting).toBe('2mm');

    const monoclinicUniqueC = resolveSymmetry('2/m', 'unique_c');
    expect(monoclinicUniqueC.source).toBe('point-group');
    expect(monoclinicUniqueC.pointGroup.symbol).toBe('2/m');
    expect(monoclinicUniqueC.pointGroup.setting).toBe('unique_c');
  });
});

describe('src/core/spaceGroups — негативные сценарии и валидация ошибок', () => {
  it('отклоняет ромбоэдрическую установку :R и некорректные суффиксы после двоеточия', () => {
    for (const rhombohedralInput of ['R3m:R', 'R-3c:R', 'R3:r']) {
      expect(() => getSpaceGroupBySymbol(rhombohedralInput)).toThrow(
        /гексагональной установке/i,
      );
      expect(() => resolveSymmetry(rhombohedralInput)).toThrow(
        /гексагональной установке/i,
      );
    }

    for (const badSuffixInput of ['Fd-3m:3', 'R-3c:', 'R-3c:H:2', ':H']) {
      expect(() => getSpaceGroupBySymbol(badSuffixInput)).toThrow();
      expect(() => resolveSymmetry(badSuffixInput)).toThrow();
    }
  });

  it('отклоняет номера групп вне диапазона 1..230 и нецелые значения', () => {
    for (const invalidNum of [
      0,
      231,
      -5,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
    ]) {
      expect(() => getSpaceGroupByNumber(invalidNum)).toThrow();
      expect(() => resolveSymmetry(invalidNum)).toThrow();
    }

    for (const invalidNumStr of ['0', '231', '#0', '№231', 'SG -1']) {
      expect(() => resolveSymmetry(invalidNumStr)).toThrow();
    }
  });

  it('отклоняет конфликтующие установки, пустые и неизвестные обозначения групп', () => {
    expect(() => resolveSymmetry('R3m', '31m')).toThrow();
    expect(() => resolveSymmetry(160, '31m')).toThrow();
    expect(() => resolveSymmetry('P2_1/c', 'unique_c')).toThrow();
    expect(() => resolveSymmetry('31m', '3m1')).toThrow();
    expect(() => resolveSymmetry('2mm', 'mm2')).toThrow();

    for (const badInput of ['', '   ', 'X999']) {
      expect(() => getSpaceGroupBySymbol(badInput)).toThrow();
      expect(() => resolveSymmetry(badInput)).toThrow();
    }
  });
});