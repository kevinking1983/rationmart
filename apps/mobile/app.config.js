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
      photosPermission: "RationMart uses your photos so you can send a picture of your shopping list, a product you want, or a problem with an order.",
      cameraPermission: "RationMart uses the camera so you can photograph your shopping list, a product you want to find, or a problem with an order. Photos for the shopping assistant are read and not kept.",
      microphonePermission: false,
    },
  ],
  [
    "expo-speech-recognition",
    {
      microphonePermission: "RationMart uses the microphone when you talk to the shopping assistant (tap the microphone, or say \"Hey RationMart\" if you switched it on). It listens only while the app is open on your screen.",
      speechRecognitionPermission: "RationMart turns what you say to the shopping assistant into text, on your phone where it can, to find items for your cart. You confirm every item.",
      // Google's speech service, so Android phones without it as the default can still listen.
      androidSpeechServicePackages: ["com.google.android.googlequicksearchbox", "com.google.android.as"],
    },
  ],
];

// Website links that open in the app (Android app links): shared product and order links on the
// system's website (APP_LINK_HOST, e.g. rationmart.in, set in the EAS environment by the runner's
// app-keys) open here when the app is installed, on the website otherwise. The website proves the
// link with /.well-known/assetlinks.json (the app's package and signing fingerprint). Without
// APP_LINK_HOST there are no app links (development builds). Takes effect from the next app build.
const appLinks = (host) => {
  if (!host) return [];
  if (!/^[a-z0-9.-]+(:[0-9]+)?$/i.test(host)) throw new Error(`APP_LINK_HOST must be a host name like rationmart.in (got "${host}")`);
  return [
    {
      action: "VIEW",
      autoVerify: true,
      data: [
        { scheme: "https", host, pathPrefix: "/product/" },
        { scheme: "https", host, pathPrefix: "/account/orders/" },
      ],
      category: ["BROWSABLE", "DEFAULT"],
    },
  ];
};

// The server address and the public app key go into every request the app makes. A copy with
// characters a request cannot carry (a masked "eyJhbGci••••" saved as the key in Expo's settings,
// found 25 Nov 2026: every request failed and the app said "No internet") stops the build here with
// a clear message instead of making a broken app. Values come from the EAS environment or .env.
const checkPublicSettings = (env) => {
  for (const name of ["EXPO_PUBLIC_SUPABASE_URL", "EXPO_PUBLIC_SUPABASE_ANON_KEY"]) {
    const value = env[name];
    if (value && !/^[\x21-\x7e]+$/.test(value)) {
      throw new Error(`${name} has characters a request cannot carry (a masked copy such as "eyJhbGci•••", a space or a line break). Run node test-system/run.mjs app-keys (or npm run prod -- app-keys): it stores the real value in Expo by itself.`);
    }
  }
};

module.exports = ({ config }) => {
  checkPublicSettings(process.env);
  config = { ...config, plugins: [...(config.plugins ?? []), ...permissionPlugins] };
  const links = appLinks(process.env.APP_LINK_HOST ?? "");
  if (links.length) config = { ...config, android: { ...config.android, intentFilters: [...(config.android.intentFilters ?? []), ...links] } };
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
