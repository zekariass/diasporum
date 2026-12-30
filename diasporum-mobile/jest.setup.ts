import { configure } from '@testing-library/react-native';

// Screens render noticeably slower while the whole suite runs in parallel or
// on a cold transform cache; the 1 s default for findBy*/waitFor (and Jest's
// 5 s per-test limit, raised in package.json) made journey tests flaky.
configure({ asyncUtilTimeout: 5000 });

// @sentry/react-native pulls in ESM-only @sentry/core, and the app only needs
// these few calls: a no-op stand-in keeps every screen test free of it.
jest.mock('@sentry/react-native', () => ({
  init: jest.fn(),
  setUser: jest.fn(),
  captureException: jest.fn(),
  wrap: (component: unknown) => component,
}));

// Google Mobile Ads is a native module. Screens only start it when the server
// sends a Google ad slot; this stand-in never loads an ad unless a test says so.
jest.mock('react-native-google-mobile-ads', () => {
  const React = jest.requireActual('react');
  const Pass = ({ children }: { children?: unknown }) => children ?? null;
  return {
    __esModule: true,
    default: () => ({ initialize: jest.fn(async () => []) }),
    AdsConsent: { gatherConsent: jest.fn(async () => ({ canRequestAds: true })) },
    useNativeAd: jest.fn(() => ({ status: 'idle', nativeAd: null, error: null })),
    NativeAdView: ({ children, testID }: { children?: unknown; testID?: string }) =>
      React.createElement(jest.requireActual('react-native').View, { testID }, children),
    NativeAsset: Pass,
    NativeMediaView: () => null,
    NativeAssetType: {
      ADVERTISER: 'advertiser', BODY: 'body', CALL_TO_ACTION: 'callToAction', HEADLINE: 'headline',
      ICON: 'icon', IMAGE: 'image', MEDIA: 'media', PRICE: 'price', STORE: 'store', STAR_RATING: 'starRating',
    },
  };
});
