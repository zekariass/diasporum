/** The globe screens at the size they were drawn, and on other phones. */
import { COUNTRY_POINTS } from "@/features/globe/data/country-points";
import { LAND_MASK, POINT_COUNT } from "@/features/globe/data/land-mask";
import { easeInOut, midpoint, shortestTurn, smoothStep } from "@/features/globe/geometry";
import {
  accountLayout,
  communityLayout,
  countriesLayout,
  joinedLayout,
  nameLayout,
  ORBIT_WIDTH,
  screenLayout,
  splashLayout,
  waitingLayout,
  welcomeLayout,
  type GlobeFrame,
} from "@/features/globe/layout";
import { cameraFor, CORRIDORS, countryPoint, isSmall, moveDuration } from "@/features/globe/scenes";

const DRAWN: GlobeFrame = { width: 390, height: 844, top: 47, bottom: 34 };
const PHONES: [string, GlobeFrame][] = [
  ["iPhone 14", DRAWN],
  ["iPhone 17", { width: 402, height: 874, top: 62, bottom: 34 }],
  ["iPhone 17 Pro Max", { width: 440, height: 956, top: 62, bottom: 34 }],
  ["iPhone SE", { width: 375, height: 667, top: 20, bottom: 0 }],
  ["Android, gestures", { width: 360, height: 800, top: 36, bottom: 24 }],
  ["Android, buttons", { width: 412, height: 915, top: 28, bottom: 48 }],
  ["small Android", { width: 360, height: 640, top: 24, bottom: 48 }],
];

describe("at the drawn size", () => {
  it("puts everything exactly where it was drawn", () => {
    expect(screenLayout(DRAWN)).toMatchObject({ headerTop: 54, titleTop: 112, bottom: 40, footerTop: 724, drop: 0 });
    expect(splashLayout(DRAWN)).toEqual({ globe: { y: 380, radius: 165 }, logoY: 422, nameTop: 584, lineTop: 636 });
    expect(welcomeLayout(DRAWN)).toEqual({ labelTop: 412, contentTop: 464, globe: { y: 236, radius: 168 } });
    expect(nameLayout(DRAWN)).toMatchObject({ previewTop: 316, fieldsTop: 392, lift: 0, globe: { y: 236, radius: 66 } });
    expect(countriesLayout(DRAWN)).toEqual({ contentTop: 508, globe: { y: 326, radius: 158 } });
    expect(communityLayout(DRAWN)).toEqual({ contentTop: 412, lightY: 236, crowdScale: 1, fadeTop: 96, fadeBottom: 400 });
    expect(joinedLayout(DRAWN)).toEqual({ bottom: 48, textTop: 476, logoY: 296, logoScale: 7.4 });
  });
});

describe.each(PHONES)("on %s", (_, frame) => {
  const { headerBottom, titleBottom, footerTop } = screenLayout(frame);

  it("keeps the globe inside its band and the screen", () => {
    const bands: [{ y: number; radius: number }, number, number][] = [
      [welcomeLayout(frame).globe, frame.top, welcomeLayout(frame).labelTop],
      [countriesLayout(frame).globe, titleBottom, countriesLayout(frame).contentTop],
    ];
    // With no room above the live name the globe leaves the screen altogether.
    const name = nameLayout(frame);
    if (name.globe.y > 0) bands.push([name.globe, titleBottom, name.previewTop]);
    else expect(name.globe.y + name.globe.radius).toBeLessThan(0);
    for (const [globe, top, bottom] of bands) {
      expect(globe.y - globe.radius).toBeGreaterThanOrEqual(top);
      expect(globe.y + globe.radius).toBeLessThanOrEqual(bottom);
      expect(globe.radius).toBeLessThanOrEqual(frame.width / 2);
      expect(globe.radius).toBeGreaterThan(20);
    }
  });

  it("leaves room for the text above the buttons", () => {
    expect(nameLayout(frame).fieldsTop + 252).toBeLessThanOrEqual(footerTop);
    expect(countriesLayout(frame).contentTop + 180).toBeLessThanOrEqual(footerTop);
    expect(communityLayout(frame).contentTop + 256).toBeLessThanOrEqual(footerTop);
    expect(communityLayout(frame).lightY).toBeGreaterThan(headerBottom);
    expect(waitingLayout(frame).contentTop).toBeLessThan(frame.height / 2);
    expect(joinedLayout(frame).logoY - 17 * joinedLayout(frame).logoScale).toBeGreaterThan(frame.top);
  });

  it.each([260, 480, 560, 700])("fits the globe above a sign-in form %i tall", (formHeight) => {
    const { gap, globe } = accountLayout(frame, formHeight, false);
    const { headerTop, bottom } = screenLayout(frame);
    expect(gap).toBeGreaterThanOrEqual(8);
    const inHeader = globe.y < headerBottom;
    expect(globe.y - globe.radius).toBeGreaterThanOrEqual(inHeader ? headerTop : headerBottom);
    expect(globe.y + globe.radius).toBeLessThanOrEqual(inHeader ? headerBottom : headerBottom + gap);
    // The orbit is wider than the globe.
    expect(globe.radius * ORBIT_WIDTH + 20).toBeLessThan(frame.width / 2);
    if (!inHeader) expect(headerBottom + gap + formHeight).toBeCloseTo(frame.height - bottom);
  });

  it("moves the sign-in globe into the header while typing", () => {
    const { gap, globe } = accountLayout(frame, 260, true);
    expect(gap).toBe(8);
    expect(globe.y + globe.radius).toBeLessThan(headerBottom);
  });

  it("lifts the fields clear of the keyboard", () => {
    const keyboardTop = frame.height - 300;
    const layout = nameLayout(frame, 252, keyboardTop);
    expect(layout.fieldsTop - layout.lift + 252).toBeLessThanOrEqual(keyboardTop);
    expect(layout.typing).toBe(true);
  });
});

