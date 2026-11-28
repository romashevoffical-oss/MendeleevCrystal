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