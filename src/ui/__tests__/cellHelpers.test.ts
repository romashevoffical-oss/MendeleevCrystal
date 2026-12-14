import { describe, expect, it } from 'vitest';
import { POINT_GROUP_LIST, getPointGroup } from '../../core/index';
import type { PointGroupSymbol, UnitCellParams } from '../../core/index';
import {
  CRYSTAL_SYSTEM_LABELS_RU,
  POINT_GROUPS_BY_SYSTEM,
  enforceCellConstraints,
  getLockedCellParamInfo,
  updateUnitCellParam,
} from '../cellHelpers';

const ARBITRARY_TRICLINIC_CELL: UnitCellParams = {
  a: 8.138,
  b: 12.789,
  c: 7.156,
  alpha: 94.33,
  beta: 116.57,
  gamma: 87.65,
};

describe('enforceCellConstraints', () => {
  it('приводит произвольную ячейку к ограничениям всех 7 сингоний без мутации исходного объекта', () => {
    const originalSnapshot = { ...ARBITRARY_TRICLINIC_CELL };

    const cubic = enforceCellConstraints(ARBITRARY_TRICLINIC_CELL, 'cubic');
    expect(cubic).toEqual({
      a: 8.138,
      b: 8.138,
      c: 8.138,
      alpha: 90,
      beta: 90,
      gamma: 90,
    });

    const tetragonal = enforceCellConstraints(
      ARBITRARY_TRICLINIC_CELL,
      'tetragonal',
    );
    expect(tetragonal).toEqual({
      a: 8.138,
      b: 8.138,
      c: 7.156,
      alpha: 90,
      beta: 90,
      gamma: 90,
    });

    const trigonal = enforceCellConstraints(
      ARBITRARY_TRICLINIC_CELL,
      'trigonal',
      '3m1',
    );
    expect(trigonal).toEqual({
      a: 8.138,
      b: 8.138,
      c: 7.156,
      alpha: 90,
      beta: 90,
      gamma: 120,
    });

    const hexagonal = enforceCellConstraints(
      ARBITRARY_TRICLINIC_CELL,
      'hexagonal',
    );
    expect(hexagonal).toEqual({
      a: 8.138,
      b: 8.138,
      c: 7.156,
      alpha: 90,
      beta: 90,
      gamma: 120,
    });

    const orthorhombic = enforceCellConstraints(
      ARBITRARY_TRICLINIC_CELL,
      'orthorhombic',
    );
    expect(orthorhombic).toEqual({
      a: 8.138,
      b: 12.789,
      c: 7.156,
      alpha: 90,
      beta: 90,
      gamma: 90,
    });

    const triclinic = enforceCellConstraints(
      ARBITRARY_TRICLINIC_CELL,
      'triclinic',
    );
    expect(triclinic).toEqual(ARBITRARY_TRICLINIC_CELL);
    expect(triclinic).not.toBe(ARBITRARY_TRICLINIC_CELL);

    expect(ARBITRARY_TRICLINIC_CELL).toEqual(originalSnapshot);
  });

  it('переносит непрямой угол при переключении моноклинных установок unique_b ↔ unique_c', () => {
    const gypsumUniqueB: UnitCellParams = {
      a: 5.679,
      b: 15.202,
      c: 6.522,
      alpha: 90,
      beta: 118.43,
      gamma: 90,
    };

    const switchedToC = enforceCellConstraints(
      gypsumUniqueB,
      'monoclinic',
      'unique_c',
    );
    expect(switchedToC).toEqual({
      a: 5.679,
      b: 15.202,
      c: 6.522,
      alpha: 90,
      beta: 90,
      gamma: 118.43,
    });

    const switchedBackToB = enforceCellConstraints(
      switchedToC,
      'monoclinic',
      'unique_b',
    );
    expect(switchedBackToB).toEqual({
      a: 5.679,
      b: 15.202,
      c: 6.522,
      alpha: 90,
      beta: 118.43,
      gamma: 90,
    });
  });

  it('не затирает существующий непрямой угол gamma при переходе из триклинной в monoclinic unique_c', () => {
    const monoclinicC = enforceCellConstraints(
      ARBITRARY_TRICLINIC_CELL,
      'monoclinic',
      'unique_c',
    );
    expect(monoclinicC).toEqual({
      a: 8.138,
      b: 12.789,
      c: 7.156,
      alpha: 90,
      beta: 90,
      gamma: 87.65,
    });
  });
});

