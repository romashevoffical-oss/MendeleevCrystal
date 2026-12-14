/** Текущая версия математического ядра MendeleevCrystal. */
export const CORE_VERSION = '0.1.0';

export type {
  Vec3,
  Mat3,
  MillerIndices,
  BravaisMillerIndices,
  UnitCellParams,
  LatticeData,
  PlaneGeometry,
  CrystalSystem,
  PointGroupSymbol,
  SymmetrySetting,
  SymmetryOperation,
  PointGroupData,
  SpaceGroupEntry,
  ResolvedSymmetry,
  CellConstraints,
  SimpleFormInput,
  HalfSpacePlane,
  CrystalFace,
  CrystalMesh,
  StereoHemisphere,
  StereoDisplaySymbol,
  ProjectedPoint,
  StereoPole,
  GreatCircleTrace,
  MirrorPlaneProjection,
  SymmetryAxisProjection,
  StereoProjectionData,
  CrystalInput,
  CrystalDiagnostics,
  CrystalOutput,
} from './types';

export {
  validateUnitCell,
  buildLattice,
  reduceMillerIndices,
  toBravaisMiller,
  computePlane,
  interplanarAngle,
  directToCartesian,
} from './lattice';

export {
  POINT_GROUP_LIST,
  SPACE_GROUP_LIST,
  getAvailableSettings,
  getDefaultSetting,
  getPointGroup,
  getSpaceGroupByNumber,
  getSpaceGroupBySymbol,
  resolveSymmetry,
  generateMillerOrbit,
  generateSimpleFormPlanes,
  getCellConstraints,
  checkCellCompatibility,
} from './symmetry';
export type { MillerOrbitOptions } from './symmetry';

export { expandFormsToPlanes, buildWulffMesh } from './wulff';
export type { WulffOptions } from './wulff';

export {
  projectNormalToStereo,
  computeGreatCircleTrace,
  computeZoneCircle,
  extractSymmetryElements,
  buildStereoProjection,
} from './projection';

export { suggestClosingForms, buildCrystal } from './crystal';