```markdown
# MendeleevCrystal — Архитектура и контракты модулей (`ARCHITECTURE.md`)

## 1. Слои и правило зависимостей

Проект разделён на три слоя со строгой однонаправленной зависимостью:

```text
src/ui/  ──▶  src/viewer/  ──▶  src/core/  ◀──  src/core/__tests__/ ◀── oracle/reference_cases.json
СлойПапкаОтветственностьЗапрещённые зависимостиCoresrc/core/Чистая кристаллографическая математика, симметрия, геометрия Вульфа, расчёт проекцийreact, three, window, document, любые DOM/Web APIViewersrc/viewer/3D-рендер (CrystalCanvas.tsx на Three.js) и векторная проекция (StereoProjection.tsx на SVG)Дублирование расчётов матриц, симметрии и клиппингаUIsrc/ui/Редактор ячейки и форм, пресеты минералов, парсер JCPDS/MINCRYST, экспорт PNG/SVGПрямая работа с Three.js-сценой и математикой ядраOracleoracle/Генерация эталонных тестовых данных через Python (pymatgen)Не входит в production-сборку dist/Причина жёсткой изоляции src/core/: в релизе v2.0 модуль src/core/ будет портирован на Rust + WebAssembly без изменения кода src/viewer/ и src/ui/.2. Карта модулей src/core/Plaintextsrc/core/
├── types.ts        # Общие сериализуемые типы и интерфейсы контракта Core ↔ UI/Viewer
├── lattice.ts      # Метрический тензор, M, M*, d_hkl, нормали, углы, редукция индексов
├── symmetry.ts     # 32 точечные группы, установки, 230 пространственных групп (Этап 1.2)
├── wulff.ts        # Пересечение полупространств, полигоны, диагностика (Этап 2)
├── projection.ts   # Координаты (x, y), (rho, phi), полусферы, элементы симметрии (Этап 2)
├── index.ts        # Единая публичная точка входа (entry point для TypeDoc и UI)
└── __tests__/      # Автотесты Vitest, сверяющие ядро с oracle/reference_cases.json
3. Базовые контракты данных (src/core/types.ts)Все типы на границе src/core/ — строго JSON-сериализуемые структуры (никаких классов с методами, мутабельных ссылок или объектов THREE.Vector3).TypeScript/** Трёхмерный вектор (декартовы или дробные координаты). */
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
Контракт верхнего уровня CrystalInput → CrystalOutput (расширяется на Этапах 1.2–2)Вход CrystalInput: cell: UnitCellParams, group: string (точечная или пространственная), setting?: SymmetrySetting, forms: SimpleFormInput[] (id, hkl, distance, color, visible).Выход CrystalOutput: lattice: LatticeData, resolvedPointGroup, mesh (вершины, нормали, полигоны с formId и hkl, рёбра), poles (координаты проекции x, y, rho, phi, hemisphere, formId, hkl), diagnostics (isClosed, degenerateFormIds, предупреждения).4. Конвейер верификации и документацииОракул (oracle/generate_refs.py): запускается вручную при добавлении нового математического модуля. Использует pymatgen для генерации эталонного oracle/reference_cases.json (коммитится в репозиторий, чтобы CI не требовал установки Python).Тесты (npm test): Vitest загружает oracle/reference_cases.json и проверяет src/core/ с допуском 1e-5.API-документация (npm run docs): TypeDoc читает src/core/index.ts (через typedoc.json) и собирает HTML-справочник в dist/docs, который публикуется на GitHub Pages вместе с приложением.
---