/**
 * Share links: web links on the site when EXPO_PUBLIC_SITE_URL is set, the
 * app's own diasporummobile:// links otherwise; and the reverse mapping for
 * web links the OS hands to the app.
 */
import { optionalHttpsOrigin, siteUrl } from "@/core/config/site-url";
import { eventShareUrl, inviteShareUrl, postShareUrl } from "@/core/linking/share-links";
import { sharedLinkPath } from "@/core/linking/shared-link-path";
import { redirectSystemPath } from "@/app/+native-intent";

const ID = "3f2b8c1e-5d4a-4b6c-9e8f-0a1b2c3d4e5f";
const SITE = "https://diasporum.example";

describe("optionalHttpsOrigin", () => {
  it("keeps only the origin of an http(s) URL", () => {
    expect(optionalHttpsOrigin(" https://diasporum.example/some/path/ ")).toBe(SITE);
    expect(optionalHttpsOrigin("http://localhost:3000")).toBe("http://localhost:3000");
  });

  it("is empty when unset, invalid or not http(s)", () => {
    expect(optionalHttpsOrigin(undefined)).toBe("");
    expect(optionalHttpsOrigin("   ")).toBe("");
    expect(optionalHttpsOrigin("not a url")).toBe("");
    expect(optionalHttpsOrigin("diasporummobile://posts")).toBe("");
  });

  it("reads EXPO_PUBLIC_SITE_URL each time", () => {
    const before = process.env.EXPO_PUBLIC_SITE_URL;
    process.env.EXPO_PUBLIC_SITE_URL = `${SITE}/`;
    expect(siteUrl()).toBe(SITE);
    process.env.EXPO_PUBLIC_SITE_URL = before;
  });
});

describe("share links", () => {
  it("point at the site when it is set", () => {
    expect(postShareUrl(ID, SITE)).toBe(`${SITE}/p/${ID}`);
    expect(eventShareUrl(ID, SITE)).toBe(`${SITE}/events/${ID}`);
    expect(inviteShareUrl(ID, SITE)).toBe(`${SITE}/invite?c=${ID}`);
    expect(inviteShareUrl(null, SITE)).toBe(`${SITE}/invite`);
  });

  it("fall back to app links without a site", () => {
    expect(postShareUrl(ID, "")).toBe(`diasporummobile://posts/${ID}`);
    expect(eventShareUrl(ID, "")).toBe(`diasporummobile://events/${ID}`);
    expect(inviteShareUrl(ID, "")).toBe(`diasporummobile://community/${ID}`);
    expect(inviteShareUrl(undefined, "")).toBe("diasporummobile://");
  });

  it("encode ids", () => {
    expect(postShareUrl("a/b?c", SITE)).toBe(`${SITE}/p/a%2Fb%3Fc`);
  });
});

describe("sharedLinkPath", () => {
  it("maps the site's share paths onto app routes", () => {
    expect(sharedLinkPath(`${SITE}/p/${ID}`)).toBe(`/posts/${ID}`);
    expect(sharedLinkPath(`/p/${ID}`)).toBe(`/posts/${ID}`);
    expect(sharedLinkPath(`${SITE}/events/${ID}?utm=x`)).toBe(`/events/${ID}`);
    expect(sharedLinkPath(`${SITE}/invite?c=${ID}`)).toBe(`/community/${ID}`);
    expect(sharedLinkPath(`${SITE}/invite`)).toBe("/");
  });

  it("sends a bad invite to home and leaves other paths alone", () => {
    expect(sharedLinkPath(`${SITE}/invite?c=<script>`)).toBe("/");
    expect(sharedLinkPath(`${SITE}/p/not-a-uuid`)).toBe(`${SITE}/p/not-a-uuid`);
    expect(sharedLinkPath("/settings")).toBe("/settings");
    expect(sharedLinkPath(`diasporummobile://posts/${ID}`)).toBe(`diasporummobile://posts/${ID}`);
  });

  it("is what the app does with links the OS opens it with", () => {
    expect(redirectSystemPath({ path: `${SITE}/p/${ID}`, initial: true })).toBe(`/posts/${ID}`);
    expect(redirectSystemPath({ path: "/explore", initial: false })).toBe("/explore");
  });
});
