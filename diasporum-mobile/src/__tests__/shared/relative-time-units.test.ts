/** Hermes on iOS formats every time unit in seconds; rows must still say "2h". */
describe("relativeTime unit fallback", () => {
  const real = Intl.NumberFormat;
  afterEach(() => {
    Intl.NumberFormat = real;
    jest.resetModules();
  });

  it("ignores a formatter that converts units to seconds", () => {
    const seconds: Record<string, number> = { minute: 60, hour: 3600, day: 86400 };
    Intl.NumberFormat = function (_locale: unknown, options: { unit: string }) {
      return { format: (n: number) => `${(n * seconds[options.unit]).toLocaleString("en-US")}secs` };
    } as unknown as typeof Intl.NumberFormat;
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { relativeTime } = require("@/shared/utils/intl") as typeof import("@/shared/utils/intl");
      const now = Date.parse("2026-12-30T12:00:00Z");
      expect(relativeTime("2026-12-30T11:55:00Z", now)).toBe("5m");
      expect(relativeTime("2026-12-30T10:00:00Z", now)).toBe("2h");
      expect(relativeTime("2026-12-27T12:00:00Z", now)).toBe("3d");
    });
  });
});