describe('updateUnitCellParam', () => {
  it('синхронно обновляет связанные рёбра при lockConstraints = true', () => {
    const tetragonalCell: UnitCellParams = {
      a: 4.59,
      b: 4.59,
      c: 2.96,
      alpha: 90,
      beta: 90,
      gamma: 90,
    };
    const updatedTetA = updateUnitCellParam(
      tetragonalCell,
      'a',
      5.25,
      'tetragonal',
      'standard',
      true,
    );
    expect(updatedTetA).toEqual({
      a: 5.25,
      b: 5.25,
      c: 2.96,
      alpha: 90,
      beta: 90,
      gamma: 90,
    });

    const updatedTetB = updateUnitCellParam(
      tetragonalCell,
      'b',
      6.1,
      'tetragonal',
      'standard',
      true,
    );
    expect(updatedTetB.a).toBe(6.1);
    expect(updatedTetB.b).toBe(6.1);
    expect(updatedTetB.c).toBe(2.96);

    const trigonalCell: UnitCellParams = {
      a: 4.754,
      b: 4.754,
      c: 12.99,
      alpha: 90,
      beta: 90,
      gamma: 120,
    };
    const updatedTrig = updateUnitCellParam(
      trigonalCell,
      'a',
      5.0,
      'trigonal',
      '-3m1',
      true,
    );
    expect(updatedTrig).toEqual({
      a: 5.0,
      b: 5.0,
      c: 12.99,
      alpha: 90,
      beta: 90,
      gamma: 120,
    });

    const cubicCell: UnitCellParams = {
      a: 5.64,
      b: 5.64,
      c: 5.64,
      alpha: 90,
      beta: 90,
      gamma: 90,
    };
    const updatedCubic = updateUnitCellParam(
      cubicCell,
      'c',
      6.42,
      'cubic',
      'standard',
      true,
    );
    expect(updatedCubic).toEqual({
      a: 6.42,
      b: 6.42,
      c: 6.42,
      alpha: 90,
      beta: 90,
      gamma: 90,
    });
  });

  it('допускает свободное редактирование рёбер и углов при lockConstraints = false', () => {
    const cubicCell: UnitCellParams = {
      a: 5.64,
      b: 5.64,
      c: 5.64,
      alpha: 90,
      beta: 90,
      gamma: 90,
    };
    const step1 = updateUnitCellParam(
      cubicCell,
      'b',
      7.1,
      'cubic',
      'standard',
      false,
    );
    expect(step1.a).toBe(5.64);
    expect(step1.b).toBe(7.1);
    expect(step1.c).toBe(5.64);

    const step2 = updateUnitCellParam(
      step1,
      'gamma',
      102.5,
      'cubic',
      'standard',
      false,
    );
    expect(step2.gamma).toBe(102.5);
  });

  it('безопасно возвращает исходную ячейку при невалидных значениях и невозможных углах', () => {
    const validCell: UnitCellParams = {
      a: 5,
      b: 6,
      c: 7,
      alpha: 150,
      beta: 150,
      gamma: 50,
    };

    expect(
      updateUnitCellParam(validCell, 'a', 0, 'triclinic', 'standard', false),
    ).toBe(validCell);
    expect(
      updateUnitCellParam(validCell, 'b', -2.5, 'triclinic', 'standard', false),
    ).toBe(validCell);
    expect(
      updateUnitCellParam(
        validCell,
        'c',
        Number.NaN,
        'triclinic',
        'standard',
        false,
      ),
    ).toBe(validCell);
    expect(
      updateUnitCellParam(
        validCell,
        'a',
        Number.POSITIVE_INFINITY,
        'triclinic',
        'standard',
        false,
      ),
    ).toBe(validCell);
    expect(
      updateUnitCellParam(
        validCell,
        'alpha',
        0,
        'triclinic',
        'standard',
        false,
      ),
    ).toBe(validCell);
    expect(
      updateUnitCellParam(
        validCell,
        'beta',
        180,
        'triclinic',
        'standard',
        false,
      ),
    ).toBe(validCell);
    expect(
      updateUnitCellParam(
        validCell,
        'gamma',
        210,
        'triclinic',
        'standard',
        false,
      ),
    ).toBe(validCell);

    // Невозможная комбинация углов (150° / 150° / 150°): сумма > 360°, S <= 1e-12
    expect(
      updateUnitCellParam(
        validCell,
        'gamma',
        150,
        'triclinic',
        'standard',
        false,
      ),
    ).toBe(validCell);
  });
});

describe('getLockedCellParamInfo и POINT_GROUPS_BY_SYSTEM', () => {
  it('возвращает точные подсказки заблокированных параметров для всех сингоний и установок', () => {
    expect(getLockedCellParamInfo('cubic')).toEqual({
      b: '= a',
      c: '= a',
      alpha: '90°',
      beta: '90°',
      gamma: '90°',
    });
    expect(getLockedCellParamInfo('tetragonal')).toEqual({
      b: '= a',
      alpha: '90°',
      beta: '90°',
      gamma: '90°',
    });
    expect(getLockedCellParamInfo('trigonal', '3m1')).toEqual({
      b: '= a',
      alpha: '90°',
      beta: '90°',
      gamma: '120°',
    });
    expect(getLockedCellParamInfo('hexagonal')).toEqual({
      b: '= a',
      alpha: '90°',
      beta: '90°',
      gamma: '120°',
    });
    expect(getLockedCellParamInfo('orthorhombic')).toEqual({
      alpha: '90°',
      beta: '90°',
      gamma: '90°',
    });
    expect(getLockedCellParamInfo('monoclinic', 'unique_b')).toEqual({
      alpha: '90°',
      gamma: '90°',
    });
    expect(getLockedCellParamInfo('monoclinic', 'unique_c')).toEqual({
      alpha: '90°',
      beta: '90°',
    });
    expect(getLockedCellParamInfo('triclinic')).toEqual({});
  });

  it('группирует ровно 32 уникальные точечные группы по 7 сингониям с русскими названиями', () => {
    expect(Object.keys(CRYSTAL_SYSTEM_LABELS_RU)).toHaveLength(7);
    expect(POINT_GROUPS_BY_SYSTEM).toHaveLength(7);

    const collected: PointGroupSymbol[] = [];
    for (const bucket of POINT_GROUPS_BY_SYSTEM) {
      expect(bucket.label.trim().length).toBeGreaterThan(0);
      expect(bucket.groups.length).toBeGreaterThan(0);
      for (const symbol of bucket.groups) {
        expect(getPointGroup(symbol).system).toBe(bucket.system);
        collected.push(symbol);
      }
    }

    expect(collected).toHaveLength(32);
    expect(new Set(collected).size).toBe(32);
    expect([...collected].sort()).toEqual([...POINT_GROUP_LIST].sort());
  });
});