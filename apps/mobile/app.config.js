// Test builds (eas.json "test" profile sets APP_VARIANT=test) install beside the real app:
// own name, package id and link scheme, so testers can keep both on one phone.
module.exports = ({ config }) => {
  if (process.env.APP_VARIANT !== "test") return config;
  return {
    ...config,
    name: `${config.name} Test`,
    scheme: `${config.scheme}-test`,
    ios: { ...config.ios, bundleIdentifier: `${config.ios.bundleIdentifier}.test` },
    android: { ...config.android, package: `${config.android.package}.test` },
  };
};
