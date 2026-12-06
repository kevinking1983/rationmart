// Builds for another system can install beside this app: APP_ID_SUFFIX (for example ".beta") is
// added to the Android package, the iOS bundle id and the link scheme (dots as dashes), and
// APP_NAME_SUFFIX (for example " Beta") to the name on the phone. Without them: the real app.
//
// Push on Android builds needs Firebase: GOOGLE_SERVICES_JSON is an EAS "file" environment variable
// holding google-services.json (docs/TODO.md, section D). Local development works without it.
//
// Camera, photos, microphone and speech recognition: what each is for, in the words the phone shows
// when it asks. The microphone and speech recognition are for the shopping assistant only, and
// the wake word "Mira" listens only while the app is open on screen and only after the customer switches
// it on. expo-speech-recognition is native code: the app must be rebuilt (EAS) for it, and for expo-speech.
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
      microphonePermission: "RationMart uses the microphone when you talk to the shopping assistant (tap the microphone, or say \"Mira\" if you switched it on). It listens only while the app is open on your screen.",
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
        // forothers build (0120): a shared order and "Ask them for their location" (the next app build;
        // until then the website's page opens the app through its own scheme, ration://).
        { scheme: "https", host, pathPrefix: "/track/" },
        { scheme: "https", host, pathPrefix: "/where/" },
        // m-account build: a family cart invite (/family/join?code=...), from the next app build too.
        { scheme: "https", host, pathPrefix: "/family/" },
        // sources build (0190): a poster's, leaflet's or message's labelled link keeps its label in the app (the next
        // app build; until then it opens the website, which keeps it for the website).
        { scheme: "https", host, pathPrefix: "/from/" },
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

// The Play Store build (eas.json profile "play", apps build 27 Nov 2026): only the real app, on the
// production server, with nothing for testers. EAS names the profile (EAS_BUILD_PROFILE) when it
// reads this file, on the computer that starts the build and again on Expo's build computer
// (EAS_BUILD), where the production environment's values are all there. A wrong value stops the
// build here instead of reaching Google's reviewers.
const LOCAL_HOST = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.0\.0\.0|\[?::1\]?)|\.local$|\.lan$/i;
const playBuildProblems = (env) => {
  const problems = [];
  if (env.APP_ID_SUFFIX || env.APP_NAME_SUFFIX) problems.push("APP_ID_SUFFIX / APP_NAME_SUFFIX are set: the Play Store build is the real app, not a copy for another system");
  if (env.EXPO_PUBLIC_TEST_NUMBERS === "on") problems.push("EXPO_PUBLIC_TEST_NUMBERS is on: test numbers and the \"Test build\" lines are for the test apps only");
  if (env.EXPO_PUBLIC_PAYMENT_PROVIDER === "mock" || env.EXPO_PUBLIC_MOCK_GATEWAY_URL) problems.push("the test payment gateway (EXPO_PUBLIC_PAYMENT_PROVIDER=mock or EXPO_PUBLIC_MOCK_GATEWAY_URL) is set");
  const api = env.EXPO_PUBLIC_SUPABASE_URL ?? "";
  if (api) {
    let host = "";
    try {
      host = new URL(api).hostname;
    } catch {
      host = "";
    }
    if (!/^https:\/\//.test(api) || !host || LOCAL_HOST.test(host)) problems.push(`EXPO_PUBLIC_SUPABASE_URL is ${api}: the Play Store build talks to production's public https address (npm run prod -- app-keys stores it)`);
  } else if (env.EAS_BUILD === "true") problems.push("EXPO_PUBLIC_SUPABASE_URL is missing from Expo's production environment (npm run prod -- app-keys stores it)");
  return problems;
};
const checkPlayBuild = (env) => {
  if (env.EAS_BUILD_PROFILE !== "play") return;
  const problems = playBuildProblems(env);
  if (problems.length) throw new Error(`The Play Store build stopped: ${problems.join("; ")}.`);
};

module.exports = ({ config }) => {
  checkPublicSettings(process.env);
  checkPlayBuild(process.env);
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

// For the tests (scripts/play-build.test.mjs).
module.exports.playBuildProblems = playBuildProblems;
