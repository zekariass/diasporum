/**
 * The globe itself: about 2,400 land dots, each with a place on the sphere and
 * a place inside the logo, plus the lights, routes and people drawn over them.
 * Everything here runs on the UI thread, once per frame.
 */
import {
  FillType,
  PaintStyle,
  Skia,
  StrokeCap,
  TileMode,
  type SkCanvas,
  type SkColor,
  type SkPaint,
  type SkPath,
} from '@shopify/react-native-skia';

import { GlobePalette } from '@/constants/colors';

import { LAND_MASK, POINT_COUNT } from './data/land-mask';
import { clamp, easeInOut, shortestTurn, smoothStep, toVector, type LatLon } from './geometry';
import { ORBIT_WIDTH } from './layout';
import { isSmall, type Camera, type Corridor, type SceneKind } from './scenes';

/** A new scene for the globe, sent from the screens. */
export interface GlobeCommand {
  readonly id: number;
  readonly kind: SceneKind;
  readonly camera: Camera;
  readonly duration: number;
  readonly corridor: number;
  readonly from: LatLon | null;
  readonly home: LatLon | null;
  /** Reduced motion: no travel, sway, pulses or tour. */
  readonly calm: boolean;
}

export interface GlobeInk {
  readonly fill: SkPaint;
  readonly stroke: SkPaint;
  readonly logo: SkPath;
  readonly body: SkColor;
  readonly rim: SkColor;
  readonly land: SkColor;
  readonly orbit: SkColor;
  readonly light: SkColor;
  readonly lightClear: SkColor;
  readonly white: SkColor;
  readonly ground: SkColor;
}

type Pose = { -readonly [K in keyof Camera]: number };

export interface GlobeState {
  commandId: number;
  kind: SceneKind;
  calm: boolean;
  corridor: number;
  from: LatLon | null;
  home: LatLon | null;
  start: Pose;
  end: Pose;
  movedAt: number;
  duration: number;
  /** Extra turn while the small globe spins freely. */
  spin: number;
  /** When the scene, the corridor and each country were set. */
  sceneAt: number;
  corridorAt: number;
  fromAt: number;
  homeAt: number;
  lastFrame: number;
  /** Running average of how long a frame takes to draw, in ms. */
  drawTime: number;
  dots: Float32Array;
  crowd: Float32Array;
}

/** x, y, z on the sphere; x, y in the logo; 1 for its head; delay; swirl. */
const DOT_FIELDS = 8;
/** distance, angle, delay, size. */
const CROWD_FIELDS = 4;
const CROWD_SIZE = 63;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/** Middle of the logo in its own units. */
const LOGO_CENTRE = { x: 13, y: 17.5 } as const;
const LOGO_BODY = 'M2 13h11.5a10.5 10.5 0 0 1 0 21H2Z M8.5 19.5h5a4 4 0 0 1 0 8h-5Z';

/** The logo holds still for a moment before it breaks apart. */
const SPLASH_HOLD = 650;
const SWAY_DEGREES = 2.5;
/** Degrees per millisecond of the free-spinning globe. */
const SPIN_SPEED = 0.021;
/** The new world keeps turning, slower, for as long as the splash lasts. */
const SPLASH_SPIN_SPEED = 0.008;
/** Frames closer together than this are skipped (120 Hz screens). */
const MOVING_GAP = 14;
/** Slow sway only: half the frames are enough. */
const RESTING_GAP = 30;
/** Drawing takes at most this share of the UI thread, so slow phones stay responsive. */
const DRAW_SHARE = 0.4;

const OPACITY_STEPS = 6;

/** Which part of the logo a point falls in: 1 head, 2 body, 0 outside. */
function logoPart(x: number, y: number): number {
  'worklet';
  if ((x - 7.5) ** 2 + (y - 6) ** 2 < 24) return 1;
  const curve = (x - 13.5) ** 2 + (y - 23.5) ** 2;
  const inside = y > 13 && y < 34 && x > 2 && (x < 13.5 || curve < 110);
  const hole = y > 19.5 && y < 27.5 && x > 8.5 && (x < 13.5 || curve < 16);
  return inside && !hole ? 2 : 0;
}

