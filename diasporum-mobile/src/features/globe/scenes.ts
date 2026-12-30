/** What each globe screen asks for, and where that puts the camera. */
import { COUNTRY_POINTS } from './data/country-points';
import { midpoint, type LatLon } from './geometry';
import {
  accountLayout,
  communityLayout,
  countriesLayout,
  joinedLayout,
  nameLayout,
  splashLayout,
  waitingLayout,
  welcomeLayout,
  type GlobeFrame,
} from './layout';

export type GlobeScene =
  /** The logo breaks apart into the world. */
  | { readonly kind: 'splash' }
  /** The world as the splash leaves it, while something loads. */
  | { readonly kind: 'idle' }
  | { readonly kind: 'welcome'; readonly corridor: number }
  /** Signing up or in: a small globe above the form. */
  | { readonly kind: 'account'; readonly formHeight: number; readonly typing: boolean }
  | { readonly kind: 'name'; readonly formHeight?: number; readonly keyboardTop?: number | null }
  | {
      /**
       * countries: both lights and the route between them.
       * community: down at the new home, with people gathering around it.
       * waiting: the same place before its community has opened.
       * joined: the world turns back into the logo.
       */
      readonly kind: 'countries' | 'community' | 'waiting' | 'joined';
      readonly from: LatLon | null;
      readonly home: LatLon | null;
    };

export type SceneKind = GlobeScene['kind'];

export interface Camera {
  readonly lat: number;
  /** null keeps the current longitude. */
  readonly lon: number | null;
  readonly radius: number;
  readonly x: number;
  readonly y: number;
  /** 1 = the world, 0 = the logo. */
  readonly world: number;
  readonly logoScale: number;
  readonly logoY: number;
  /** Dots fade out just above `fadeBottom` and just below `fadeTop`. */
  readonly fadeBottom: number;
  readonly fadeTop: number;
  readonly crowdScale: number;
}

export interface Corridor {
  readonly people: string;
  readonly fromFlag: string;
  readonly toFlag: string;
  readonly from: LatLon;
  readonly to: LatLon;
}

/** Example communities the welcome screen flies between. */
export const CORRIDORS: readonly Corridor[] = [
  { people: 'Ethiopians in UK', fromFlag: '🇪🇹', toFlag: '🇬🇧', from: COUNTRY_POINTS.ET, to: COUNTRY_POINTS.GB },
  { people: 'Brazilians in Portugal', fromFlag: '🇧🇷', toFlag: '🇵🇹', from: COUNTRY_POINTS.BR, to: COUNTRY_POINTS.PT },
  { people: 'Nigerians in Canada', fromFlag: '🇳🇬', toFlag: '🇨🇦', from: COUNTRY_POINTS.NG, to: COUNTRY_POINTS.CA },
  { people: 'Somalis in Norway', fromFlag: '🇸🇴', toFlag: '🇳🇴', from: COUNTRY_POINTS.SO, to: COUNTRY_POINTS.NO },
  { people: 'Indians in Germany', fromFlag: '🇮🇳', toFlag: '🇩🇪', from: COUNTRY_POINTS.IN, to: COUNTRY_POINTS.DE },
  { people: 'Filipinos in UAE', fromFlag: '🇵🇭', toFlag: '🇦🇪', from: COUNTRY_POINTS.PH, to: COUNTRY_POINTS.AE },
];

/** Radius of the globe once the camera is down at the new home. */
const CLOSE_RADIUS = 560;
/** The home light sits this far above the middle of the globe. */
const CLOSE_TILT = 16;

export function countryPoint(iso2: string | null | undefined): LatLon | null {
  return iso2 ? (COUNTRY_POINTS[iso2.toUpperCase()] ?? null) : null;
}

function facing(from: LatLon | null, home: LatLon | null): { lat: number; lon: number } {
  if (from && home) {
    const [lat, lon] = midpoint(from, home);
    return { lat: lat * 0.55, lon: lon - 24 };
  }
  const only = from ?? home;
  return only ? { lat: only[0] * 0.7, lon: only[1] } : { lat: 14, lon: 20 };
}

export function cameraFor(scene: GlobeScene, frame: GlobeFrame): Camera {
  const splash = splashLayout(frame);
  const base: Camera = {
    lat: 14,
    lon: 20,
    radius: splash.globe.radius,
    x: frame.width / 2,
    y: splash.globe.y,
    world: 1,
    logoScale: 4,
    logoY: splash.logoY,
    fadeBottom: frame.height + 400,
    fadeTop: -200,
    crowdScale: 1,
  };
  switch (scene.kind) {
    case 'splash':
    case 'idle':
      return base;
    case 'welcome': {
      const { globe } = welcomeLayout(frame);
      const corridor = CORRIDORS[scene.corridor % CORRIDORS.length];
      const [lat, lon] = midpoint(corridor.from, corridor.to);
      return { ...base, ...globe, lat: lat * 0.55, lon: lon - 18 };
    }
    case 'account': {
      const { globe } = accountLayout(frame, scene.formHeight, scene.typing);
      return { ...base, ...globe, lat: 18, lon: null };
    }
    case 'name': {
      const { globe } = nameLayout(frame, scene.formHeight, scene.keyboardTop);
      return { ...base, ...globe, lat: 18, lon: null };
    }
    case 'countries':
      return { ...base, ...countriesLayout(frame).globe, ...facing(scene.from, scene.home) };
    case 'community':
    case 'waiting': {
      const layout = scene.kind === 'community' ? communityLayout(frame) : waitingLayout(frame);
      const place = scene.home ?? scene.from;
      const lift = CLOSE_RADIUS * Math.sin((CLOSE_TILT * Math.PI) / 180);
      return {
        ...base,
        lat: place ? place[0] - CLOSE_TILT : 14,
        lon: place ? place[1] : null,
        radius: CLOSE_RADIUS,
        y: layout.lightY + lift,
        fadeTop: layout.fadeTop,
        fadeBottom: layout.fadeBottom,
        crowdScale: layout.crowdScale,
      };
    }
    case 'joined': {
      const { logoY, logoScale } = joinedLayout(frame);
      return {
        ...base,
        ...countriesLayout(frame).globe,
        ...facing(scene.from, scene.home),
        world: 0,
        logoY,
        logoScale,
      };
    }
  }
}

/** How long the logo takes to become the world. */
export const SPLASH_FORM_MS = 2500;

/** The small globe that spins freely inside its orbit, beside a form. */
export function isSmall(kind: SceneKind): boolean {
  'worklet';
  return kind === 'name' || kind === 'account';
}

/** How long the camera takes to reach a scene. */
export function moveDuration(scene: GlobeScene, previous: SceneKind | null): number {
  if (scene.kind === 'splash') return SPLASH_FORM_MS;
  if (scene.kind === 'joined') return 1700;
  if (scene.kind === previous) return isSmall(scene.kind) ? 320 : 1300;
  return 1400;
}
