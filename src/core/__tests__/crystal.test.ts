import { describe, expect, it } from 'vitest';
import {
  POINT_GROUP_LIST,
  buildCrystal,
  getAvailableSettings,
  suggestClosingForms,
} from '../index';
import type {
  CrystalMesh,
  CrystalSystem,
  MillerIndices,
  PointGroupSymbol,
  SimpleFormInput,
  SymmetrySetting,
  UnitCellParams,
} from '../index';

/** Соответствие всех 32 канонических точечных групп их кристаллографическим сингониям. */
const POINT_GROUP_SYSTEM: Readonly<Record<PointGroupSymbol, CrystalSystem>> = {
  '1': 'triclinic',
  '-1': 'triclinic',
  '2': 'monoclinic',
  m: 'monoclinic',
  '2/m': 'monoclinic',
  '222': 'orthorhombic',
  mm2: 'orthorhombic',
  mmm: 'orthorhombic',
  '4': 'tetragonal',
  '-4': 'tetragonal',
  '4/m': 'tetragonal',
  '422': 'tetragonal',
  '4mm': 'tetragonal',
  '-42m': 'tetragonal',
  '4/mmm': 'tetragonal',
  '3': 'trigonal',
  '-3': 'trigonal',
  '32': 'trigonal',
  '3m': 'trigonal',
  '-3m': 'trigonal',
  '6': 'hexagonal',
  '-6': 'hexagonal',
  '6/m': 'hexagonal',
  '622': 'hexagonal',
  '6mm': 'hexagonal',
  '-6m2': 'hexagonal',
  '6/mmm': 'hexagonal',
  '23': 'cubic',
  'm-3': 'cubic',
  '432': 'cubic',
  '-43m': 'cubic',
  'm-3m': 'cubic',
};

/** 12 точечных групп, в которых одна общая простая форма `{hkl}` остаётся незамкнутой (18 установок). */
const OPEN_GENERAL_FORM_GROUPS: ReadonlySet<PointGroupSymbol> = new Set([
  '1',
  '-1',
  '2',
  'm',
  '2/m',
  'mm2',
  '4',
  '4mm',
  '3',
  '3m',
  '6',
  '6mm',
]);

/**
 * Генерирует физически валидную элементарную ячейку, строго согласованную
 * с ограничениями заданной сингонии и установки (`cellWarnings === []`).
 */
function createCompatibleCell(
  system: CrystalSystem,
  setting: SymmetrySetting,
): UnitCellParams {
  switch (system) {
    case 'triclinic':
      return {
        a: 5.1,
        b: 6.2,
        c: 7.3,
        alpha: 81,
        beta: 85,
        gamma: 74,
      };
    case 'monoclinic':
      return setting === 'unique_c'
        ? {
            a: 5.1,
            b: 6.2,
            c: 7.3,
            alpha: 90,
            beta: 90,
            gamma: 114,
          }
        : {
            a: 5.1,
            b: 6.2,
            c: 7.3,
            alpha: 90,
            beta: 114,
            gamma: 90,
          };
    case 'orthorhombic':
      return {
        a: 5.1,
        b: 6.2,
        c: 7.3,
        alpha: 90,
        beta: 90,
        gamma: 90,
      };
    case 'tetragonal':
      return {
        a: 5.1,
        b: 5.1,
        c: 7.3,
        alpha: 90,
        beta: 90,
        gamma: 90,
      };
    case 'trigonal':
    case 'hexagonal':
      return {
        a: 5.1,
        b: 5.1,
        c: 7.3,
        alpha: 90,
        beta: 90,
        gamma: 120,
      };
    case 'cubic':
      return {
        a: 5.5,
        b: 5.5,
        c: 5.5,
        alpha: 90,
        beta: 90,
        gamma: 90,
      };
  }
}

/** Создаёт входное описание простой кристаллографической формы `SimpleFormInput`. */
function makeForm(
  id: string,
  hkl: MillerIndices,
  distance: number = 1,
  visible: boolean = true,
  color: string = '#3b82f6',
): SimpleFormInput {
  return {
    id,
    hkl,
    distance,
    color,
    visible,
  };
}

/**
 * Проверяет замкнутость выпуклого многогранника, положительность объёма и площади поверхности
 * и выполнение топологического инварианта Эйлера `V - E + F = 2`.
 */
