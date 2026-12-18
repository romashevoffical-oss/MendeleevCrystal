import { describe, expect, it } from 'vitest';
import type { SimpleFormInput, UnitCellParams } from '../../core/index';
import {
  buildExportFilename,
  buildLegendEntries,
  composeStandaloneReportSvg,
  escapeXml,
  formatCellSummary,
} from '../exportUtils';
import type { ExportLegendEntry, ExportMetadata } from '../exportUtils';

const TOURMALINE_CELL: UnitCellParams = {
  a: 15.951,
  b: 15.951,
  c: 7.24,
  alpha: 90,
  beta: 90,
  gamma: 120,
};

const SAMPLE_METADATA: ExportMetadata = {
  title: 'Турмалин',
  symmetryLabel: 'R3m · 3m · 3m1 · тригональная (trigonal)',
  cell: TOURMALINE_CELL,
  isClosed: true,
  vertexCount: 14,
  edgeCount: 24,
  faceCount: 12,
  volume: 3.4567,
  surfaceArea: 12.3456,
};

describe('exportUtils — вспомогательные текстовые утилиты', () => {
  it('escapeXml экранирует 5 базовых спецсимволов XML', () => {
    expect(escapeXml(`<tag attr="a&b">'test'</tag>`)).toBe(
      '&lt;tag attr=&quot;a&amp;b&quot;&gt;&apos;test&apos;&lt;/tag&gt;',
    );
  });

  it('formatCellSummary форматирует параметры ячейки без лишних нулей и -0', () => {
    expect(
      formatCellSummary({
        a: 5.64,
        b: 5.64,
        c: 5.64,
        alpha: 90,
        beta: 90,
        gamma: 90,
      }),
    ).toBe('a = 5.64, b = 5.64, c = 5.64 Å · α = 90°, β = 90°, γ = 90°');

    expect(formatCellSummary(TOURMALINE_CELL)).toBe(
      'a = 15.951, b = 15.951, c = 7.24 Å · α = 90°, β = 90°, γ = 120°',
    );
  });

  it('buildExportFilename транслитерирует кириллицу, индексы формул и ограничивает длину слага', () => {
    expect(buildExportFilename('Галит (NaCl)', '3d', 'png')).toBe(
      'mendeleevcrystal-galit-nacl-3d.png',
    );
    expect(buildExportFilename('Корунд (Al₂O₃)', 'stereo', 'svg')).toBe(
      'mendeleevcrystal-korund-al2o3-stereo.svg',
    );
    expect(buildExportFilename('   !!!   ', 'report', 'png')).toBe(
      'mendeleevcrystal-crystal-report.png',
    );
    const longFilename = buildExportFilename(
      'Очень длинное название сложного кристаллографического минерала',
      'report',
      'png',
    );
    expect(longFilename.startsWith('mendeleevcrystal-')).toBe(true);
    expect(longFilename.endsWith('-report.png')).toBe(true);
    const slug = longFilename
      .replace(/^mendeleevcrystal-/, '')
      .replace(/-report\.png$/, '');
    expect(slug.length).toBeLessThanOrEqual(36);
  });
});

