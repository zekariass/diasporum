/** Maths shared by the globe's camera (JS thread) and its drawing (UI thread). */

/** Latitude and longitude in degrees. */
export type LatLon = readonly [lat: number, lon: number];

type Vec3 = [x: number, y: number, z: number];

const RAD = Math.PI / 180;

export function clamp(value: number, min: number, max: number): number {
  'worklet';
  return Math.max(min, Math.min(max, value));
}

export function easeInOut(progress: number): number {
  'worklet';
  const t = clamp(progress, 0, 1);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/** 0 below `from`, 1 above `to`, smooth in between. */
export function smoothStep(from: number, to: number, value: number): number {
  'worklet';
  const t = clamp((value - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Point on the unit sphere: y is north, z faces the viewer at longitude 0. */
export function toVector(point: LatLon): Vec3 {
  'worklet';
  const lat = point[0] * RAD;
  const lon = point[1] * RAD;
  return [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)];
}

/** Half way between two places along the surface. */
export function midpoint(a: LatLon, b: LatLon): LatLon {
  const p = toVector(a);
  const q = toVector(b);
  const m = [p[0] + q[0], p[1] + q[1], p[2] + q[2]];
  const length = Math.hypot(m[0], m[1], m[2]) || 1;
  return [Math.asin(m[1] / length) / RAD, Math.atan2(m[0], m[2]) / RAD];
}

/** Signed turn from one longitude to another, the short way round. */
export function shortestTurn(from: number, to: number): number {
  'worklet';
  const turn = (to - from) % 360;
  if (turn > 180) return turn - 360;
  if (turn < -180) return turn + 360;
  return turn;
}
