# MendeleevCrystal — Архитектура и контракты модулей (`ARCHITECTURE.md`)

## 1. Слои и правило зависимостей

Проект разделён на три рабочих слоя и отдельный контур эталонного оракула со строгой однонаправленной зависимостью:

```text
src/ui/  ──▶  src/viewer/  ──▶  src/core/  ◀──  src/core/__tests__/  ◀──  oracle/reference_cases.json
```

| Слой | Папка | Ответственность | Запрещённые зависимости |
| :--- | :--- | :--- | :--- |
| **Core** | `src/core/` | Чистая кристаллографическая математика, симметрия, геометрия Вульфа, расчёт проекций и диагностика | `react`, `three`, `window`, `document`, любые DOM/Web API |
| **Viewer** | `src/viewer/` | 3D-рендер (`CrystalCanvas.tsx` на Three.js) и векторная проекция (`StereoProjection.tsx` на SVG) | Дублирование расчётов матриц, симметрии, клиппинга и геометрии дуг |
| **UI** | `src/ui/` | Редактор ячейки и форм, пресеты минералов, парсер JCPDS/MINCRYST, экспорт PNG/SVG | Прямая работа с Three.js-сценой и математикой ядра |
| **Oracle** | `oracle/` | Генерация эталонных тестовых данных через Python (`pymatgen` + `scipy.spatial`) | Не входит в production-сборку `dist/` |

**Причина жёсткой изоляции `src/core/`:** в релизе v2.0 модуль `src/core/` будет портирован на Rust + WebAssembly без изменения кода `src/viewer/` и `src/ui/`.

---

## 2. Карта модулей `src/core/`

```text
src/core/
├── types.ts        # Общие сериализуемые типы и интерфейсы контракта Core ↔ UI/Viewer
├── lattice.ts      # Метрический тензор, M, M*, d_hkl, нормали, углы, редукция индексов
├── symmetry.ts     # 32 точечные группы (42 установки), орбиты {hkl}, ограничения ячейки
├── spaceGroups.ts  # Справочник 230 пространственных групп ITA и резолвер resolveSymmetry
├── wulff.ts        # Двухпроходное пересечение полупространств, полигоны CCW, метрика меша
├── projection.ts   # Полюсы (x, y), (rho, phi), спаривание ⊙, большие круги, элементы симметрии
├── crystal.ts      # Единый фасад buildCrystal и автоподбор закрывающих форм suggestClosingForms
├── index.ts        # Единая публичная точка входа (entry point для TypeDoc, Viewer и UI)
└── __tests__/      # 7 наборов автотестов Vitest, сверяющих ядро с oracle/reference_cases.json
```
### 2.2. Карта реализованных модулей `src/viewer/` и `src/ui/`

Оба верхних слоя соблюдают однонаправленный граф зависимостей `src/ui/ → src/viewer/ → src/core/` и не дублируют кристаллографическую математику ядра. Чистые хелперы вынесены отдельно от React-компонентов для прямого юнит-тестирования в Vitest.

#### Слой визуализации (`src/viewer/`)

```text
src/viewer/
├── types.ts                  # Контракты вьювера: состояние камеры, подсветки 3D↔2D, настройки проекции
├── wulffNet.ts               # Чистый генератор дуг меридианов и параллелей экваториальной сетки Вульфа
├── stereoHelpers.ts          # Чистые хелперы проекции: группировка полюсов (•/○/⊙), подписи (hkil), дуги поясов и следы m
├── crystalSceneGeometry.ts   # Чистые билдеры Three.js BufferGeometry граней, рёбер и кристаллографических осей (Z-up)
├── StereoProjection.tsx      # Интерактивный векторный SVG-компонент гномостереографической проекции
├── CrystalCanvas.tsx         # 3D-компонент на Three.js с TrackballControls, орто/перспективой и raycasting
├── index.ts                  # Публичный barrel-экспорт слоя src/viewer/
└── __tests__/                # Юнит-тесты чистых билдеров и проекционных хелперов (без jsdom/WebGL)
```

#### Слой пользовательского интерфейса (`src/ui/`)

```text
src/ui/
├── presets.ts                # 6 учебных пресетов минералов (Галит, Турмалин, Корунд, Гипс, Альбит, Берилл)
├── cellHelpers.ts            # Чистая логика ограничений сингоний, автофиксации и валидации параметров ячейки
├── mincrystParser.ts         # Парсер таблиц JCPDS/MINCRYST, сокращение (nh nk nl)→(hkl), расчёт D по БФДХ
├── exportUtils.ts            # Автономный клиентский экспорт: PNG (3D), SVG/2× PNG (2D) и сводный лист отчёта
├── CellSymmetryEditor.tsx    # Панель выбора сингонии, 32 точечных / 230 пространственных групп и параметров ячейки
├── FormsAndZonesPanel.tsx    # Управление простыми формами, ползунками D, диагностикой («Закрыть в 1 клик») и поясами
├── MincrystImportModal.tsx   # Модальное окно вставки таблиц JCPDS/MINCRYST с предпросмотром и выбором режима БФДХ
├── ExportToolbar.tsx         # Панель инструментов экспорта графики и отчётов
├── index.ts                  # Публичный barrel-экспорт слоя src/ui/
└── __tests__/                # Юнит-тесты ограничений ячейки, пресетов, парсера MINCRYST и утилит экспорта
```

---

## 3. Контракты данных `Core ↔ Viewer / UI` (`src/core/types.ts`)

Все типы на границе `src/core/` — строго JSON-сериализуемые неизменяемые структуры (`readonly`, без классов с методами, мутабельных ссылок и объектов `THREE.Vector3`).

### Базовая кристаллография и симметрия