describe('exportUtils — buildLegendEntries со структурированными индексами без \\u0305', () => {
  const tourmalineForms: readonly SimpleFormInput[] = [
    {
      id: 'tourmaline-20-1',
      hkl: [2, 0, -1],
      distance: 1.0,
      color: '#10b981',
      visible: true,
    },
    {
      id: 'tourmaline-hidden',
      hkl: [1, 1, 0],
      distance: 1.0,
      color: '#6366f1',
      visible: false,
    },
    {
      id: 'tourmaline-001',
      hkl: [0, 0, 1],
      distance: 1.15,
      color: '#ec4899',
      visible: true,
    },
  ];

  it('строит 4-индексные записи для Турмалина [2, 0, -1] в режиме overline без combining overline', () => {
    const entries = buildLegendEntries(
      tourmalineForms,
      'trigonal',
      true,
      { 'tourmaline-20-1': 3, 'tourmaline-001': 1 },
      ['tourmaline-001'],
    );

    expect(entries).toHaveLength(2);
    expect(entries[0].id).toBe('tourmaline-20-1');
    expect(entries[0].symbol).toBe('{2 0 -2 -1}');
    expect(entries[0].symbol).not.toContain('\u0305');
    expect(entries[0].negativeStyle).toBe('overline');
    expect(entries[0].multiplicity).toBe(3);
    expect(entries[0].isAbsorbed).toBe(false);
    expect(entries[0].structuredLabel?.tokens).toEqual([
      { value: 2, digits: '2', isNegative: false },
      { value: 0, digits: '0', isNegative: false },
      { value: -2, digits: '2', isNegative: true },
      { value: -1, digits: '1', isNegative: true },
    ]);
    expect(
      entries[0].structuredLabel?.tokens.map((t) => t.isNegative),
    ).toEqual([false, false, true, true]);
    expect(entries[0].structuredLabel?.separated).toBe(false);

    expect(entries[1].id).toBe('tourmaline-001');
    expect(entries[1].symbol).toBe('{0001}');
    expect(entries[1].isAbsorbed).toBe(true);
  });

  it('поддерживает 3-индексный режим (useBravaisMillerLabels = false) и стиль minus', () => {
    const threeIdxEntries = buildLegendEntries(
      tourmalineForms,
      'trigonal',
      false,
      { 'tourmaline-20-1': 3 },
      [],
    );

    expect(threeIdxEntries[0].symbol).toBe('{2 0 -1}');
    expect(threeIdxEntries[0].symbol).not.toContain('\u0305');
    expect(threeIdxEntries[0].structuredLabel?.tokens).toHaveLength(3);
    expect(
      threeIdxEntries[0].structuredLabel?.tokens.map((t) => t.value),
    ).toEqual([2, 0, -1]);

    const minusEntries = buildLegendEntries(
      tourmalineForms,
      'trigonal',
      true,
      { 'tourmaline-20-1': 3 },
      [],
      'minus',
    );

    expect(minusEntries[0].negativeStyle).toBe('minus');
    expect(minusEntries[0].symbol).toBe('{2 0 -2 -1}');
    expect(minusEntries[0].symbol).not.toContain('\u0305');
    expect(minusEntries[0].structuredLabel?.separated).toBe(true);
  });
});

describe('exportUtils — composeStandaloneReportSvg', () => {
  const tourmalineForm: readonly SimpleFormInput[] = [
    {
      id: 'tourmaline-20-1',
      hkl: [2, 0, -1],
      distance: 1.0,
      color: '#10b981',
      visible: true,
    },
  ];

  it('рендерит чёткие SVG tspan text-decoration="overline" с узким пробелом и без \\u0305 в режиме overline', () => {
    const entries = buildLegendEntries(
      tourmalineForm,
      'trigonal',
      true,
      { 'tourmaline-20-1': 3 },
      [],
      'overline',
    );

    const svg = composeStandaloneReportSvg(
      '<circle cx="0" cy="0" r="195" fill="none" stroke="#334155" />',
      SAMPLE_METADATA,
      entries,
    );

    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain(
      '<tspan text-decoration="overline">2</tspan>\u200A<tspan text-decoration="overline">1</tspan>',
    );
    expect(svg).not.toContain('\u0305');
    expect(svg).toContain('Замкнут');
    expect(svg).toContain('V = 14 · E = 24 · F = 12');
    expect(svg).toContain('Объём V: 3.457');
    expect(svg).toContain('Площадь S: 12.346');
  });

  it('рендерит типографский минус {2 0 −2 −1} без text-decoration="overline" и без \\u0305 в режиме minus', () => {
    const entries = buildLegendEntries(
      tourmalineForm,
      'trigonal',
      true,
      { 'tourmaline-20-1': 3 },
      [],
      'minus',
    );

    const svg = composeStandaloneReportSvg('<g />', SAMPLE_METADATA, entries);

    expect(svg).toContain('{2 0 −2 −1}');
    expect(svg).not.toContain('text-decoration="overline"');
    expect(svg).not.toContain('\u0305');
  });

  it('сохраняет обратную совместимость с ручными записями ExportLegendEntry без structuredLabel и пустым списком', () => {
    const manualEntries: readonly ExportLegendEntry[] = [
      {
        id: 'manual-1',
        symbol: '{100}',
        color: '#3b82f6',
        distance: 1.0,
        multiplicity: 6,
        isAbsorbed: true,
      },
    ];

    const openMetadata: ExportMetadata = {
      ...SAMPLE_METADATA,
      title: 'Берилл <open & test>',
      isClosed: false,
      volume: null,
      surfaceArea: null,
    };

    const svgManual = composeStandaloneReportSvg(
      '<g />',
      openMetadata,
      manualEntries,
    );
    expect(svgManual).toContain('Берилл &lt;open &amp; test&gt;');
    expect(svgManual).toContain('{100}');
    expect(svgManual).toContain('(поглощена)');
    expect(svgManual).toContain('Открытая форма');
    expect(svgManual).toContain('Объём V: —');

    const svgEmpty = composeStandaloneReportSvg('<g />', SAMPLE_METADATA, []);
    expect(svgEmpty).toContain('Нет активных простых форм');
  });
});