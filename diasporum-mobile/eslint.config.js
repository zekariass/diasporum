// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

/** Theme tokens kept only as aliases; new code uses the semantic names. */
const RETIRED_TOKENS = {
  primary: 'brand',
  primarySurface: 'brandSubtle',
  primaryPressed: 'brandPressed',
  onPrimary: 'textOnBrand',
};

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*'],
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/__tests__/**', 'src/constants/**'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...Object.entries(RETIRED_TOKENS).map(([name, use]) => ({
          selector: `MemberExpression[object.name='theme'][property.name='${name}']`,
          message: `theme.${name} is a retired alias — use theme.${use}.`,
        })),
        {
          // Alert.alert is the platform dialog (Android caps it at 3 buttons).
          selector: "CallExpression[callee.object.name='Alert'][callee.property.name='alert']",
          message: 'Use appAlert from @/shared/components/alert-host (themed, no button limit).',
        },
      ],
    },
  },
]);
