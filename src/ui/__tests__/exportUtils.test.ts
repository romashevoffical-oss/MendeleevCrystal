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

const HALITE_CELL: UnitCellParams = {
  a: 5.64,
  b: 5.64,
  c: 5.64,
  alpha: 90,
  beta: 90,
  gamma: 90,
};

const GYPSUM_CELL: UnitCellParams = {
  a: 5.679,
  b: 15.202,
  c: 6.522,
  alpha: 90,
  beta: 118.43,
  gamma: 90,
};

describe('exportUtils — чистые функции подготовки отчётов PNG/SVG', () => {
  describe('escapeXml', () => {
    it('корректно экранирует все 5 специальных XML-символов (& < > " \') без двойного экранирования', () => {
      const raw = `NaCl & <Test> "alpha" 'beta'`;
      expect(escapeXml(raw)).toBe(
        'NaCl &amp; &lt;Test&gt; &quot;alpha&quot; &apos;beta&apos;',
      );
      expect(escapeXml('Турмалин · R3m')).toBe('Турмалин · R3m');
    });
  });

  describe('formatCellSummary', () => {
    it('форматирует ячейку кубического Галита с целыми углами 90° без лишних нулей', () => {
      expect(formatCellSummary(HALITE_CELL)).toBe(
        'a = 5.64, b = 5.64, c = 5.64 Å · α = 90°, β = 90°, γ = 90°',
      );
    });

    it('форматирует ячейку моноклинного Гипса (β = 118.43°) и округляет до 4 знаков', () => {
      expect(formatCellSummary(GYPSUM_CELL)).toBe(
        'a = 5.679, b = 15.202, c = 6.522 Å · α = 90°, β = 118.43°, γ = 90°',
      );

      const highPrecisionCell: UnitCellParams = {
        a: 4.5937001,
        b: 10.0,
        c: 100.250001,
        alpha: 90,
        beta: 90,
        gamma: 120,
      };
      expect(formatCellSummary(highPrecisionCell)).toBe(
        'a = 4.5937, b = 10, c = 100.25 Å · α = 90°, β = 90°, γ = 120°',
      );
    });
  });

  describe('buildExportFilename', () => {
    it('транслитерирует кириллицу в латинский ASCII-слаг', () => {
      expect(buildExportFilename('Турмалин', '3d', 'png')).toBe(
        'mendeleevcrystal-turmalin-3d.png',
      );
    });

    it('преобразует химические формулы со скобками и индексами в чистый ASCII-слаг без пробелов', () => {
      const filename = buildExportFilename('Корунд (Al₂O₃)', 'stereo', 'svg');
      expect(filename).toBe('mendeleevcrystal-korund-al2o3-stereo.svg');
      expect(filename).toMatch(
        /^mendeleevcrystal-[a-z0-9]+(?:-[a-z0-9]+)*-stereo\.svg$/,
      );
    });

    it('использует запасной слаг "crystal" для пустой строки или строки из спецсимволов', () => {
      expect(buildExportFilename('', 'report', 'png')).toBe(
        'mendeleevcrystal-crystal-report.png',
      );
      expect(buildExportFilename('   ??? / ---   ', '3d', 'png')).toBe(
        'mendeleevcrystal-crystal-3d.png',
      );
    });

    it('обрезает слишком длинный слаг до 36 символов без висячего дефиса на конце', () => {
      const longTitle =
        'Очень длинное учебное название кристаллического минерала для проверки обрезки';
      const filename = buildExportFilename(longTitle, 'report', 'svg');
      const slug = filename
        .replace(/^mendeleevcrystal-/, '')
        .replace(/-report\.svg$/, '');

      expect(slug.length).toBeLessThanOrEqual(36);
      expect(slug.endsWith('-')).toBe(false);
      expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    });
  });

  describe('buildLegendEntries', () => {
    const sampleForms: readonly SimpleFormInput[] = [
      {
        id: 'tourmaline-20-1',
        hkl: [2, 0, -1],
        distance: 1.0,
        color: '#10b981',
        visible: true,
      },
      {
        id: 'tourmaline-hidden',
        hkl: [1, 0, 0],
        distance: 1.4,
        color: '#94a3b8',
        visible: false,
      },
      {
        id: 'tourmaline-absorbed',
        hkl: [0, 0, 1],
        distance: 2.25,
        color: '#ec4899',
        visible: true,
      },
    ];

    const multiplicityMap: Readonly<Record<string, number>> = {
      'tourmaline-20-1': 3,
      'tourmaline-absorbed': 1,
    };

    it('отфильтровывает скрытые формы, строит 4-индексный символ Бравэ — Миллера {202̅1̅} и передаёт кратность и поглощение', () => {
      const entries = buildLegendEntries(
        sampleForms,
        'trigonal',
        true,
        multiplicityMap,
        ['tourmaline-absorbed'],
      );

      expect(entries).toHaveLength(2);
      expect(entries[0]).toEqual({
        id: 'tourmaline-20-1',
        symbol: '{202\u03051\u0305}',
        color: '#10b981',
        distance: 1.0,
        multiplicity: 3,
        isAbsorbed: false,
      });
      expect(entries[1]).toEqual({
        id: 'tourmaline-absorbed',
        symbol: '{0001}',
        color: '#ec4899',
        distance: 2.25,
        multiplicity: 1,
        isAbsorbed: true,
      });
    });

    it('строит 3-индексный символ Миллера {201̅} при useBravaisMillerLabels = false', () => {
      const entries = buildLegendEntries(
        sampleForms,
        'trigonal',
        false,
        {},
        [],
      );

      expect(entries).toHaveLength(2);
      expect(entries[0]?.symbol).toBe('{201\u0305}');
      expect(entries[0]?.multiplicity).toBe(0);
      expect(entries[1]?.symbol).toBe('{001}');
      expect(entries[1]?.isAbsorbed).toBe(false);
    });
  });

  describe('composeStandaloneReportSvg', () => {
    const baseMetadata: ExportMetadata = {
      title: 'NaCl & <Test>',
      symmetryLabel: 'Fm-3m · m-3m · кубическая',
      cell: HALITE_CELL,
      isClosed: true,
      vertexCount: 12,
      edgeCount: 24,
      faceCount: 14,
      volume: 6.667,
      surfaceArea: 19.392,
    };

    const twoEntries: readonly ExportLegendEntry[] = [
      {
        id: 'f-100',
        symbol: '{100}',
        color: '#3b82f6',
        distance: 1,
        multiplicity: 6,
        isAbsorbed: false,
      },
      {
        id: 'f-111',
        symbol: '{111}',
        color: '#f59e0b',
        distance: 1.85,
        multiplicity: 8,
        isAbsorbed: true,
      },
    ];

    it('генерирует автономный SVG с экранированным заголовком, вложенной стереограммой и всеми элементами легенды', () => {
      const innerMarkup =
        '<g data-layer="test-stereo"><circle cx="0" cy="0" r="195" fill="none" stroke="#334155" /></g>';
      const svg = composeStandaloneReportSvg(
        innerMarkup,
        baseMetadata,
        twoEntries,
      );

      expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
      expect(svg).toContain('width="900" height="690" viewBox="0 0 900 690"');
      expect(svg).toContain(
        '<svg x="24" y="92" width="540" height="540" viewBox="-250 -250 500 500">',
      );
      expect(svg).toContain(innerMarkup);

      // Проверка XML-экранирования спецсимволов в заголовке
      expect(svg).toContain('NaCl &amp; &lt;Test&gt;');
      expect(svg).not.toContain('NaCl & <Test>');

      // Проверка шапки, статуса, легенды форм, пометки поглощения и метрики
      expect(svg).toContain('Замкнут');
      expect(svg).toContain('{100}');
      expect(svg).toContain('#3b82f6');
      expect(svg).toContain('D = 1 · ×6');
      expect(svg).toContain('{111}');
      expect(svg).toContain('(поглощена)');
      expect(svg).toContain('D = 1.85 · ×8');
      expect(svg).toContain('V = 12 · E = 24 · F = 14');
      expect(svg).toContain('6.667');
      expect(svg).toContain('19.392');
      expect(svg).toContain('• верхняя  ○ нижняя  ⊙ обе  ● экватор');
      expect(svg).toContain('MendeleevCrystal');
    });

    it('динамически увеличивает высоту автономного SVG при 16 простых формах, чтобы легенда и метрика не обрезались', () => {
      const sixteenEntries: readonly ExportLegendEntry[] = Array.from(
        { length: 16 },
        (_, idx): ExportLegendEntry => ({
          id: `import-form-${idx + 1}`,
          symbol: `{1 1 ${idx + 1}}`,
          color: '#3b82f6',
          distance: 1 + idx * 0.05,
          multiplicity: 8,
          isAbsorbed: idx >= 12,
        }),
      );

      const smallSvg = composeStandaloneReportSvg(
        '<g />',
        baseMetadata,
        twoEntries,
      );
      const largeSvg = composeStandaloneReportSvg(
        '<g />',
        { ...baseMetadata, isClosed: false, volume: null, surfaceArea: null },
        sixteenEntries,
      );

      const smallHeightMatch = /height="(\d+)"/.exec(smallSvg);
      const largeHeightMatch = /height="(\d+)"/.exec(largeSvg);

      expect(smallHeightMatch).not.toBeNull();
      expect(largeHeightMatch).not.toBeNull();

      const smallHeight = Number(smallHeightMatch?.[1]);
      const largeHeight = Number(largeHeightMatch?.[1]);

      expect(smallHeight).toBe(690);
      expect(largeHeight).toBeGreaterThan(690);
      expect(largeSvg).toContain(
        `width="900" height="${largeHeight}" viewBox="0 0 900 ${largeHeight}"`,
      );
      expect(largeSvg).toContain('Открытая форма');
      expect(largeSvg).toContain('{1 1 16}');
    });
  });
});