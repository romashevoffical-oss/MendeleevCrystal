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