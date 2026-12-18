import type { MillerIndices } from '../core/index';
import type { NegativeIndexStyle } from './millerFormat';

/** Режим проекции виртуальной 3D-камеры для сцены кристалла. */
export type CameraProjectionMode = 'orthographic' | 'perspective';

/** Предустановленный ракурс камеры относительно кристаллографических/декартовых осей. */
export type CameraPresetView = 'isometric' | 'top-z' | 'front-x' | 'side-y';

/** Описание пользовательского кристаллографического пояса `[uvw]` для наложения на стереограмму. */
export interface ZoneOverlayItem {
  /** Уникальный идентификатор пояса в списке оверлеев. */
  readonly id: string;
  /** Целочисленные индексы оси пояса `[u, v, w]`. */
  readonly uvw: MillerIndices;
  /** Цвет дуги большого круга пояса (CSS/HEX-строка). */
  readonly color: string;
  /** Признак отображения дуги пояса на стереограмме. */
  readonly visible: boolean;
}

/** Сериализуемые настройки отображения 3D-сцены полиэдра Вульфа (`CrystalCanvas`). */
export interface Viewer3DSettings {
  /** Режим проекции камеры (`'orthographic'` или `'perspective'`). */
  readonly cameraMode: CameraProjectionMode;
  /** Отображать ли кристаллографические базисные оси `a`, `b`, `c`. */
  readonly showAxes: boolean;
  /** Отображать ли каркас рёбер многогранника. */
  readonly showEdges: boolean;
  /** Отображать ли векторы внешних единичных нормалей из центроидов граней. */
  readonly showFaceNormals: boolean;
  /** Включить ли полупрозрачный рендер граней кристалла. */
  readonly transparentFaces: boolean;
  /** Непрозрачность граней при `transparentFaces === true` (в интервале `[0.15, 1]`). */
  readonly faceOpacity: number;
  /** Подсвечивать ли всю симметрийно-эквивалентную простую форму `{hkl}` при наведении/выборе. */
  readonly highlightEquivalentForm: boolean;
}

/** Сериализуемые настройки гномостереографической SVG-проекции (`StereoProjection`). */
export interface ViewerStereoSettings {
  /** Отображать ли экваториальную стереографическую сетку Вульфа. */
  readonly showWulffNet: boolean;
  /** Отображать ли проекции плоскостей симметрии `m` и выходы осей `L_n` / `-L_n`. */
  readonly showSymmetryElements: boolean;
  /** Отображать ли дуги больших кругов заданных поясов `[uvw]`. */
  readonly showZoneArcs: boolean;
  /** Отображать ли полюсы граней, полностью поглощённых на 3D-многограннике (`isPresentOnMesh === false`). */
  readonly showAbsorbedPoles: boolean;
  /** Отображать ли текстовые подписи индексов `(hkl)` / `(hkil)` рядом с полюсами. */
  readonly showPoleLabels: boolean;
  /** Использовать ли четырёхиндексные подписи Бравэ — Миллера `(hkil)` для `trigonal` и `hexagonal`. */
  readonly useBravaisMillerLabels: boolean;
  /** Стиль отображения отрицательных индексов Миллера: `'overline'` — классическая черта над отрицательными цифрами, `'minus'` — знак минус перед цифрой. */
  readonly negativeIndexStyle: NegativeIndexStyle;
}

/** Состояние двусторонней интерактивной подсветки `3D-грань ↔ полюс стереограммы`. */
export interface ViewerHighlightState {
  /** Индекс полюса `StereoPole.poleIndex` под курсором (`null`, если ничего не наведено). */
  readonly hoveredPoleIndex: number | null;
  /** Индекс зафиксированного кликом полюса `StereoPole.poleIndex` (`null`, если ничего не выбрано). */
  readonly selectedPoleIndex: number | null;
}

/** Настройки 3D-визуализатора `CrystalCanvas` по умолчанию. */
export const DEFAULT_VIEWER_3D_SETTINGS: Viewer3DSettings = {
  cameraMode: 'orthographic',
  showAxes: true,
  showEdges: true,
  showFaceNormals: false,
  transparentFaces: false,
  faceOpacity: 0.88,
  highlightEquivalentForm: true,
};

/** Настройки гномостереографической проекции `StereoProjection` по умолчанию. */
export const DEFAULT_VIEWER_STEREO_SETTINGS: ViewerStereoSettings = {
  showWulffNet: true,
  showSymmetryElements: true,
  showZoneArcs: true,
  showAbsorbedPoles: false,
  showPoleLabels: false,
  useBravaisMillerLabels: true,
  negativeIndexStyle: 'overline',
};