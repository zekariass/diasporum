// Expo's default Metro config, wrapped by Sentry so release builds carry the
// debug ids Sentry needs to match uploaded source maps to crashes.
const { getSentryExpoConfig } = require("@sentry/react-native/metro");

module.exports = getSentryExpoConfig(__dirname);
