/** Трёхмерный вектор в декартовых или дробных кристаллографических координатах. */
export type Vec3 = readonly [number, number, number];

/** Матрица размера 3×3 в строковом представлении (`mat[row][col]`). */
export type Mat3 = readonly [
  readonly [number, number, number],
  readonly [number, number, number],
  readonly [number, number, number],
];

/** Целочисленные индексы Миллера `(h, k, l)`. */
export type MillerIndices = readonly [number, number, number];

/** Четырёхиндексный символ Бравэ — Миллера `(h, k, i, l)`, где `i = -(h + k)`. */
export type BravaisMillerIndices = readonly [number, number, number, number];

/** Параметры элементарной ячейки кристалла (длины рёбер в Å, углы в градусах). */
export interface UnitCellParams {
  /** Длина базисного вектора `a` в ангстремах (`a > 0`). */
  readonly a: number;
  /** Длина базисного вектора `b` в ангстремах (`b > 0`). */
  readonly b: number;
  /** Длина базисного вектора `c` в ангстремах (`c > 0`). */
  readonly c: number;
  /** Угол `alpha` между векторами `b` и `c` в градусах (`0 < alpha < 180`). */
  readonly alpha: number;
  /** Угол `beta` между векторами `a` и `c` в градусах (`0 < beta < 180`). */
  readonly beta: number;
  /** Угол `gamma` между векторами `a` и `b` в градусах (`0 < gamma < 180`). */
  readonly gamma: number;
}

/** Предвычисленные метрические тензоры, матрицы ортогонализации и объём ячейки. */
export interface LatticeData {
  /** Исходные параметры элементарной ячейки. */
  readonly params: UnitCellParams;
  /** Объём элементарной ячейки `V` в кубических ангстремах (Å³). */
  readonly volume: number;
  /** Метрический тензор прямой решётки `G` (`Mᵀ · M`). */
  readonly metricTensor: Mat3;
  /** Метрический тензор обратной решётки `G* = G⁻¹` (без множителя `2π`). */
  readonly reciprocalMetricTensor: Mat3;
  /** Матрица прямой решётки `M = [a, b, c]` (базисные векторы в столбцах). */
  readonly directMatrix: Mat3;
  /** Матрица обратной решётки `M* = (M⁻¹)ᵀ` (базисные векторы в столбцах, без `2π`). */
  readonly reciprocalMatrix: Mat3;
}

/** Рассчитанные кристаллографические и геометрические характеристики плоскости `(hkl)`. */
export interface PlaneGeometry {
  /** Исходные целочисленные индексы Миллера `(h, k, l)`. */
  readonly hkl: MillerIndices;
  /** Приведённые взаимно простые индексы Миллера `(h/g, k/g, l/g)`. */
  readonly primitiveHkl: MillerIndices;
  /** Вектор обратной решётки `g_hkl = M* · h` в обратных ангстремах (Å⁻¹). */
  readonly reciprocalVector: Vec3;
  /** Межплоскостное расстояние `d_hkl = 1 / ||g_hkl||` в ангстремах (Å). */
  readonly dSpacing: number;
  /** Единичная внешняя нормаль `n_hkl` к грани в декартовых координатах. */
  readonly normal: Vec3;
}

/** Кристаллографическая сингония (система). */
export type CrystalSystem =
  | 'triclinic'
  | 'monoclinic'
  | 'orthorhombic'
  | 'tetragonal'
  | 'trigonal'
  | 'hexagonal'
  | 'cubic';

/** Канонический символ одной из 32 кристаллографических точечных групп по Герману — Могену. */
export type PointGroupSymbol =
  | '1'
  | '-1'
  | '2'
  | 'm'
  | '2/m'
  | '222'
  | 'mm2'
  | 'mmm'
  | '4'
  | '-4'
  | '4/m'
  | '422'
  | '4mm'
  | '-42m'
  | '4/mmm'
  | '3'
  | '-3'
  | '32'
  | '3m'
  | '-3m'
  | '6'
  | '-6'
  | '6/m'
  | '622'
  | '6mm'
  | '-6m2'
  | '6/mmm'
  | '23'
  | 'm-3'
  | '432'
  | '-43m'
  | 'm-3m';

