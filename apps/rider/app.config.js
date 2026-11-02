// Builds for another system can install beside this app: APP_ID_SUFFIX (for example ".beta") is
// added to the Android package, the iOS bundle id and the link scheme (dots as dashes), and
// APP_NAME_SUFFIX (for example " Beta") to the name on the phone. Without them: the real app.
//
// Push on Android builds needs Firebase: GOOGLE_SERVICES_JSON is an EAS "file" environment variable
// holding google-services.json (docs/TODO.md, section D). Local development works without it.
//
// Microphone and speech recognition: for the rider assistant only (spoken commands such as "picked up"
// or "mark delivered", each confirmed on screen). It listens only while the rider holds the microphone
// button with the app open. expo-speech-recognition and expo-speech are native code: the app must be
// rebuilt (EAS) for them; older builds simply show no microphone.
const permissionPlugins = [
  [
    "expo-speech-recognition",
    {
      microphonePermission: "RATION Delivery uses the microphone when you tap it to say a command (\"picked up\", \"mark delivered\"). It listens only while the app is open and you have tapped the microphone.",
      speechRecognitionPermission: "RATION Delivery turns what you say into text, on your phone where it can, to show the step for you to confirm.",
      // Google's speech service, so Android phones without it as the default can still listen.
      androidSpeechServicePackages: ["com.google.android.googlequicksearchbox", "com.google.android.as"],
    },
  ],
];

module.exports = ({ config }) => {
  config = { ...config, plugins: [...(config.plugins ?? []), ...permissionPlugins] };
  if (process.env.GOOGLE_SERVICES_JSON) config = { ...config, android: { ...config.android, googleServicesFile: process.env.GOOGLE_SERVICES_JSON } };
  const idSuffix = process.env.APP_ID_SUFFIX ?? "";
  const nameSuffix = process.env.APP_NAME_SUFFIX ?? "";
  if (idSuffix && !/^(\.[a-z][a-z0-9]*)+$/.test(idSuffix)) throw new Error(`APP_ID_SUFFIX must look like ".beta" (got "${idSuffix}")`);
  if (!idSuffix && !nameSuffix) return config;
  return {
    ...config,
    name: `${config.name}${nameSuffix}`,
    scheme: `${config.scheme}${idSuffix.replace(/\./g, "-")}`,
    ios: { ...config.ios, bundleIdentifier: `${config.ios.bundleIdentifier}${idSuffix}` },
    android: { ...config.android, package: `${config.android.package}${idSuffix}` },
  };
};