export function seedGlobe(): { dots: Float32Array; crowd: Float32Array } {
  'worklet';
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const dots: number[] = [];
  for (let i = 0; i < POINT_COUNT; i++) {
    if (!(parseInt(LAND_MASK[i >> 2], 16) & (8 >> (i & 3)))) continue;
    const y = 1 - (2 * (i + 0.5)) / POINT_COUNT;
    const ring = Math.sqrt(1 - y * y);
    const lon = i * GOLDEN_ANGLE;
    let logoX = 0;
    let logoY = 0;
    let part = 0;
    while (part === 0) {
      logoX = 2 + random() * 22;
      logoY = 1 + random() * 33;
      part = logoPart(logoX, logoY);
    }
    dots.push(
      Math.sin(lon) * ring, y, Math.cos(lon) * ring,
      logoX - LOGO_CENTRE.x, logoY - LOGO_CENTRE.y, part === 1 ? 1 : 0,
      random(), random() - 0.5,
    );
  }
  const crowd: number[] = [];
  for (let i = 1; i <= CROWD_SIZE; i++) {
    crowd.push(9.2 * Math.sqrt(i + 1.5), i * GOLDEN_ANGLE, random(), random());
  }
  return { dots: new Float32Array(dots), crowd: new Float32Array(crowd) };
}

function poseAt(state: GlobeState, now: number): Pose {
  'worklet';
  const e = easeInOut((now - state.movedAt) / state.duration);
  const pose = { ...state.end };
  for (const key in pose) {
    const k = key as keyof Pose;
    pose[k] = state.start[k] + (state.end[k] - state.start[k]) * e;
  }
  return pose;
}

/** Points the camera at the command's scene, starting from wherever it is now. */
export function applyCommand(previous: GlobeState | null, command: GlobeCommand, now: number): GlobeState {
  'worklet';
  const splash = command.kind === 'splash' && !command.calm;
  const current = previous ? poseAt(previous, now) : null;
  if (current && previous) current.lon += previous.spin;

  const lon = command.camera.lon ?? current?.lon ?? 20;
  const end: Pose = { ...command.camera, lon };
  let start: Pose = current ?? { ...end };
  if (splash) start = { ...end, world: 0, lon: -70 };
  end.lon = start.lon + shortestTurn(start.lon, end.lon);

  const newScene = previous?.kind !== command.kind;
  const newFrom = previous?.from?.[0] !== command.from?.[0] || previous?.from?.[1] !== command.from?.[1];
  const newHome = previous?.home?.[0] !== command.home?.[0] || previous?.home?.[1] !== command.home?.[1];
  const seed = previous ?? seedGlobe();
  return {
    commandId: command.id,
    kind: command.kind,
    calm: command.calm,
    corridor: command.corridor,
    from: command.from,
    home: command.home,
    start,
    end,
    movedAt: splash ? now + SPLASH_HOLD : now,
    duration: command.calm ? 1 : command.duration,
    spin: 0,
    sceneAt: previous && !newScene ? previous.sceneAt : now,
    corridorAt: previous && !newScene && previous.corridor === command.corridor ? previous.corridorAt : now,
    fromAt: previous && !newFrom ? previous.fromAt : now,
    homeAt: previous && !newHome && !newFrom ? previous.homeAt : now,
    lastFrame: previous?.lastFrame ?? now,
    drawTime: previous?.drawTime ?? 0,
    dots: seed.dots,
    crowd: seed.crowd,
  };
}

/** Whether this frame is worth drawing, given how fast things are moving. */
export function shouldDraw(state: GlobeState, now: number): boolean {
  'worklet';
  if (now <= state.lastFrame) return now === state.sceneAt;
  const moving =
    now - state.movedAt < state.duration ||
    now - state.sceneAt < 3200 ||
    now - state.corridorAt < 2000 ||
    now - state.homeAt < 2000 ||
    state.kind === 'splash' ||
    isSmall(state.kind);
  if (state.calm && !moving) return false;
  const gap = Math.max(moving ? MOVING_GAP : RESTING_GAP, state.drawTime / DRAW_SHARE);
  return now - state.lastFrame >= gap;
}