/** Кристаллографическая установка (ориентация элементов симметрии относительно осей решётки). */
export type SymmetrySetting =
  | 'standard'
  | 'unique_b'
  | 'unique_c'
  | 'mm2'
  | 'm2m'
  | '2mm'
  | '-42m'
  | '-4m2'
  | '321'
  | '312'
  | '3m1'
  | '31m'
  | '-3m1'
  | '-31m'
  | '-6m2'
  | '-62m';

/** Операция точечной симметрии в базисах прямой и обратной решётки. */
export interface SymmetryOperation {
  /** Целочисленная матрица `R` преобразования дробных координат прямой решётки (`x' = R · x`). */
  readonly directMatrix: Mat3;
  /** Целочисленная матрица `(R⁻¹)ᵀ` преобразования индексов Миллера (`h' = (R⁻¹)ᵀ · h`). */
  readonly millerMatrix: Mat3;
  /** Определитель матрицы операции (`+1` — собственное вращение, `-1` — несобственное). */
  readonly det: 1 | -1;
  /** Порядок элемента симметрии (`R^order = I`). */
  readonly order: 1 | 2 | 3 | 4 | 6;
}

/** Полное описание точечной кристаллографической группы в выбранной установке. */
export interface PointGroupData {
  /** Канонический символ точечной группы по Герману — Могену. */
  readonly symbol: PointGroupSymbol;
  /** Активная кристаллографическая установка группы. */
  readonly setting: SymmetrySetting;
  /** Кристаллографическая сингония. */
  readonly system: CrystalSystem;
  /** Обозначение точечной группы по Шёнфлису (например, `C3v`, `D3d`, `Oh`). */
  readonly schoenflies: string;
  /** Лауэвский класс (центросимметричная надгруппа данной точечной группы). */
  readonly laueClass: PointGroupSymbol;
  /** Порядок точечной группы (число операций симметрии). */
  readonly order: number;
  /** Признак наличия центра инверсии (`-1`). */
  readonly isCentrosymmetric: boolean;
  /** Признак полярности группы (наличие инвариантного полярного направления). */
  readonly isPolar: boolean;
  /** Полный список операций симметрии группы (начиная с тождественной `I`). */
  readonly operations: readonly SymmetryOperation[];
}

/** Справочная запись одной из 230 пространственных групп по таблицам ITA. */
export interface SpaceGroupEntry {
  /** Номер пространственной группы по International Tables for Crystallography (`1..230`). */
  readonly number: number;
  /** Стандартный символ пространственной группы по Герману — Могену (например, `R-3c`, `Cccm`). */
  readonly symbol: string;
  /** Соответствующая каноническая точечная группа (`PointGroupSymbol`). */
  readonly pointGroup: PointGroupSymbol;
  /** Кристаллографическая установка точечной группы для данной пространственной группы. */
  readonly setting: SymmetrySetting;
  /** Кристаллографическая сингония. */
  readonly system: CrystalSystem;
}

/** Результат распознавания входного обозначения точечной или пространственной группы. */
export interface ResolvedSymmetry {
  /** Исходная строка запроса (символ или номер группы). */
  readonly input: string;
  /** Источник распознавания (`'point-group'` или `'space-group'`). */
  readonly source: 'point-group' | 'space-group';
  /** Метаданные пространственной группы (заполнены при `source === 'space-group'`). */
  readonly spaceGroup?: SpaceGroupEntry;
  /** Развёрнутые данные соответствующей точечной группы с матрицами операций. */
  readonly pointGroup: PointGroupData;
}

/** Симметрийные ограничения на линейные и угловые параметры элементарной ячейки. */
export interface CellConstraints {
  /** Кристаллографическая сингония. */
  readonly system: CrystalSystem;
  /** Активная кристаллографическая установка. */
  readonly setting: SymmetrySetting;
  /** Группы попарно равных рёбер ячейки (например, `[['a', 'b']]` или `[['a', 'b', 'c']]`). */
  readonly equalLengths: readonly (readonly ('a' | 'b' | 'c')[])[];
  /** Фиксированные по симметрии углы ячейки в градусах (например, `{ alpha: 90, beta: 90, gamma: 120 }`). */
  readonly fixedAngles: Readonly<Partial<Record<'alpha' | 'beta' | 'gamma', number>>>;
}

