import {
  swipeDecision,
  swipeDirection,
} from "@/features/matchmaking/utils/swipe-decision";

const threshold = { x: 110, y: 130 };
const release = (x: number, y: number, velocityX = 0, velocityY = 0) =>
  swipeDecision({ x, y, velocityX, velocityY }, threshold);

describe("swipe decision", () => {
  it("reads right as like, left as pass and up as later", () => {
    expect(release(120, 0)).toBe("like");
    expect(release(-120, 0)).toBe("pass");
    expect(release(0, -140)).toBe("later");
  });

  it("gives a diagonal drag the meaning of its larger movement", () => {
    expect(swipeDirection(90, -60)).toBe("like");
    expect(swipeDirection(-60, -90)).toBe("later");
    // Up is the larger movement but not far enough: it is not a like either.
    expect(release(115, -120)).toBeNull();
  });

  it("ignores a downward or short drag", () => {
    expect(swipeDirection(0, 0)).toBeNull();
    expect(release(0, 300)).toBeNull();
    expect(release(100, 0)).toBeNull();
    expect(release(0, -120)).toBeNull();
  });

  it("accepts a short quick swipe, but not a twitch", () => {
    expect(release(60, 0, 1200)).toBe("like");
    expect(release(-60, 0, -1200)).toBe("pass");
    expect(release(0, -60, 0, -1200)).toBe("later");
    expect(release(20, 0, 1200)).toBeNull();
  });

  it("springs back when the card is thrown back towards the middle", () => {
    expect(release(150, 0, -1200)).toBeNull();
    expect(release(-150, 0, 1200)).toBeNull();
    expect(release(0, -150, 0, 1200)).toBeNull();
  });
});