```ts
export type Vec3 = readonly [number, number, number];
export type Mat3 = readonly [
  readonly [number, number, number],
  readonly [number, number, number],
  readonly [number, number, number],
];
export type MillerIndices = readonly [number, number, number];
export type BravaisMillerIndices = readonly [number, number, number, number];

export interface UnitCellParams {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly alpha: number;
  readonly beta: number;
  readonly gamma: number;
}

export interface LatticeData {
  readonly params: UnitCellParams;
  readonly volume: number;
  readonly metricTensor: Mat3;
  readonly reciprocalMetricTensor: Mat3;
  readonly directMatrix: Mat3;
  readonly reciprocalMatrix: Mat3;
}

export interface PlaneGeometry {
  readonly hkl: MillerIndices;
  readonly primitiveHkl: MillerIndices;
  readonly reciprocalVector: Vec3;
  readonly dSpacing: number;
  readonly normal: Vec3;
}

export interface SpaceGroupEntry {
  readonly number: number;
  readonly symbol: string;
  readonly pointGroup: PointGroupSymbol;
  readonly setting: SymmetrySetting;
  readonly system: CrystalSystem;
}

export interface ResolvedSymmetry {
  readonly input: string;
  readonly source: 'point-group' | 'space-group';
  readonly spaceGroup?: SpaceGroupEntry;
  readonly pointGroup: PointGroupData;
}
```

### Контракт конструкции Вульфа и гномостереографической проекции

```ts
export interface SimpleFormInput {
  readonly id: string;
  readonly hkl: MillerIndices;
  readonly distance: number;
  readonly color: string;
  readonly visible: boolean;
}

export interface CrystalFace {
  readonly faceIndex: number;
  readonly formId: string;
  readonly hkl: MillerIndices;
  readonly normal: Vec3;
  readonly distance: number;
  readonly color: string;
  readonly vertexIndices: readonly number[];
  readonly area: number;
  readonly centroid: Vec3;
}

export interface CrystalMesh {
  readonly vertices: readonly Vec3[];
  readonly faces: readonly CrystalFace[];
  readonly edges: readonly (readonly [number, number])[];
  readonly isClosed: boolean;
  readonly volume: number | null;
  readonly surfaceArea: number | null;
  readonly boundingRadius: number;
  readonly degenerateFormIds: readonly string[];
  readonly openDirections: readonly Vec3[];
}

export interface StereoPole {
  readonly poleIndex: number;
  readonly formId: string;
  readonly hkl: MillerIndices;
  readonly normal: Vec3;
  readonly color: string;
  readonly x: number;
  readonly y: number;
  readonly rho: number;
  readonly phi: number;
  readonly hemisphere: StereoHemisphere;
  readonly displaySymbol: StereoDisplaySymbol;
  readonly pairedPoleIndex: number | null;
  readonly isPresentOnMesh: boolean;
  readonly faceIndex: number | null;
  readonly faceArea: number;
}

export type GreatCircleTrace =
  | { readonly kind: 'circle'; readonly cx: 0; readonly cy: 0; readonly radius: 1 }
  | {
      readonly kind: 'diameter';
      readonly start: readonly [number, number];
      readonly end: readonly [number, number];
    }
  | {
      readonly kind: 'arc';
      readonly cx: number;
      readonly cy: number;
      readonly radius: number;
      readonly start: readonly [number, number];
      readonly end: readonly [number, number];
      readonly midpoint: readonly [number, number];
      readonly largeArcFlag: 0;
      readonly sweepFlag: 0 | 1;
    };

export interface StereoProjectionData {
  readonly poles: readonly StereoPole[];
  readonly mirrorPlanes: readonly MirrorPlaneProjection[];
  readonly rotationAxes: readonly SymmetryAxisProjection[];
}
```

### Единый фасад верхнего уровня (`buildCrystal`)

```ts
export interface CrystalInput {
  readonly cell: UnitCellParams;
  readonly symmetry: string | number;
  readonly setting?: SymmetrySetting;
  readonly forms: readonly SimpleFormInput[];
}

export interface CrystalDiagnostics {
  readonly isClosed: boolean;
  readonly cellWarnings: readonly string[];
  readonly degenerateFormIds: readonly string[];
  readonly suggestedClosingForms: readonly MillerIndices[];
  readonly warnings: readonly string[];
}

export interface CrystalOutput {
  readonly lattice: LatticeData;
  readonly symmetry: ResolvedSymmetry;
  readonly mesh: CrystalMesh;
  readonly projection: StereoProjectionData;
  readonly diagnostics: CrystalDiagnostics;
}
```

---

## 4. Конвейер верификации и документации

- **Независимый оракул (`oracle/generate_refs.py` + `oracle/geometry_cases.py`, `schemaVersion = 3`):** запускается вручную при расширении математического ядра. Использует `pymatgen` для верификации метрики решётки, всех 32 точечных групп (42 установок) и 230 пространственных групп ITA, а также `scipy.spatial` (`HalfspaceIntersection` + `ConvexHull`) для независимой геометрической проверки полиэдров Вульфа и координат стереопроекции на 6 эталонных кристаллах. Итоговый `oracle/reference_cases.json` коммитится в репозиторий, чтобы CI не требовал установки Python.
- **Автотесты (`npm test`):** Vitest запускает 7 тестовых модулей (`lattice`, `symmetry`, `spaceGroups`, `wulff`, `projection`, `crystal`, `oracleGeometry`), проверяя совпадение с оракулом с допуском `1e-5` (и точное совпадение целочисленных орбит, таблицы 230 групп и инварианта Эйлера $V - E + F = 2$).
- **API-документация (`npm run docs`):** TypeDoc читает `src/core/index.ts` (через `typedoc.json`) и собирает HTML-справочник в `dist/docs`, который публикуется на GitHub Pages вместе с приложением.