describe("camera", () => {
  const { ET, GB } = COUNTRY_POINTS;

  it("turns towards the middle of the two countries", () => {
    const [lat, lon] = midpoint(ET, GB);
    const camera = cameraFor({ kind: "countries", from: ET, home: GB }, DRAWN);
    expect(camera.lat).toBeCloseTo(lat * 0.55);
    expect(camera.lon).toBeCloseTo(lon - 24);
    expect(cameraFor({ kind: "countries", from: ET, home: null }, DRAWN).lon).toBe(ET[1]);
  });

  it("puts the home light where the community screen expects it", () => {
    const camera = cameraFor({ kind: "community", from: ET, home: GB }, DRAWN);
    const above = camera.radius * Math.sin(((GB[0] - camera.lat) * Math.PI) / 180);
    expect(camera.y - above).toBeCloseTo(communityLayout(DRAWN).lightY);
    expect(camera.lon).toBe(GB[1]);
  });

  it("only turns into the logo at the end, and keeps turning on the name screen", () => {
    expect(cameraFor({ kind: "joined", from: ET, home: GB }, DRAWN).world).toBe(0);
    expect(cameraFor({ kind: "idle" }, DRAWN).world).toBe(1);
    expect(cameraFor({ kind: "name" }, DRAWN).lon).toBeNull();
    expect(cameraFor({ kind: "account", formHeight: 480, typing: false }, DRAWN).lon).toBeNull();
    expect([isSmall("name"), isSmall("account"), isSmall("welcome")]).toEqual([true, true, false]);
  });

  it("works without known countries", () => {
    expect(countryPoint("zz")).toBeNull();
    expect(countryPoint(undefined)).toBeNull();
    expect(countryPoint("gb")).toEqual(GB);
    for (const kind of ["countries", "community", "waiting", "joined"] as const) {
      const camera = cameraFor({ kind, from: null, home: null }, DRAWN);
      expect(Number.isFinite(camera.lat) && Number.isFinite(camera.y)).toBe(true);
    }
  });

  it("moves at the drawn pace", () => {
    expect(moveDuration({ kind: "welcome", corridor: 0 }, "splash")).toBe(1400);
    expect(moveDuration({ kind: "welcome", corridor: 1 }, "welcome")).toBe(1300);
    expect(moveDuration({ kind: "account", formHeight: 480, typing: true }, "account")).toBe(320);
    expect(moveDuration({ kind: "joined", from: null, home: null }, "community")).toBe(1700);
  });
});

describe("geometry and data", () => {
  it("eases, and turns the short way round", () => {
    expect([easeInOut(-1), easeInOut(0.5), easeInOut(2)]).toEqual([0, 0.5, 1]);
    expect([smoothStep(0, 1, -1), smoothStep(0, 1, 0.5), smoothStep(0, 1, 2)]).toEqual([0, 0.5, 1]);
    expect(shortestTurn(170, -170)).toBe(20);
    expect(shortestTurn(-170, 170)).toBe(-20);
    expect(shortestTurn(0, 725)).toBe(5);
  });

  it("has one bit per point and valid coordinates", () => {
    expect(LAND_MASK).toMatch(new RegExp(`^[0-9a-f]{${POINT_COUNT / 4}}$`));
    for (const [lat, lon] of [...Object.values(COUNTRY_POINTS), ...CORRIDORS.flatMap((c) => [c.from, c.to])]) {
      expect(Math.abs(lat)).toBeLessThanOrEqual(90);
      expect(Math.abs(lon)).toBeLessThanOrEqual(180);
    }
  });
});