function assertEulerClosedMesh(mesh: CrystalMesh, label?: string): void {
  expect(mesh.isClosed, label).toBe(true);
  expect(mesh.openDirections, label).toEqual([]);
  expect(mesh.vertices.length, label).toBeGreaterThanOrEqual(4);
  expect(mesh.edges.length, label).toBeGreaterThanOrEqual(6);
  expect(mesh.faces.length, label).toBeGreaterThanOrEqual(4);
  expect(
    mesh.vertices.length - mesh.edges.length + mesh.faces.length,
    label,
  ).toBe(2);

  expect(mesh.volume, label).not.toBeNull();
  expect(mesh.surfaceArea, label).not.toBeNull();
  if (mesh.volume !== null && mesh.surfaceArea !== null) {
    expect(mesh.volume, label).toBeGreaterThan(0);
    expect(mesh.surfaceArea, label).toBeGreaterThan(0);
  }
  expect(mesh.boundingRadius, label).toBeGreaterThan(0);
}

describe('src/core/crystal — сквозной прогон всех 32 точечных групп (42 установок)', () => {
  it('строит общую форму {2, 1, 3} во всех 42 установках и замыкает все 18 открытых установок через suggestedClosingForms', () => {
    expect(POINT_GROUP_LIST).toHaveLength(32);
    expect(OPEN_GENERAL_FORM_GROUPS.size).toBe(12);

    const generalForm: SimpleFormInput = {
      id: 'gen',
      hkl: [2, 1, 3],
      distance: 1,
      color: '#3b82f6',
      visible: true,
    };

    let totalSettings = 0;
    let closedSettings = 0;
    let openSettings = 0;

    for (const symbol of POINT_GROUP_LIST) {
      const system = POINT_GROUP_SYSTEM[symbol];
      const settings = getAvailableSettings(symbol);

      for (const setting of settings) {
        totalSettings += 1;
        const label = `${symbol} (${setting})`;
        const cell = createCompatibleCell(system, setting);

        const result = buildCrystal({
          cell,
          symmetry: symbol,
          setting,
          forms: [generalForm],
        });

        expect(result.diagnostics.cellWarnings, label).toEqual([]);
        expect(result.symmetry.source, label).toBe('point-group');
        expect(result.symmetry.pointGroup.symbol, label).toBe(symbol);
        expect(result.symmetry.pointGroup.setting, label).toBe(setting);
        expect(result.symmetry.pointGroup.system, label).toBe(system);
        expect(result.projection.poles, label).toHaveLength(
          result.symmetry.pointGroup.order,
        );

        if (!OPEN_GENERAL_FORM_GROUPS.has(symbol)) {
          closedSettings += 1;

          expect(result.mesh.isClosed, label).toBe(true);
          expect(result.diagnostics.isClosed, label).toBe(true);
          expect(result.mesh.faces, label).toHaveLength(
            result.symmetry.pointGroup.order,
          );
          assertEulerClosedMesh(result.mesh, label);
          expect(result.diagnostics.suggestedClosingForms, label).toEqual([]);
          expect(result.diagnostics.degenerateFormIds, label).toEqual([]);
          expect(result.diagnostics.warnings, label).toEqual([]);
        } else {
          openSettings += 1;

          expect(result.mesh.isClosed, label).toBe(false);
          expect(result.diagnostics.isClosed, label).toBe(false);
          expect(result.mesh.volume, label).toBeNull();
          expect(result.mesh.surfaceArea, label).toBeNull();
          expect(
            result.diagnostics.suggestedClosingForms.length,
            label,
          ).toBeGreaterThanOrEqual(1);
          expect(
            result.diagnostics.warnings.length,
            label,
          ).toBeGreaterThanOrEqual(1);

          const closingForms: readonly SimpleFormInput[] =
            result.diagnostics.suggestedClosingForms.map((hkl, idx) =>
              makeForm(`closing-${idx}`, hkl, 1, true, '#10b981'),
            );

          const closedResult = buildCrystal({
            cell,
            symmetry: symbol,
            setting,
            forms: [generalForm, ...closingForms],
          });

          expect(closedResult.mesh.isClosed, `${label} [closed]`).toBe(true);
          expect(closedResult.diagnostics.isClosed, `${label} [closed]`).toBe(
            true,
          );
          assertEulerClosedMesh(closedResult.mesh, `${label} [closed]`);
          expect(
            closedResult.diagnostics.suggestedClosingForms,
            `${label} [closed]`,
          ).toEqual([]);
          expect(
            closedResult.diagnostics.cellWarnings,
            `${label} [closed]`,
          ).toEqual([]);
        }
      }
    }

    expect(totalSettings).toBe(42);
    expect(closedSettings).toBe(24);
    expect(openSettings).toBe(18);
  });
});

