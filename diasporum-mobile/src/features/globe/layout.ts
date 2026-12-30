/**
 * Where things sit on each globe screen. The screens were drawn at 390 × 844
 * with a 47 pt status bar and a 34 pt home indicator; on that size every value
 * below is the drawn one. On other sizes the text keeps its size and stays
 * anchored to the bottom, and the globe takes the room that is left.
 */
import { clamp } from './geometry';

export interface GlobeFrame {
  readonly width: number;
  readonly height: number;
  /** Safe-area insets. */
  readonly top: number;
  readonly bottom: number;
}

const DRAWN = { width: 390, height: 844 } as const;

/** Side margin of the text on every globe screen. */
export const GLOBE_MARGIN = 24;
/** Widest the text column gets on tablets. */
export const GLOBE_COLUMN = 480;

const HEADER_HEIGHT = 48;
const TITLE_HEIGHT = 34;
/** Button (52), gap (10) and note (18) at the foot of a step. */
const FOOTER_HEIGHT = 80;
/** Two buttons and the gap between them on the last screen. */
const JOINED_ACTIONS_HEIGHT = 112;
/** The live name and handle above the fields. */
const PREVIEW_HEIGHT = 76;

/** Fields, hint and suggestions on "What's your name?". */
export const NAME_FORM_HEIGHT = 252;

export interface GlobeCircle {
  /** Centre and radius of the globe. */
  readonly y: number;
  readonly radius: number;
}

export function screenLayout(frame: GlobeFrame) {
  const bottom = Math.max(20, frame.bottom + 6);
  const headerTop = frame.top + 7;
  const titleTop = headerTop + 58;
  return {
    bottom,
    headerTop,
    headerBottom: headerTop + HEADER_HEIGHT,
    titleTop,
    titleBottom: titleTop + TITLE_HEIGHT,
    footerTop: frame.height - bottom - FOOTER_HEIGHT,
    /** How far text anchored to the bottom moves from where it was drawn. */
    drop: frame.height - DRAWN.height - (bottom - 40),
  };
}

/** Fits a circle drawn in a band `drawnHeight` tall into the band from `top` to `end`. */
function fitCircle(
  frame: GlobeFrame,
  top: number,
  end: number,
  drawn: { height: number; radius: number; offset: number },
): GlobeCircle {
  const room = end - top;
  const scale = clamp(Math.min(frame.width / DRAWN.width, room / drawn.height), 0.35, 1.5);
  const spare = Math.max(0, room - drawn.height * scale);
  return { radius: drawn.radius * scale, y: top + drawn.offset * scale + spare / 2 };
}

export function splashLayout(frame: GlobeFrame) {
  const middle = frame.height / 2;
  return {
    globe: { y: middle - 42, radius: 165 },
    /** Centre of the logo: the same place as on the launch screen. */
    logoY: middle,
    nameTop: middle + 162,
    lineTop: middle + 214,
  };
}

export function welcomeLayout(frame: GlobeFrame) {
  const labelTop = 412 + screenLayout(frame).drop;
  return {
    labelTop,
    contentTop: labelTop + 52,
    globe: fitCircle(frame, frame.top, labelTop, { height: 365, radius: 168, offset: 189 }),
  };
}

/**
 * "What's your name?". With the keyboard up the title makes way and the globe,
 * the live name and the fields move above the keys.
 */
export function nameLayout(
  frame: GlobeFrame,
  formHeight: number = NAME_FORM_HEIGHT,
  keyboardTop: number | null = null,
) {
  const { headerBottom, titleBottom, footerTop } = screenLayout(frame);
  const spare = footerTop - titleBottom - formHeight - 326;
  const fieldsTop = titleBottom + 246 + (spare >= 0 ? spare / 2 : Math.min(0, spare + 56));
  const raised = keyboardTop === null ? fieldsTop : Math.min(fieldsTop, keyboardTop - 8 - formHeight);
  const typing = raised < fieldsTop;
  const top = typing ? headerBottom : titleBottom;
  const previewTop = raised - PREVIEW_HEIGHT;
  const room = previewTop - top;
  const fits = room >= 40;
  return {
    typing,
    fieldsTop,
    previewTop: fieldsTop - PREVIEW_HEIGHT,
    /** Upward move of the live name and the fields while typing. */
    lift: fieldsTop - raised,
    showPreview: previewTop >= headerBottom - 4,
    globe: fits
      ? { radius: 66 * clamp(room / 170, 0.2, 1.15), y: top + room * (90 / 170) }
      : { radius: 20, y: -60 },
  };
}

/** Half the width of the small globe's orbit, in globe radii. */
export const ORBIT_WIDTH = 1.38;

/** Shortest band in which the globe still reads as one. */
const ACCOUNT_MIN_ROOM = 96;

/**
 * Signing up and logging in. The form stands at the foot of the screen and the
 * globe turns in the room above it; when there is none (a short phone, or the
 * keyboard) it waits in the header. `gap` is the space from header to form.
 */
export function accountLayout(frame: GlobeFrame, formHeight: number, typing: boolean) {
  const { headerTop, headerBottom, bottom } = screenLayout(frame);
  const room = frame.height - bottom - headerBottom - formHeight;
  if (typing || room < ACCOUNT_MIN_ROOM) {
    return {
      gap: typing ? 8 : Math.max(8, room / 2),
      globe: { y: headerTop + HEADER_HEIGHT / 2, radius: 16 },
    };
  }
  // The orbit is wider than the globe and has to stay on the screen.
  const widest = Math.min(118, (frame.width / 2 - 22) / ORBIT_WIDTH);
  return { gap: room, globe: { y: headerBottom + room / 2 - 4, radius: Math.min(widest, (room - 28) / 2) } };
}

export function countriesLayout(frame: GlobeFrame) {
  const { titleBottom, drop } = screenLayout(frame);
  const contentTop = 508 + drop;
  return {
    contentTop,
    globe: fitCircle(frame, titleBottom, contentTop, { height: 362, radius: 158, offset: 180 }),
  };
}

/** Close to the surface, with the home country's light at `lightY`. */
export function communityLayout(frame: GlobeFrame) {
  const { headerTop, headerBottom, drop } = screenLayout(frame);
  const contentTop = 412 + drop;
  const room = contentTop - headerBottom;
  return {
    contentTop,
    lightY: headerBottom + room * (134 / 310),
    crowdScale: clamp(room / 240, 0.6, 1),
    fadeTop: headerTop + 42,
    fadeBottom: contentTop - 12,
  };
}

/** The same view, cut short to leave room for the list of other communities. */
export function waitingLayout(frame: GlobeFrame) {
  const { headerTop, headerBottom } = screenLayout(frame);
  return {
    contentTop: headerBottom + 128,
    lightY: headerBottom + 58,
    // Keeps the pulse around the light clear of the heading below it.
    crowdScale: 0.55,
    fadeTop: headerTop + 42,
    fadeBottom: headerBottom + 124,
  };
}

export function joinedLayout(frame: GlobeFrame) {
  const bottom = Math.max(28, frame.bottom + 14);
  const textTop = frame.height - bottom - JOINED_ACTIONS_HEIGHT - 208;
  const room = textTop - frame.top;
  return {
    bottom,
    textTop,
    logoY: frame.top + room * (249 / 429),
    logoScale: 7.4 * clamp(room / 429, 0.4, 1.15),
  };
}
