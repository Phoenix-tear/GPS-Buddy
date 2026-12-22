export const MODES = ['plane', 'car', 'train', 'ship', 'bike', 'walk'] as const;
export type Mode = (typeof MODES)[number];

/** Quality flags. One number holds several, and Kotlin uses the same values (see Flags.kt). */
export const FLAG = {
  /** Horizontal accuracy is moderate. Shown, but not used for records. */
  INACCURATE: 1,
  /** Speed was calculated from positions because GPS gave none. */
  SPEED_CALCULATED: 2,
  /** Altitude could not be converted to sea level. */
  ALTITUDE_ELLIPSOID: 4,
  /** First point after a GPS gap. */
  AFTER_GAP: 8,
  /** The altitude or speed is unlikely compared with its neighbours. */
  SUSPICIOUS: 16,
  /** First point after a pause. The distance before it does not count. */
  AFTER_PAUSE: 32,
} as const;

/** Points with one of these never set a record. */
export const NO_RECORD = FLAG.INACCURATE | FLAG.SUSPICIOUS;

/** A position as the GPS chip (or the simulator) gives it. */
export interface RawFix {
  /** UTC, milliseconds. */
  t: number;
  /** Clock that only runs forward, milliseconds. */
  mono: number;
  lat: number;
  lon: number;
  /** Height above the ellipsoid. */
  altRaw: number | null;
  /** Height above sea level, if it is already known. */
  altMsl: number | null;
  speed: number | null;
  heading: number | null;
  hAcc: number | null;
  vAcc: number | null;
  sats: number | null;
  pressure: number | null;
}

/** A position that passed the filter and is stored. */
export interface Point extends RawFix {
  flags: number;
}