/** Входное описание простой кристаллографической формы `{hkl}` для конструкции Вульфа. */
export interface SimpleFormInput {
  /** Уникальный непустой идентификатор простой формы. */
  readonly id: string;
  /** Целочисленные индексы Миллера базовой грани формы `(h, k, l)`. */
  readonly hkl: MillerIndices;
  /** Центральное расстояние `D > 0` от начала координат до плоскостей граней формы. */
  readonly distance: number;
  /** Цвет граней простой формы (CSS/HEX-строка). */
  readonly color: string;
  /** Признак активности формы (при `false` форма исключается из усечения многогранника). */
  readonly visible: boolean;
}

/** Ориентированное полупространство `n · x <= D`, порождённое одной гранью простой формы. */
export interface HalfSpacePlane {
  /** Идентификатор исходной простой формы `SimpleFormInput.id`. */
  readonly formId: string;
  /** Приведённые целочисленные индексы Миллера конкретной грани `(h, k, l)`. */
  readonly hkl: MillerIndices;
  /** Единичная внешняя нормаль `n` к плоскости грани в декартовых координатах. */
  readonly normal: Vec3;
  /** Центральное расстояние `D > 0` от начала координат до плоскости грани (`n · x = D`). */
  readonly distance: number;
  /** Цвет грани, унаследованный от простой формы. */
  readonly color: string;
}

/** Выпуклая полигональная грань итогового многогранника кристалла (полиэдра Вульфа). */
export interface CrystalFace {
  /** Порядковый индекс грани в массиве `CrystalMesh.faces` (`0 .. faces.length - 1`). */
  readonly faceIndex: number;
  /** Идентификатор простой формы, породившей данную грань. */
  readonly formId: string;
  /** Целочисленные индексы Миллера данной грани `(h, k, l)`. */
  readonly hkl: MillerIndices;
  /** Единичная внешняя нормаль `n` грани в декартовых координатах. */
  readonly normal: Vec3;
  /** Центральное расстояние `D > 0` от начала координат до плоскости грани. */
  readonly distance: number;
  /** Цвет грани для 3D-сцены и легенды. */
  readonly color: string;
  /** Индексы вершин из `CrystalMesh.vertices` строго против часовой стрелки (CCW) при взгляде снаружи (вдоль `+n`). */
  readonly vertexIndices: readonly number[];
  /** Точная геометрическая площадь полигона грани `A_f > 0`. */
  readonly area: number;
  /** Взвешенный по площадям треугольников геометрический центроид грани в декартовых координатах. */
  readonly centroid: Vec3;
}

/** Выпуклый многогранник кристалла (конструкция Вульфа) с метрикой и диагностикой замкнутости. */
export interface CrystalMesh {
  /** Уникальные декартовы вершины полиэдра (без сиротских вершин отброшенного куба). */
  readonly vertices: readonly Vec3[];
  /** Грани кристалла с индексами вершин в обходе CCW снаружи. */
  readonly faces: readonly CrystalFace[];
  /** Отсортированные уникальные рёбра `[v0, v1]`, где `v0 < v1`. */
  readonly edges: readonly (readonly [number, number])[];
  /** Признак замкнутости многогранника (`false` для открытых форм и пустого входа). */
  readonly isClosed: boolean;
  /** Точный объём замкнутого многогранника (для `isClosed === false` равен `null`). */
  readonly volume: number | null;
  /** Полная площадь поверхности замкнутого многогранника (для `isClosed === false` равна `null`). */
  readonly surfaceArea: number | null;
  /** Радиус описанной сферы `max ||v||` вокруг `(0, 0, 0)` (`0` для пустого меша). */
  readonly boundingRadius: number;
  /** Идентификаторы `formId` входных форм (в порядке первого появления), у которых в `faces` не осталось ни одной грани. */
  readonly degenerateFormIds: readonly string[];
  /** Внешние нормали выживших граней стартового куба при `isClosed === false` (при `isClosed === true` или пустом входе — `[]`). */
  readonly openDirections: readonly Vec3[];
}

