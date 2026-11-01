// Builds for another system can install beside this app: APP_ID_SUFFIX (for example ".beta") is
// added to the Android package, the iOS bundle id and the link scheme (dots as dashes), and
// APP_NAME_SUFFIX (for example " Beta") to the name on the phone. Without them: the real app.
//
// Push on Android builds needs Firebase: GOOGLE_SERVICES_JSON is an EAS "file" environment variable
// holding google-services.json (docs/TODO.md, section D). Local development works without it.
//
// Camera, photos, microphone and speech recognition: what each is for, in the words the phone shows
// when it asks. The microphone and speech recognition are for the shopping assistant only, and
// "Hey RATION" listens only while the app is open on screen and only after the customer switches it
// on. expo-speech-recognition is native code: the app must be rebuilt (EAS) for it, and for expo-speech.
const permissionPlugins = [
  [
    "expo-image-picker",
    {
      photosPermission: "RATION uses your photos so you can send a picture of your shopping list, a product you want, or a problem with an order.",
      cameraPermission: "RATION uses the camera so you can photograph your shopping list, a product you want to find, or a problem with an order. Photos for the shopping assistant are read and not kept.",
      microphonePermission: false,
    },
  ],
  [
    "expo-speech-recognition",
    {
      microphonePermission: "RATION uses the microphone when you talk to the shopping assistant (tap the microphone, or say \"Hey RATION\" if you switched it on). It listens only while the app is open on your screen.",
      speechRecognitionPermission: "RATION turns what you say to the shopping assistant into text, on your phone where it can, to find items for your cart. You confirm every item.",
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