describe('src/core/crystal — реальные минералы end-to-end', () => {
  it('Турмалин (R3m и #160): диагностирует открытость сверху {2, 0, -1} + {1, 1, 0}, рекомендует [[0, 0, 1]] и замыкает в 10 граней', () => {
    const tourmalineCell: UnitCellParams = {
      a: 15.951,
      b: 15.951,
      c: 7.24,
      alpha: 90,
      beta: 90,
      gamma: 120,
    };

    const baseForms: readonly SimpleFormInput[] = [
      makeForm('lower-pyramid', [2, 0, -1], 1),
      makeForm('ditrigonal-prism', [1, 1, 0], 1),
    ];

    for (const symmetryInput of ['R3m', 160] as const) {
      const openTourmaline = buildCrystal({
        cell: tourmalineCell,
        symmetry: symmetryInput,
        forms: baseForms,
      });

      expect(openTourmaline.symmetry.source).toBe('space-group');
      expect(openTourmaline.symmetry.spaceGroup?.number).toBe(160);
      expect(openTourmaline.symmetry.pointGroup.symbol).toBe('3m');
      expect(openTourmaline.symmetry.pointGroup.setting).toBe('3m1');
      expect(openTourmaline.diagnostics.cellWarnings).toEqual([]);
      expect(openTourmaline.mesh.isClosed).toBe(false);
      expect(openTourmaline.diagnostics.isClosed).toBe(false);
      expect(openTourmaline.mesh.volume).toBeNull();
      expect(openTourmaline.mesh.openDirections).toEqual([[0, 0, 1]]);
      expect(openTourmaline.diagnostics.suggestedClosingForms).toEqual([
        [0, 0, 1],
      ]);

      const closedTourmaline = buildCrystal({
        cell: tourmalineCell,
        symmetry: symmetryInput,
        forms: [...baseForms, makeForm('upper-pedion', [0, 0, 1], 1)],
      });

      assertEulerClosedMesh(closedTourmaline.mesh);
      expect(closedTourmaline.mesh.faces).toHaveLength(10);
      expect(closedTourmaline.projection.poles).toHaveLength(10);
      expect(
        closedTourmaline.projection.poles.every((p) => p.isPresentOnMesh),
      ).toBe(true);
      expect(closedTourmaline.diagnostics.cellWarnings).toEqual([]);
      expect(closedTourmaline.diagnostics.degenerateFormIds).toEqual([]);
      expect(closedTourmaline.diagnostics.suggestedClosingForms).toEqual([]);
      expect(closedTourmaline.diagnostics.warnings).toEqual([]);
    }
  });

  it('Корунд (R-3c): строит замкнутую комбинацию {0, 0, 1} + {1, 0, 4} + {1, 1, 0} с выходом всех 3 форм на поверхность', () => {
    const corundum = buildCrystal({
      cell: {
        a: 4.754,
        b: 4.754,
        c: 12.99,
        alpha: 90,
        beta: 90,
        gamma: 120,
      },
      symmetry: 'R-3c',
      forms: [
        makeForm('pinacoid', [0, 0, 1], 1),
        makeForm('rhombohedron', [1, 0, 4], 1),
        makeForm('prism', [1, 1, 0], 1),
      ],
    });

    expect(corundum.symmetry.source).toBe('space-group');
    expect(corundum.symmetry.spaceGroup?.number).toBe(167);
    expect(corundum.symmetry.pointGroup.symbol).toBe('-3m');
    expect(corundum.symmetry.pointGroup.setting).toBe('-3m1');

    assertEulerClosedMesh(corundum.mesh);
    expect(corundum.mesh.faces).toHaveLength(14);
    expect(corundum.diagnostics.degenerateFormIds).toEqual([]);
    expect(corundum.diagnostics.cellWarnings).toEqual([]);
    expect(corundum.diagnostics.suggestedClosingForms).toEqual([]);
    expect(corundum.diagnostics.warnings).toEqual([]);

    const presentFormIds = new Set(corundum.mesh.faces.map((f) => f.formId));
    expect(presentFormIds).toEqual(
      new Set(['pinacoid', 'rhombohedron', 'prism']),
    );
  });

  it('Гипс (C2/c): строит замкнутый моноклинный кристалл {0, 1, 0} + {1, 1, 0} + {-1, 1, 1} без предупреждений', () => {
    const gypsum = buildCrystal({
      cell: {
        a: 5.679,
        b: 15.202,
        c: 6.522,
        alpha: 90,
        beta: 118.43,
        gamma: 90,
      },
      symmetry: 'C2/c',
      forms: [
        makeForm('pinacoid-010', [0, 1, 0], 1),
        makeForm('prism-110', [1, 1, 0], 1),
        makeForm('prism-m111', [-1, 1, 1], 1),
      ],
    });

    expect(gypsum.symmetry.source).toBe('space-group');
    expect(gypsum.symmetry.spaceGroup?.number).toBe(15);
    expect(gypsum.symmetry.pointGroup.symbol).toBe('2/m');
    expect(gypsum.symmetry.pointGroup.setting).toBe('unique_b');

    assertEulerClosedMesh(gypsum.mesh);
    expect(gypsum.mesh.faces).toHaveLength(10);
    expect(gypsum.diagnostics.cellWarnings).toEqual([]);
    expect(gypsum.diagnostics.degenerateFormIds).toEqual([]);
    expect(gypsum.diagnostics.suggestedClosingForms).toEqual([]);
    expect(gypsum.diagnostics.warnings).toEqual([]);
  });

  it('Альбит (-1): строит замкнутый 6-гранный триклинный параллелепипед {1, 0, 0} + {0, 1, 0} + {0, 0, 1}', () => {
    const albite = buildCrystal({
      cell: {
        a: 8.138,
        b: 12.789,
        c: 7.156,
        alpha: 94.33,
        beta: 116.57,
        gamma: 87.65,
      },
      symmetry: '-1',
      forms: [
        makeForm('p100', [1, 0, 0], 1),
        makeForm('p010', [0, 1, 0], 1),
        makeForm('p001', [0, 0, 1], 1),
      ],
    });

    expect(albite.symmetry.source).toBe('point-group');
    expect(albite.symmetry.pointGroup.symbol).toBe('-1');

    assertEulerClosedMesh(albite.mesh);
    expect(albite.mesh.faces).toHaveLength(6);
    expect(albite.mesh.vertices).toHaveLength(8);
    expect(albite.mesh.edges).toHaveLength(12);
    expect(albite.diagnostics.cellWarnings).toEqual([]);
    expect(albite.diagnostics.degenerateFormIds).toEqual([]);
    expect(albite.diagnostics.warnings).toEqual([]);
  });
});