/** Полусфера сферы проекций для полюса грани (`'upper'`, `'lower'` или `'equator'`). */
export type StereoHemisphere = 'upper' | 'lower' | 'equator';

/** Графический символ отображения полюса на стереограмме (`'both'` для совпавшей пары `⊙`). */
export type StereoDisplaySymbol = 'upper' | 'lower' | 'equator' | 'both';

/** Сферические и 2D-координаты точки на единичном круге гномостереографической проекции. */
export interface ProjectedPoint {
  /** Горизонтальная 2D-координата на единичном круге (вправо вдоль декартовой оси `+Y`). */
  readonly x: number;
  /** Вертикальная 2D-координата на единичном круге (вниз вдоль декартовой оси `+X`). */
  readonly y: number;
  /** Полярное расстояние `rho` от оси `+Z` в градусах на отрезке `[0, 180]`. */
  readonly rho: number;
  /** Азимутальный угол `phi` в градусах в полуинтервале `[0, 360)` от `+Y` по часовой стрелке к `+X`. */
  readonly phi: number;
  /** Принадлежность полюса верхней полусфере, нижней полусфере или экватору. */
  readonly hemisphere: StereoHemisphere;
}

/** Полюс кристаллографической грани `(hkl)` на гномостереографической проекции. */
export interface StereoPole {
  /** Порядковый индекс полюса в массиве `StereoProjectionData.poles`. */
  readonly poleIndex: number;
  /** Идентификатор исходной простой формы `SimpleFormInput.id`. */
  readonly formId: string;
  /** Целочисленные индексы Миллера данной грани `(h, k, l)`. */
  readonly hkl: MillerIndices;
  /** Единичная внешняя нормаль к грани в декартовых координатах. */
  readonly normal: Vec3;
  /** Цвет полюса, унаследованный от простой формы. */
  readonly color: string;
  /** Горизонтальная координата на единичном круге (`x` вправо вдоль `+Y`). */
  readonly x: number;
  /** Вертикальная координата на единичном круге (`y` вниз вдоль `+X`). */
  readonly y: number;
  /** Полярное расстояние `rho` в градусах (`[0, 180]`). */
  readonly rho: number;
  /** Азимут `phi` в градусах (`[0, 360)`) от `+Y` по часовой стрелке к `+X`. */
  readonly phi: number;
  /** Исходная полусфера полюса (`'upper'`, `'lower'` или `'equator'`). */
  readonly hemisphere: StereoHemisphere;
  /** Символ отрисовки полюса (`'both'` для `⊙` при совпадении верхнего и нижнего полюсов). */
  readonly displaySymbol: StereoDisplaySymbol;
  /** Индекс парного полюса противоположной полусферы с теми же `(x, y)` (`null`, если пары нет). */
  readonly pairedPoleIndex: number | null;
  /** Признак физического присутствия грани на построенном 3D-многограннике. */
  readonly isPresentOnMesh: boolean;
  /** Индекс соответствующей грани в `CrystalMesh.faces` (`null`, если меш не передан или грань поглощена). */
  readonly faceIndex: number | null;
  /** Площадь соответствующей грани на многограннике (`0`, если грань поглощена или меш не передан). */
  readonly faceArea: number;
}

