export type {
  CameraProjectionMode,
  CameraPresetView,
  ZoneOverlayItem,
  Viewer3DSettings,
  ViewerStereoSettings,
  ViewerHighlightState,
} from './types';
export {
  DEFAULT_VIEWER_3D_SETTINGS,
  DEFAULT_VIEWER_STEREO_SETTINGS,
} from './types';
export type { WulffNetLine } from './wulffNet';
export {
  formatSvgNumber,
  traceToSvgPath,
  generateWulffNet,
  formatPoleLabel,
} from './wulffNet';
export type {
  MillerBracketKind,
  NegativeIndexStyle,
  MillerIndexToken,
  StructuredMillerLabel,
} from './millerFormat';
export { buildStructuredMillerLabel } from './millerFormat';
export type { MillerLabelProps } from './MillerLabel';
export { MillerLabel } from './MillerLabel';
export type {
  StereoPoleMarker,
  AxisMarkerPosition,
  PoleLabelOffset,
} from './stereoHelpers';
export {
  groupStereoPoleMarkers,
  resolveNextSelectedPole,
  expandAxisMarkerPositions,
  computePoleLabelOffset,
  buildRegularPolygonPoints,
} from './stereoHelpers';
export type {
  CrystalGeometryBuffers,
  CrystallographicAxisSpec,
  CameraPresetPose,
} from './crystalSceneGeometry';
export {
  buildCrystalGeometryBuffers,
  buildFaceColorBuffer,
  buildFaceOutlinePositions,
  buildCrystallographicAxes,
  computeCameraPresetPose,
} from './crystalSceneGeometry';
export type { StereoProjectionProps } from './StereoProjection';
export { StereoProjection } from './StereoProjection';
export type { CrystalCanvasProps } from './CrystalCanvas';
export { CrystalCanvas } from './CrystalCanvas';