describe('src/core/crystal — диагностика открытых, скрытых и поглощённых форм', () => {
  it('рекомендует пинакоид [[0, 0, 1]] для открытой гексагональной призмы {1, 0, 0} в 6/mmm и замыкает её', () => {
    const hexCell = createCompatibleCell('hexagonal', 'standard');
    const prismForm = makeForm('hex-prism', [1, 0, 0], 1);

    const openHex = buildCrystal({
      cell: hexCell,
      symmetry: '6/mmm',
      forms: [prismForm],
    });

    expect(openHex.mesh.isClosed).toBe(false);
    expect(openHex.diagnostics.suggestedClosingForms).toEqual([[0, 0, 1]]);
    expect(
      openHex.diagnostics.warnings.some((w) => w.includes('{0, 0, 1}')),
    ).toBe(true);

    const closedHex = buildCrystal({
      cell: hexCell,
      symmetry: '6/mmm',
      forms: [prismForm, makeForm('basal-pinacoid', [0, 0, 1], 1)],
    });

    assertEulerClosedMesh(closedHex.mesh);
    expect(closedHex.mesh.faces).toHaveLength(8);
    expect(closedHex.diagnostics.suggestedClosingForms).toEqual([]);
    expect(closedHex.diagnostics.warnings).toEqual([]);
  });

  it('замыкает пинакоид {0, 0, 1} за 1 шаг ромбической призмой {1, 1, 0} в mmm и за 2 шага двумя формами в 2/m (unique_c) и -1', () => {
    const orthoCell = createCompatibleCell('orthorhombic', 'standard');
    const pinacoid001 = makeForm('p001', [0, 0, 1], 1);

    // В mmm форма {1, 1, 0} — 4-гранная ромбическая призма, замыкающая {0, 0, 1} за 1 шаг
    const openOrtho = buildCrystal({
      cell: orthoCell,
      symmetry: 'mmm',
      forms: [pinacoid001],
    });
    expect(openOrtho.mesh.isClosed).toBe(false);
    expect(openOrtho.diagnostics.suggestedClosingForms).toEqual([[1, 1, 0]]);

    const closedOrthoBySuggested = buildCrystal({
      cell: orthoCell,
      symmetry: 'mmm',
      forms: [
        pinacoid001,
        ...openOrtho.diagnostics.suggestedClosingForms.map((hkl, idx) =>
          makeForm(`ortho-close-${idx}`, hkl, 1),
        ),
      ],
    });
    assertEulerClosedMesh(closedOrthoBySuggested.mesh);
    expect(closedOrthoBySuggested.mesh.faces).toHaveLength(6);
    expect(closedOrthoBySuggested.diagnostics.suggestedClosingForms).toEqual(
      [],
    );

    // Явная проверка замыкания пинакоида {0, 0, 1} в mmm двумя пинакоидами {1, 0, 0} и {0, 1, 0}
    const closedOrthoBrick = buildCrystal({
      cell: orthoCell,
      symmetry: 'mmm',
      forms: [
        pinacoid001,
        makeForm('p100', [1, 0, 0], 1),
        makeForm('p010', [0, 1, 0], 1),
      ],
    });
    assertEulerClosedMesh(closedOrthoBrick.mesh);
    expect(closedOrthoBrick.mesh.faces).toHaveLength(6);

    // В 2/m (unique_c) и -1 ни одна одиночная форма не замыкает {0, 0, 1} -> подбор ровно 2 форм
    for (const [sym, setting, sys] of [
      ['2/m', 'unique_c', 'monoclinic'],
      ['-1', 'standard', 'triclinic'],
    ] as const) {
      const cell = createCompatibleCell(sys, setting);
      const openPinacoid = buildCrystal({
        cell,
        symmetry: sym,
        setting,
        forms: [pinacoid001],
      });

      expect(openPinacoid.mesh.isClosed).toBe(false);
      expect(openPinacoid.diagnostics.suggestedClosingForms).toHaveLength(2);

      const closedFromTwo = buildCrystal({
        cell,
        symmetry: sym,
        setting,
        forms: [
          pinacoid001,
          ...openPinacoid.diagnostics.suggestedClosingForms.map((hkl, idx) =>
            makeForm(`two-step-${idx}`, hkl, 1),
          ),
        ],
      });
      assertEulerClosedMesh(closedFromTwo.mesh);
      expect(closedFromTwo.mesh.faces).toHaveLength(6);
      expect(closedFromTwo.diagnostics.suggestedClosingForms).toEqual([]);
    }
  });

  it('игнорирует скрытую форму (visible: false) в degenerateFormIds и полюсах, но диагностирует поглощённую видимую форму {1, 1, 1} (D = 5)', () => {
    const result = buildCrystal({
      cell: createCompatibleCell('cubic', 'standard'),
      symmetry: 'm-3m',
      forms: [
        makeForm('cube', [1, 0, 0], 1, true, '#3b82f6'),
        makeForm('absorbed-oct', [1, 1, 1], 5, true, '#ef4444'),
        makeForm('hidden-dodec', [1, 1, 0], 0.5, false, '#10b981'),
      ],
    });

    assertEulerClosedMesh(result.mesh);
    expect(result.mesh.faces).toHaveLength(6);
    expect(result.diagnostics.degenerateFormIds).toEqual(['absorbed-oct']);
    expect(result.diagnostics.degenerateFormIds).not.toContain('hidden-dodec');
    expect(result.diagnostics.warnings).toHaveLength(1);
    expect(result.diagnostics.warnings[0]).toContain('absorbed-oct');
    expect(result.diagnostics.warnings[0]).toContain('{1, 1, 1}');

    // Полюсы создаются только для видимых форм (6 граней куба + 8 граней поглощённого октаэдра = 14)
    expect(result.projection.poles).toHaveLength(14);
    expect(
      result.projection.poles.some((p) => p.formId === 'hidden-dodec'),
    ).toBe(false);

    const cubePoles = result.projection.poles.filter(
      (p) => p.formId === 'cube',
    );
    const absorbedPoles = result.projection.poles.filter(
      (p) => p.formId === 'absorbed-oct',
    );
    expect(cubePoles).toHaveLength(6);
    expect(absorbedPoles).toHaveLength(8);

    for (const pole of cubePoles) {
      expect(pole.isPresentOnMesh).toBe(true);
      expect(pole.faceIndex).not.toBeNull();
      expect(pole.faceArea).toBeGreaterThan(0);
    }

    for (const pole of absorbedPoles) {
      expect(pole.isPresentOnMesh).toBe(false);
      expect(pole.faceIndex).toBeNull();
      expect(pole.faceArea).toBe(0);
    }
  });

  it('не выбрасывает ошибку на несогласованной ячейке (gamma = 90° для R3m), заполняя diagnostics.cellWarnings и diagnostics.warnings', () => {
    const incompatible = buildCrystal({
      cell: {
        a: 15.951,
        b: 15.951,
        c: 7.24,
        alpha: 90,
        beta: 90,
        gamma: 90,
      },
      symmetry: 'R3m',
      forms: [
        makeForm('pyr', [2, 0, -1], 1),
        makeForm('prism', [1, 1, 0], 1),
        makeForm('pedion', [0, 0, 1], 1),
      ],
    });

    expect(incompatible.diagnostics.cellWarnings.length).toBeGreaterThan(0);
    expect(
      incompatible.diagnostics.cellWarnings.some((msg) =>
        msg.includes('gamma'),
      ),
    ).toBe(true);
    for (const cellWarn of incompatible.diagnostics.cellWarnings) {
      expect(incompatible.diagnostics.warnings).toContain(cellWarn);
    }
  });

  it('возвращает пустой незамкнутый меш с предупреждением для пустого списка форм [] и списка только из скрытых форм', () => {
    const cubicCell = createCompatibleCell('cubic', 'standard');

    const emptyFormsResult = buildCrystal({
      cell: cubicCell,
      symmetry: 'm-3m',
      forms: [],
    });

    expect(emptyFormsResult.mesh.isClosed).toBe(false);
    expect(emptyFormsResult.mesh.faces).toEqual([]);
    expect(emptyFormsResult.mesh.vertices).toEqual([]);
    expect(emptyFormsResult.mesh.edges).toEqual([]);
    expect(emptyFormsResult.mesh.volume).toBeNull();
    expect(emptyFormsResult.projection.poles).toEqual([]);
    expect(emptyFormsResult.diagnostics.isClosed).toBe(false);
    expect(emptyFormsResult.diagnostics.degenerateFormIds).toEqual([]);
    expect(emptyFormsResult.diagnostics.suggestedClosingForms).toEqual([]);
    expect(emptyFormsResult.diagnostics.warnings).toHaveLength(1);

    const allHiddenResult = buildCrystal({
      cell: cubicCell,
      symmetry: 'm-3m',
      forms: [
        makeForm('h1', [1, 0, 0], 1, false),
        makeForm('h2', [1, 1, 1], 1.2, false),
      ],
    });

    expect(allHiddenResult.mesh.isClosed).toBe(false);
    expect(allHiddenResult.mesh.faces).toEqual([]);
    expect(allHiddenResult.mesh.vertices).toEqual([]);
    expect(allHiddenResult.mesh.volume).toBeNull();
    expect(allHiddenResult.projection.poles).toEqual([]);
    expect(allHiddenResult.diagnostics.isClosed).toBe(false);
    expect(allHiddenResult.diagnostics.degenerateFormIds).toEqual([]);
    expect(allHiddenResult.diagnostics.suggestedClosingForms).toEqual([]);
    expect(allHiddenResult.diagnostics.warnings).toHaveLength(1);
  });

  it('возвращает [] при прямом вызове suggestClosingForms на уже замкнутом меше', () => {
    const closedCube = buildCrystal({
      cell: createCompatibleCell('cubic', 'standard'),
      symmetry: 'm-3m',
      forms: [makeForm('cube', [1, 0, 0], 1)],
    });

    expect(closedCube.mesh.isClosed).toBe(true);
    expect(
      suggestClosingForms(
        closedCube.lattice,
        closedCube.symmetry.pointGroup,
        closedCube.mesh,
        closedCube.mesh.faces,
      ),
    ).toEqual([]);
  });
});

