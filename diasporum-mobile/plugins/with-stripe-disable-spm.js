/**
 * Resolve the Stripe iOS SDK through CocoaPods instead of Swift Package
 * Manager. stripe-react-native 0.81 fetches Stripe via SPM, which requires
 * dynamic frameworks; this app links pods statically, so `pod install`
 * fails without this flag.
 *
 * Stripe has deprecated `$StripeDisableSPM`. When a Stripe update drops it,
 * switch to dynamic frameworks (expo-build-properties
 * `ios.useFrameworks: "dynamic"`) and remove this plugin.
 */
const { withPodfile } = require("expo/config-plugins");

const FLAG = "$StripeDisableSPM = true";

module.exports = function withStripeDisableSpm(config) {
  return withPodfile(config, (cfg) => {
    const podfile = cfg.modResults.contents;
    if (!podfile.includes(FLAG)) {
      cfg.modResults.contents = `# Added by plugins/with-stripe-disable-spm.js\n${FLAG}\n\n${podfile}`;
    }
    return cfg;
  });
};
