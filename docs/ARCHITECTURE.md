# MendeleevCrystal — Архитектура и контракты модулей (`ARCHITECTURE.md`)

## 1. Слои и правило зависимостей

Проект разделён на три рабочих слоя и отдельный контур эталонного оракула со строгой однонаправленной зависимостью:

```text
src/ui/  ──▶  src/viewer/  ──▶  src/core/  ◀──  src/core/__tests__/  ◀──  oracle/reference_cases.json
```

| Слой | Папка | Ответственность | Запрещённые зависимости |
| :--- | :--- | :--- | :--- |
| **Core** | `src/core/` | Чистая кристаллографическая математика, симметрия, геометрия Вульфа, расчёт проекций | `react`, `three`, `window`, `document`, любые DOM/Web API |
| **Viewer** | `src/viewer/` | 3D-рендер (`CrystalCanvas.tsx` на Three.js) и векторная проекция (`StereoProjection.tsx` на SVG) | Дублирование расчётов матриц, симметрии и клиппинга |
| **UI** | `src/ui/` | Редактор ячейки и форм, пресеты минералов, парсер JCPDS/MINCRYST, экспорт PNG/SVG | Прямая работа с Three.js-сценой и математикой ядра |
| **Oracle** | `oracle/` | Генерация эталонных тестовых данных через Python (`pymatgen`) | Не входит в production-сборку `dist/` |

**Причина жёсткой изоляции `src/core/`:** в релизе v2.0 модуль `src/core/` будет портирован на Rust + WebAssembly без изменения кода `src/viewer/` и `src/ui/`.

---

## 2. Карта модулей `src/core/`

```text
src/core/
├── types.ts        # Общие сериализуемые типы и интерфейсы контракта Core ↔ UI/Viewer
├── lattice.ts      # Метрический тензор, M, M*, d_hkl, нормали, углы, редукция индексов
├── symmetry.ts     # 32 точечные группы (42 установки), орбиты {hkl}, ограничения ячейки (Этап 1.2)
├── spaceGroups.ts  # Справочник 230 пространственных групп ITA и резолвер resolveSymmetry (Этап 1.2б)
├── wulff.ts        # Пересечение полупространств, полигоны, диагностика (Этап 2)
├── projection.ts   # Координаты (x, y), (rho, phi), полусферы, элементы симметрии (Этап 2)
├── index.ts        # Единая публичная точка входа (entry point для TypeDoc и UI)
└── __tests__/      # Автотесты Vitest, сверяющие ядро с oracle/reference_cases.json
```

---

## 3. Базовые контракты данных (`src/core/types.ts`)

Все типы на границе `src/core/` — строго JSON-сериализуемые неизменяемые структуры (никаких классов с методами, мутабельных ссылок или объектов `THREE.Vector3`).

```ts
/** Трёхмерный вектор (декартовы или дробные координаты). */
export type Vec3 = readonly [number, number, number];

/** Матрица 3×3 в строковом представлении (mat[row][col]). */
export type Mat3 = readonly [
  readonly [number, number, number],
  readonly [number, number, number],
  readonly [number, number, number],
];

/** Целочисленные индексы Миллера (h, k, l). */
export type MillerIndices = readonly [number, number, number];

/** Четырёхиндексный символ Бравэ — Миллера (h, k, i, l), где i = -(h + k). */
export type BravaisMillerIndices = readonly [number, number, number, number];

/** Параметры элементарной ячейки (длины в Å, углы в градусах). */
export interface UnitCellParams {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly alpha: number;
  readonly beta: number;
  readonly gamma: number;
}

/** Предвычисленные матрицы и метрика элементарной ячейки. */
export interface LatticeData {
  readonly params: UnitCellParams;
  /** Объём элементарной ячейки V (Å³). */
  readonly volume: number;
  /** Прямой метрический тензор G. */
  readonly metricTensor: Mat3;
  /** Обратный метрический тензор G* = G⁻¹. */
  readonly reciprocalMetricTensor: Mat3;
  /** Матрица прямой решётки M = [a, b, c] (векторы в столбцах). */
  readonly directMatrix: Mat3;
  /** Матрица обратной решётки M* = (M⁻¹)ᵀ (без 2π, векторы в столбцах). */
  readonly reciprocalMatrix: Mat3;
}

/** Рассчитанные кристаллографические характеристики плоскости (hkl). */
export interface PlaneGeometry {
  readonly hkl: MillerIndices;
  readonly primitiveHkl: MillerIndices;
  /** Вектор обратной решётки g_hkl = M* · h (Å⁻¹). */
  readonly reciprocalVector: Vec3;
  /** Межплоскостное расстояние d_hkl (Å). */
  readonly dSpacing: number;
  /** Единичная внешняя нормаль n_hkl в декартовых координатах. */
  readonly normal: Vec3;
}

/** Справочная запись одной из 230 пространственных групп по таблицам ITA. */
export interface SpaceGroupEntry {
  readonly number: number;
  readonly symbol: string;
  readonly pointGroup: PointGroupSymbol;
  readonly setting: SymmetrySetting;
  readonly system: CrystalSystem;
}

/** Результат распознавания точечной или пространственной группы (resolveSymmetry). */
export interface ResolvedSymmetry {
  readonly input: string;
  readonly source: 'point-group' | 'space-group';
  readonly spaceGroup?: SpaceGroupEntry;
  readonly pointGroup: PointGroupData;
}
```

### Контракт верхнего уровня `CrystalInput → CrystalOutput` (расширяется на Этапе 2)

- **Вход `CrystalInput`:** `cell: UnitCellParams`, `group: string | number` (точечная или пространственная группа), `setting?: SymmetrySetting`, `forms: SimpleFormInput[]` (`id`, `hkl`, `distance`, `color`, `visible`).
- **Выход `CrystalOutput`:** `lattice: LatticeData`, `resolvedSymmetry: ResolvedSymmetry`, `mesh` (вершины, нормали, полигоны с `formId` и `hkl`, рёбра), `poles` (координаты проекции `x`, `y`, `rho`, `phi`, `hemisphere`, `formId`, `hkl`), `diagnostics` (`isClosed`, `degenerateFormIds`, предупреждения).

---

## 4. Конвейер верификации и документации

- **Оракул (`oracle/generate_refs.py`):** запускается вручную при добавлении нового математического модуля. Использует `pymatgen` для генерации эталонного `oracle/reference_cases.json` (коммитится в репозиторий, чтобы CI не требовал установки Python).
- **Тесты (`npm test`):** Vitest загружает `oracle/reference_cases.json` и проверяет модули `src/core/` с допуском `1e-5` (и точным совпадением целочисленных орбит и таблиц симметрии).
- **API-документация (`npm run docs`):** TypeDoc читает `src/core/index.ts` (через `typedoc.json`) и собирает HTML-справочник в `dist/docs`, который публикуется на GitHub Pages вместе с приложением.