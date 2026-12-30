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