export function drawGlobe(
  g: SkCanvas,
  ink: GlobeInk,
  state: GlobeState,
  corridors: readonly Corridor[],
  now: number,
  width: number,
  height: number,
): void {
  'worklet';
  const { kind, calm } = state;
  const { fill, stroke } = ink;
  if (!calm) {
    const elapsed = Math.min(50, now - state.lastFrame);
    if (isSmall(kind)) state.spin += elapsed * SPIN_SPEED;
    // Picks up as the turn that formed the world slows down.
    if (kind === 'splash') {
      state.spin += elapsed * SPLASH_SPIN_SPEED * smoothStep(0.7, 1, (now - state.movedAt) / state.duration);
    }
  }
  state.lastFrame = now;

  const c = poseAt(state, now);
  const sway = calm ? 0 : Math.sin(now / 2600) * SWAY_DEGREES;
  const lat = (c.lat * Math.PI) / 180;
  const lon = ((c.lon + state.spin + sway) * Math.PI) / 180;
  const cosLon = Math.cos(lon);
  const sinLon = Math.sin(lon);
  const cosLat = Math.cos(lat);
  const sinLat = Math.sin(lat);

  const paint = (color: SkColor, alpha: number) => {
    fill.setColor(color);
    fill.setAlphaf(alpha);
  };
  const line = (color: SkColor, thickness: number, alpha: number) => {
    stroke.setColor(color);
    stroke.setStrokeWidth(thickness);
    stroke.setAlphaf(alpha);
  };
  const since = (moment: number, delay: number, duration: number) =>
    calm ? 1 : easeInOut((now - moment - delay) / duration);
  /** Screen position of a surface point, and its depth (positive faces us). */
  const project = (x: number, y: number, z: number, altitude: number): [number, number, number] => {
    const a = x * cosLon - z * sinLon;
    const b = x * sinLon + z * cosLon;
    return [
      c.x + a * c.radius * altitude,
      c.y - (y * cosLat - b * sinLat) * c.radius * altitude,
      y * sinLat + b * cosLat,
    ];
  };

  const body = smoothStep(0.55, 1, c.world);
  if (body > 0) {
    paint(ink.body, body);
    g.drawCircle(c.x, c.y, c.radius, fill);
    line(ink.rim, 1, body);
    g.drawCircle(c.x, c.y, c.radius, stroke);
  }

  // Dots, grouped by colour and opacity so each group shares one paint.
  const { dots } = state;
  // Smaller than drawn (typing on "What's your name?"), the dots would run together.
  const size = clamp(c.radius / 118, 0.95, 2.6) * Math.min(1, c.radius / 60);
  const appear = smoothStep(0, 0.05, c.world);
  const settled = c.world >= 1;
  const groups: number[][] = [];
  for (let i = 0; i < 3 * (OPACITY_STEPS + 1); i++) groups.push([]);
  for (let i = 0; i < dots.length && appear > 0; i += DOT_FIELDS) {
    const dotX = dots[i];
    const dotY = dots[i + 1];
    const dotZ = dots[i + 2];
    const turned = dotX * sinLon + dotZ * cosLon;
    const depth = dotY * sinLat + turned * cosLat;
    const t = settled ? 1 : easeInOut(c.world * 1.55 - dots[i + 6] * 0.55);
    if (t >= 1 && depth < 0.02) continue;
    let x = c.x + (dotX * cosLon - dotZ * sinLon) * c.radius;
    let y = c.y - (dotY * cosLat - turned * sinLat) * c.radius;
    if (t < 1) {
      const logoX = c.x + dots[i + 3] * c.logoScale;
      const logoY = c.logoY + dots[i + 4] * c.logoScale;
      const dx = x - logoX;
      const dy = y - logoY;
      const arc = Math.sin(Math.PI * t);
      const swirl = arc * (0.25 + dots[i + 7]);
      x = logoX + dx * t - dy * swirl + dx * arc * 0.18;
      y = logoY + dy * t + dx * swirl + dy * arc * 0.18;
    }
    if (x < -4 || x > width + 4 || y < -4 || y > height + 4) continue;
    let alpha = 1 - t + t * (depth <= 0 ? 0 : 0.3 + 0.7 * depth);
    if (y > c.fadeBottom - 70) alpha *= 1 - smoothStep(c.fadeBottom - 70, c.fadeBottom, y) * 0.94;
    if (y < c.fadeTop + 50) alpha *= smoothStep(c.fadeTop, c.fadeTop + 50, y);
    alpha *= appear;
    if (alpha < 0.04) continue;
    const radius = 1.5 * (1 - t) + t * size * (0.55 + 0.45 * Math.max(0, depth));
    const tone = kind === 'joined' && dots[i + 5] === 1 && t < 0.5 ? 2 : t < 0.35 ? 1 : 0;
    groups[tone * (OPACITY_STEPS + 1) + Math.round(alpha * OPACITY_STEPS)].push(x, y, radius);
  }
  for (let i = 0; i < groups.length; i++) {
    const group = groups[i];
    if (group.length === 0) continue;
    const tone = Math.floor(i / (OPACITY_STEPS + 1));
    paint(
      tone === 2 ? ink.light : tone === 1 ? ink.white : ink.land,
      Math.max(0.1, (i % (OPACITY_STEPS + 1)) / OPACITY_STEPS),
    );
    for (let j = 0; j < group.length; j += 3) g.drawCircle(group[j], group[j + 1], group[j + 2], fill);
  }

  // The solid logo, before the dots leave it and after they return.
  const solid = 1 - smoothStep(0.03, 0.12, c.world);
  if (solid > 0) {
    g.save();
    g.translate(c.x - LOGO_CENTRE.x * c.logoScale, c.logoY - LOGO_CENTRE.y * c.logoScale);
    g.scale(c.logoScale, c.logoScale);
    paint(ink.white, solid);
    g.drawPath(ink.logo, fill);
    paint(kind === 'joined' ? ink.light : ink.white, solid);
    g.drawCircle(7.5, 6, 5, fill);
    g.restore();
  }

  const glow = (x: number, y: number, radius: number, alpha: number) => {
    paint(ink.light, 0.22 * alpha);
    g.drawCircle(x, y, radius * 2.6, fill);
    paint(ink.light, alpha);
    g.drawCircle(x, y, radius, fill);
  };
  const place = (point: LatLon) => {
    const v = toVector(point);
    return project(v[0], v[1], v[2], 1);
  };
  const light = (point: LatLon, alpha: number, radius: number, beating: boolean) => {
    const at = place(point);
    if (at[2] < 0.05 || alpha <= 0) return;
    glow(at[0], at[1], radius, alpha);
    if (beating && !calm) {
      const wave = (now / 1500) % 1;
      line(ink.light, 1.5, (1 - wave) * 0.8 * alpha);
      g.drawCircle(at[0], at[1], radius + wave * 20, stroke);
    }
  };
  const route = (from: LatLon, to: LatLon, progress: number, alpha: number, travelling: boolean) => {
    if (progress <= 0) return;
    const a = toVector(from);
    const b = toVector(to);
    const angle = Math.acos(clamp(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1, 1));
    if (angle < 0.01) return;
    const path = Skia.PathBuilder.Make();
    const segments = 56;
    let drawing = false;
    let headX = 0;
    let headY = 0;
    let visible = false;
    for (let i = 0; i <= segments; i++) {
      const t = (i / segments) * progress;
      const u = Math.sin((1 - t) * angle) / Math.sin(angle);
      const v = Math.sin(t * angle) / Math.sin(angle);
      const at = project(
        a[0] * u + b[0] * v,
        a[1] * u + b[1] * v,
        a[2] * u + b[2] * v,
        1 + Math.sin(Math.PI * t) * angle * 0.28,
      );
      const seen = at[2] > 0 || Math.hypot(at[0] - c.x, at[1] - c.y) > c.radius;
      if (seen) {
        if (drawing) path.lineTo(at[0], at[1]);
        else path.moveTo(at[0], at[1]);
        headX = at[0];
        headY = at[1];
        visible = true;
      }
      drawing = seen;
    }
    line(ink.light, 2.2, alpha);
    const close = kind === 'community' || kind === 'waiting';
    if (close) {
      // Fades out before it reaches the header.
      stroke.setShader(
        Skia.Shader.MakeLinearGradient(
          { x: 0, y: c.fadeTop + 4 },
          { x: 0, y: c.fadeTop + 74 },
          [ink.lightClear, ink.light],
          null,
          TileMode.Clamp,
        ),
      );
    }
    g.drawPath(path.detach(), stroke);
    if (close) stroke.setShader(null);
    if (travelling && progress < 1 && visible) glow(headX, headY, 5, 1);
  };

  if (kind === 'welcome') {
    for (let i = Math.max(0, state.corridor - 3); i <= state.corridor; i++) {
      const corridor = corridors[i % corridors.length];
      const current = i === state.corridor;
      const progress = current ? since(state.corridorAt, 550, 1300) : 1;
      const alpha = current ? 1 : 0.32;
      const radius = current ? 4.5 : 2.6;
      light(corridor.from, alpha, radius, false);
      route(corridor.from, corridor.to, progress, alpha, current);
      if (progress > 0.97) light(corridor.to, alpha, radius, current);
    }
  }

  if (isSmall(kind)) {
    const angle = calm ? 0.6 : now / 1100;
    const path = Skia.PathBuilder.Make();
    for (let i = 0; i <= 80; i++) {
      const b = (i / 80) * Math.PI * 2;
      const x = Math.cos(b) * ORBIT_WIDTH;
      const y = Math.sin(b) * 0.42;
      const inFront = y > 0 || Math.hypot(x, y) > 1;
      if (inFront && i > 0) path.lineTo(c.x + x * c.radius, c.y + y * c.radius);
      else path.moveTo(c.x + x * c.radius, c.y + y * c.radius);
    }
    line(ink.orbit, 1.5, 0.9);
    g.drawPath(path.detach(), stroke);
    if (Math.sin(angle) > 0 || Math.abs(Math.cos(angle)) * ORBIT_WIDTH > 1) {
      glow(c.x + Math.cos(angle) * c.radius * ORBIT_WIDTH, c.y + Math.sin(angle) * c.radius * 0.42, 7 * clamp(c.radius / 50, 0.5, 1), 1);
    }
  }

  const { from, home } = state;
  if (kind === 'countries' || kind === 'community' || kind === 'waiting') {
    if (from) light(from, since(state.fromAt, 500, 400), 5, !home);
    if (from && home) route(from, home, since(state.homeAt, 500, 1300), 1, true);
    if (home) light(home, since(state.homeAt, from ? 1500 : 500, 300), 5, kind === 'countries');
  }

  if ((kind === 'community' || kind === 'waiting') && home) {
    const you = place(home);
    const { crowd } = state;
    for (let i = 0; i < crowd.length && kind === 'community'; i += CROWD_FIELDS) {
      const delay = crowd[i + 2];
      const share = crowd[i + 3];
      const arrived = since(state.sceneAt, 650 + delay * 1300, 1000);
      const distance = crowd[i] * c.crowdScale + 330 * (1 - arrived);
      const angle = crowd[i + 1] + (1 - arrived) * 1.4;
      const bob = calm ? 0 : Math.sin(now / 700 + delay * 9) * 1.4;
      const x = you[0] + Math.cos(angle) * distance;
      const y = you[1] + Math.sin(angle) * distance + bob;
      const alpha = Math.min(1, arrived * 1.6) * (1 - smoothStep(c.fadeBottom - 30, c.fadeBottom + 10, y));
      if (alpha <= 0) continue;
      paint(share > 0.7 ? ink.white : ink.light, alpha);
      g.drawCircle(x, y, (3 + share * 1.8) * Math.sqrt(c.crowdScale), fill);
    }
    if (!calm) {
      const wave = (now / 1900) % 1;
      line(ink.white, 1.5, (1 - wave) * 0.7);
      g.drawCircle(you[0], you[1], 10 + wave * 88 * c.crowdScale, stroke);
    }
    paint(ink.ground, 1);
    g.drawCircle(you[0], you[1], 11, fill);
    paint(ink.white, 1);
    g.drawCircle(you[0], you[1], 8, fill);
  }
}

/** Paints and shapes, made once on the JS thread. */
export function createInk(): GlobeInk {
  const fill = Skia.Paint();
  fill.setAntiAlias(true);
  const stroke = Skia.Paint();
  stroke.setAntiAlias(true);
  stroke.setStyle(PaintStyle.Stroke);
  stroke.setStrokeCap(StrokeCap.Round);
  const logo = Skia.PathBuilder.Make();
  logo.addPath(Skia.Path.MakeFromSVGString(LOGO_BODY)!);
  logo.setFillType(FillType.EvenOdd);
  return {
    fill,
    stroke,
    logo: logo.detach(),
    body: Skia.Color(GlobePalette.body),
    rim: Skia.Color(GlobePalette.rim),
    land: Skia.Color(GlobePalette.land),
    orbit: Skia.Color(GlobePalette.orbit),
    light: Skia.Color(GlobePalette.light),
    lightClear: Skia.Color(GlobePalette.lightClear),
    white: Skia.Color(GlobePalette.white),
    ground: Skia.Color(GlobePalette.ground),
  };
}