/** Геометрический след большого круга (плоскости симметрии `m` или пояса `[uvw]`) для отрисовки в SVG. */
export type GreatCircleTrace =
  | {
      /** Горизонтальная плоскость `Z = 0` (совпадает с внешней окружностью проекций радиуса `1`). */
      readonly kind: 'circle';
      readonly cx: 0;
      readonly cy: 0;
      readonly radius: 1;
    }
  | {
      /** Вертикальная плоскость, проходящая через ось `Z` (прямой диаметр единичного круга). */
      readonly kind: 'diameter';
      readonly start: readonly [number, number];
      readonly end: readonly [number, number];
    }
  | {
      /** Наклонная плоскость (круговая дуга большого круга на верхней полусфере). */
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

/** Проекция плоскости зеркальной симметрии `m` на стереограмму. */
export interface MirrorPlaneProjection {
  /** Канонизированная единичная декартова нормаль плоскости симметрии. */
  readonly normal: Vec3;
  /** Геометрический след плоскости на единичном круге проекций. */
  readonly trace: GreatCircleTrace;
}

/** Выход собственной или инверсионной оси симметрии на гномостереографической проекции. */
export interface SymmetryAxisProjection {
  /** Кристаллографический порядок оси (`2`, `3`, `4` или `6`). */
  readonly order: 2 | 3 | 4 | 6;
  /** Признак инверсионной оси (`true` для `-3`, `-4`, `-6`; `false` для собственных осей). */
  readonly isRotoinversion: boolean;
  /** Канонизированный единичный декартов вектор направления оси (в верхней полусфере или на полуэкваторе). */
  readonly direction: Vec3;
  /** Горизонтальная 2D-координата выхода оси на единичном круге. */
  readonly x: number;
  /** Вертикальная 2D-координата выхода оси на единичном круге. */
  readonly y: number;
  /** Признак горизонтальной оси (при `true` ось выходит на экваторе в двух точках `(x, y)` и `(-x, -y)`). */
  readonly isEquatorial: boolean;
}

/** Полный набор данных гномостереографической проекции кристалла и элементов его точечной симметрии. */
export interface StereoProjectionData {
  /** Полюсы всех граней простых форм с углами, координатами и связью с 3D-мешем. */
  readonly poles: readonly StereoPole[];
  /** Следы всех плоскостей зеркальной симметрии `m` точечной группы. */
  readonly mirrorPlanes: readonly MirrorPlaneProjection[];
  /** Выходы всех уникальных осей вращения и инверсионных осей точечной группы. */
  readonly rotationAxes: readonly SymmetryAxisProjection[];
}

/** Входные данные верхнего уровня для полного расчёта морфологии и проекции кристалла. */
export interface CrystalInput {
  /** Линейные (в Å) и угловые (в градусах) параметры элементарной ячейки. */
  readonly cell: UnitCellParams;
  /** Обозначение точечной или пространственной группы (символ Германа — Могена или номер ITA `1..230`). */
  readonly symmetry: string | number;
  /** Опциональная кристаллографическая установка (например, `'3m1'`/`'31m'`, `'unique_b'`/`'unique_c'`). */
  readonly setting?: SymmetrySetting;
  /** Упорядоченный список простых кристаллографических форм `{hkl}`. */
  readonly forms: readonly SimpleFormInput[];
}

/** Сводная диагностика корректности ячейки, замкнутости многогранника и поглощения простых форм. */
export interface CrystalDiagnostics {
  /** Признак замкнутости построенного 3D-многогранника (`false` для открытых комбинаций и при отсутствии видимых форм). */
  readonly isClosed: boolean;
  /** Предупреждения о несоответствии параметров ячейки ограничениям сингонии (не блокируют расчёт). */
  readonly cellWarnings: readonly string[];
  /** Идентификаторы видимых форм (`visible: true`), полностью поглощённых другими гранями. */
  readonly degenerateFormIds: readonly string[];
  /** Минимальный набор простых форм `{hkl}`, добавление которых замыкает открытый кристалл (`[]`, если кристалл замкнут или нет видимых форм). */
  readonly suggestedClosingForms: readonly MillerIndices[];
  /** Сводный список человекочитаемых диагностических предупреждений на русском языке для интерфейса. */
  readonly warnings: readonly string[];
}

/** Полный сериализуемый результат работы математического ядра MendeleevCrystal. */
export interface CrystalOutput {
  /** Метрический тензор и матрицы прямой (`M`) и обратной (`M*`) решёток. */
  readonly lattice: LatticeData;
  /** Результат распознавания точечной или пространственной группы симметрии. */
  readonly symmetry: ResolvedSymmetry;
  /** Выпуклый 3D-многогранник Вульфа с вершинами, гранями CCW, рёбрами и объёмом. */
  readonly mesh: CrystalMesh;
  /** Данные гномостереографической 2D-проекции полюсов граней и элементов симметрии. */
  readonly projection: StereoProjectionData;
  /** Диагностические флаги, рекомендации закрывающих форм и список предупреждений. */
  readonly diagnostics: CrystalDiagnostics;
}