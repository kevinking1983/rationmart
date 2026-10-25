// Test builds (eas.json "test" profile sets APP_VARIANT=test) install beside the real app:
// own name, package id and link scheme, so testers can keep both on one phone.
//
// Push on Android builds needs Firebase: GOOGLE_SERVICES_JSON is an EAS "file" environment variable
// holding google-services.json (infra/test-env/README.md, step 6). Local development works without it.
module.exports = ({ config }) => {
  if (process.env.GOOGLE_SERVICES_JSON) config = { ...config, android: { ...config.android, googleServicesFile: process.env.GOOGLE_SERVICES_JSON } };
  if (process.env.APP_VARIANT !== "test") return config;
  return {
    ...config,
    name: `${config.name} Test`,
    scheme: `${config.scheme}-test`,
    ios: { ...config.ios, bundleIdentifier: `${config.ios.bundleIdentifier}.test` },
    android: { ...config.android, package: `${config.android.package}.test` },
  };
};
