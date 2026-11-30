import type { ExpoConfig } from 'expo/config';

/**
 * Expo configuration as TypeScript so build-time values can come from the
 * environment. Firebase web config is read at runtime from EXPO_PUBLIC_*
 * variables (see src/services/firebase/config.ts), not duplicated here.
 */
const config: ExpoConfig = {
  name: 'SafeHer',
  slug: 'safeher',
  version: '0.1.0',
  orientation: 'portrait',
  scheme: 'safeher',
  userInterfaceStyle: 'automatic',
  icon: './assets/images/icon.png',

  android: {
    // Must match the package registered in Firebase (google-services.json).
    // A mismatch makes FCM fail at runtime with no useful error.
    package: 'com.shubhamsomwanshi11.safeher',
    // Android-native Firebase config, used for Cloud Messaging in a dev or
    // production build. The Firebase JS SDK does not read this file — it reads
    // the EXPO_PUBLIC_FIREBASE_* variables from .env.
    googleServicesFile: './google-services.json',
    adaptiveIcon: {
      backgroundColor: '#F3F4F7',
      foregroundImage: './assets/images/android-icon-foreground.png',
      backgroundImage: './assets/images/android-icon-background.png',
      monochromeImage: './assets/images/android-icon-monochrome.png',
    },
    // Permissions are added in the phase that first needs them, so a build
    // never requests more than the features it actually ships.
    // Phase 3: location for emergency events, notifications for the active alert.
    permissions: [
      'ACCESS_COARSE_LOCATION',
      'ACCESS_FINE_LOCATION',
      'POST_NOTIFICATIONS',
      // Phase 6: distress keyword detection.
      'RECORD_AUDIO',
      // Sends the emergency alert without opening the messaging app. Requested
      // at runtime, and only when the user turns automatic sending on.
      'SEND_SMS',
    ],
  },

  web: { output: 'static', favicon: './assets/images/favicon.png' },

  plugins: [
    'expo-router',
    [
      // Required for emergency session recording. Without this plugin the build
      // gets RECORD_AUDIO (declared above) but *not* the microphone foreground
      // service — so on Android 14+ the OS cuts the mic the moment SafeHer
      // leaves the foreground, which during an emergency is immediately: the
      // messaging app opens, or the phone goes into a pocket.
      'expo-audio',
      {
        microphonePermission:
          'SafeHer records audio only while an emergency is active, so there is a record of what happened. Nothing is recorded before an emergency is confirmed.',
        // The whole point of the recording is that it survives the screen being
        // locked and the user running for help.
        enableBackgroundRecording: true,
        // Evidence is only ever played back inside the app, so the media
        // playback service and its permission are not needed.
        enableBackgroundPlayback: false,
      },
    ],
    [
      'expo-location',
      {
        locationAlwaysAndWhenInUsePermission:
          'SafeHer uses your location only when an emergency is triggered, so your trusted contacts know where to find you.',
        locationWhenInUsePermission:
          'SafeHer uses your location only when an emergency is triggered, so your trusted contacts know where to find you.',
        isAndroidBackgroundLocationEnabled: false,
      },
    ],
    'expo-notifications',
    'expo-sqlite',
    [
      'expo-speech-recognition',
      {
        microphonePermission:
          'SafeHer listens for distress keywords while monitoring is on. Speech is matched on your device and never uploaded.',
        speechRecognitionPermission:
          'SafeHer matches what you say against a short list of distress keywords. Nothing you say is stored or sent anywhere.',
        androidSpeechServicePackages: ['com.google.android.googlequicksearchbox'],
      },
    ],
    [
      'expo-splash-screen',
      {
        backgroundColor: '#F3F4F7',
        dark: { backgroundColor: '#101118' },
        image: './assets/images/splash-icon.png',
        imageWidth: 96,
      },
    ],
  ],

  experiments: { typedRoutes: true, reactCompiler: true },

  // EAS project link. Added by hand rather than by `eas init`, which cannot edit
  // a dynamic app.config.ts.
  extra: {
    eas: { projectId: 'e17d9b40-085b-431c-9546-7e5e77c32d4b' },
  },
};

export default config;