describe('src/core/crystal — ошибки валидации входных данных', () => {
  const validCubicCell = createCompatibleCell('cubic', 'standard');
  const validTrigonalCell = createCompatibleCell('trigonal', '3m1');

  it('выбрасывает Error на дубликатах form.id (включая совпадение после .trim()) и пустом form.id', () => {
    expect(() =>
      buildCrystal({
        cell: validCubicCell,
        symmetry: 'm-3m',
        forms: [
          makeForm('f1', [1, 0, 0], 1),
          makeForm('f1', [1, 1, 1], 1),
        ],
      }),
    ).toThrow();

    expect(() =>
      buildCrystal({
        cell: validCubicCell,
        symmetry: 'm-3m',
        forms: [
          makeForm('f1', [1, 0, 0], 1, true),
          makeForm(' f1 ', [1, 1, 1], 1, false),
        ],
      }),
    ).toThrow();

    for (const emptyId of ['', '   ']) {
      expect(() =>
        buildCrystal({
          cell: validCubicCell,
          symmetry: 'm-3m',
          forms: [makeForm(emptyId, [1, 0, 0], 1)],
        }),
      ).toThrow();
    }
  });

  it('выбрасывает Error на невалидных параметрах ячейки, индексах Миллера и неположительных distance', () => {
    const invalidCells: readonly UnitCellParams[] = [
      { a: 0, b: 5, c: 5, alpha: 90, beta: 90, gamma: 90 },
      { a: 5, b: -3, c: 5, alpha: 90, beta: 90, gamma: 90 },
      { a: Number.NaN, b: 5, c: 5, alpha: 90, beta: 90, gamma: 90 },
      { a: 5, b: 5, c: 5, alpha: 0, beta: 90, gamma: 90 },
      { a: 5, b: 5, c: 5, alpha: 90, beta: 180, gamma: 90 },
      { a: 5, b: 5, c: 5, alpha: 150, beta: 150, gamma: 150 },
    ];

    for (const badCell of invalidCells) {
      expect(() =>
        buildCrystal({
          cell: badCell,
          symmetry: 'm-3m',
          forms: [makeForm('cube', [1, 0, 0], 1)],
        }),
      ).toThrow();
    }

    expect(() =>
      buildCrystal({
        cell: validCubicCell,
        symmetry: 'm-3m',
        forms: [makeForm('zero-hkl', [0, 0, 0], 1)],
      }),
    ).toThrow();

    expect(() =>
      buildCrystal({
        cell: validCubicCell,
        symmetry: 'm-3m',
        forms: [makeForm('non-int-hkl', [1.5, 0, 0], 1)],
      }),
    ).toThrow();

    for (const badDist of [0, -2, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() =>
        buildCrystal({
          cell: validCubicCell,
          symmetry: 'm-3m',
          forms: [makeForm('bad-dist', [1, 0, 0], badDist, false)],
        }),
      ).toThrow();
    }
  });

  it('выбрасывает Error на неизвестной группе симметрии, ромбоэдрической установке :R и конфликте установки', () => {
    for (const unknownSym of [
      '',
      '   ',
      'UnknownGroup',
      'R3m:R',
      0,
      231,
      -1,
    ] as const) {
      expect(() =>
        buildCrystal({
          cell: validTrigonalCell,
          symmetry: unknownSym,
          forms: [makeForm('f1', [1, 0, 1], 1)],
        }),
      ).toThrow();
    }

    expect(() =>
      buildCrystal({
        cell: validTrigonalCell,
        symmetry: 'R3m',
        setting: '31m',
        forms: [makeForm('f1', [2, 0, -1], 1)],
      }),
    ).toThrow();

    expect(() =>
      buildCrystal({
        cell: validTrigonalCell,
        symmetry: 160,
        setting: '31m',
        forms: [makeForm('f1', [2, 0, -1], 1)],
      }),
    ).toThrow();

    expect(() =>
      buildCrystal({
        cell: createCompatibleCell('monoclinic', 'unique_c'),
        symmetry: 'P2_1/c',
        setting: 'unique_c',
        forms: [makeForm('f1', [1, 1, 1], 1)],
      }),
    ).toThrow();

    expect(() =>
      buildCrystal({
        cell: createCompatibleCell('orthorhombic', 'standard'),
        symmetry: 'mmm',
        setting: 'mm2',
        forms: [makeForm('f1', [1, 1, 1], 1)],
      }),
    ).toThrow();
  });
});