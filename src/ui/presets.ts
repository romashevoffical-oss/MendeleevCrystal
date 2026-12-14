import type {
  SimpleFormInput,
  SymmetrySetting,
  UnitCellParams,
} from '../core/index';
import type { ZoneOverlayItem } from '../viewer/index';

/** Сериализуемый учебный пресет кристалла минерала для демонстрации и быстрой загрузки. */
export interface MineralPreset {
  /** Уникальный идентификатор пресета. */
  readonly id: string;
  /** Название минерала на русском языке. */
  readonly name: string;
  /** Краткая химическая и кристаллографическая подпись. */
  readonly formula: string;
  /** Краткое пояснение демонстрируемой кристаллографической особенности. */
  readonly description: string;
  /** Параметры элементарной ячейки (длины рёбер в Å, углы в градусах). */
  readonly cell: UnitCellParams;
  /** Символ Германа — Могена или номер пространственной/точечной группы. */
  readonly symmetry: string | number;
  /** Опциональная кристаллографическая установка точечной группы. */
  readonly setting?: SymmetrySetting;
  /** Стартовый набор простых кристаллографических форм `{hkl}` с центральными расстояниями `D`. */
  readonly forms: readonly SimpleFormInput[];
  /** Опциональный список кристаллографических поясов `[uvw]` для наложения на стереограмму. */
  readonly defaultZones?: readonly ZoneOverlayItem[];
}

/**
 * Набор из 6 классических учебных кристаллов, охватывающих основные сингонии,
 * полярный тригональный класс `3m1` и намеренно открытую гексагональную призму.
 */
export const MINERAL_PRESETS: readonly MineralPreset[] = [
  {
    id: 'halite',
    name: 'Галит (NaCl)',
    formula: 'NaCl · Fm-3m',
    description:
      'Кубооктаэдр: комбинация куба {100} и октаэдра {111} в высшем классе кубической сингонии m-3m.',
    cell: {
      a: 5.64,
      b: 5.64,
      c: 5.64,
      alpha: 90,
      beta: 90,
      gamma: 90,
    },
    symmetry: 'Fm-3m',
    forms: [
      {
        id: 'halite-100',
        hkl: [1, 0, 0],
        distance: 1.0,
        color: '#3b82f6',
        visible: true,
      },
      {
        id: 'halite-111',
        hkl: [1, 1, 1],
        distance: 1.2,
        color: '#f59e0b',
        visible: true,
      },
    ],
    defaultZones: [
      {
        id: 'halite-zone-110',
        uvw: [1, 1, 0],
        color: '#0ea5e9',
        visible: false,
      },
    ],
  },
  {
    id: 'tourmaline',
    name: 'Турмалин',
    formula: 'XY₃Z₆(BO₃)₃Si₆O₁₈(OH)₄ · R3m (3m1)',
    description:
      'Полярный класс 3m1: разные головки вдоль оси c и точная кратность {20-1} = 3 без ошибки старого 3dCrystal.',
    cell: {
      a: 15.951,
      b: 15.951,
      c: 7.24,
      alpha: 90,
      beta: 90,
      gamma: 120,
    },
    symmetry: 'R3m',
    setting: '3m1',
    forms: [
      {
        id: 'tourmaline-20-1',
        hkl: [2, 0, -1],
        distance: 1.0,
        color: '#10b981',
        visible: true,
      },
      {
        id: 'tourmaline-110',
        hkl: [1, 1, 0],
        distance: 1.0,
        color: '#6366f1',
        visible: true,
      },
      {
        id: 'tourmaline-001',
        hkl: [0, 0, 1],
        distance: 1.15,
        color: '#ec4899',
        visible: true,
      },
    ],
  },
  {
    id: 'corundum',
    name: 'Корунд (Al₂O₃)',
    formula: 'Al₂O₃ · R-3c (-3m1)',
    description:
      'Тригональный скаленоэдрический класс -3m1: комбинация пинакоида {0001}, ромбоэдра {10-14} и призмы {11-20}.',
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
      {
        id: 'corundum-001',
        hkl: [0, 0, 1],
        distance: 1.0,
        color: '#0ea5e9',
        visible: true,
      },
      {
        id: 'corundum-104',
        hkl: [1, 0, 4],
        distance: 1.0,
        color: '#ef4444',
        visible: true,
      },
      {
        id: 'corundum-110',
        hkl: [1, 1, 0],
        distance: 1.1,
        color: '#f59e0b',
        visible: true,
      },
    ],
  },
  {
    id: 'gypsum',
    name: 'Гипс (моноклинный)',
    formula: 'CaSO₄·2H₂O · C2/c (2/m)',
    description:
      'Моноклинная установка unique_b (β = 118.43°): наклон оси a относительно c и пинакоидально-призматический габитус.',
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
      {
        id: 'gypsum-010',
        hkl: [0, 1, 0],
        distance: 1.0,
        color: '#8b5cf6',
        visible: true,
      },
      {
        id: 'gypsum-110',
        hkl: [1, 1, 0],
        distance: 1.1,
        color: '#3b82f6',
        visible: true,
      },
      {
        id: 'gypsum--111',
        hkl: [-1, 1, 1],
        distance: 1.05,
        color: '#14b8a6',
        visible: true,
      },
    ],
  },
  {
    id: 'albite',
    name: 'Альбит (триклинный)',
    formula: 'NaAlSi₃O₈ · P-1 (-1)',
    description:
      'Триклинная пинакоидальная симметрия -1 с косоугольной ячейкой (α ≠ β ≠ γ ≠ 90°): каждая форма состоит из пары граней.',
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
      {
        id: 'albite-100',
        hkl: [1, 0, 0],
        distance: 1.0,
        color: '#3b82f6',
        visible: true,
      },
      {
        id: 'albite-010',
        hkl: [0, 1, 0],
        distance: 1.15,
        color: '#10b981',
        visible: true,
      },
      {
        id: 'albite-001',
        hkl: [0, 0, 1],
        distance: 0.9,
        color: '#f59e0b',
        visible: true,
      },
      {
        id: 'albite-110',
        hkl: [1, 1, 0],
        distance: 1.25,
        color: '#ec4899',
        visible: true,
      },
    ],
  },
  {
    id: 'beryl-open',
    name: 'Берилл (открытая призма)',
    formula: 'Be₃Al₂Si₆O₁₈ · P6/mmm',
    description:
      'Намеренно открытая гексагональная призма {10-10} для проверки диагностики и автодобавления пинакоида в 1 клик.',
    cell: {
      a: 9.21,
      b: 9.21,
      c: 9.19,
      alpha: 90,
      beta: 90,
      gamma: 120,
    },
    symmetry: 'P6/mmm',
    forms: [
      {
        id: 'beryl-100',
        hkl: [1, 0, 0],
        distance: 1.0,
        color: '#06b6d4',
        visible: true,
      },
    ],
  },
];