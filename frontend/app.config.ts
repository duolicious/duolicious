import { ExpoConfig } from 'expo/config';
import { AndroidConfig, ConfigPlugin, withAndroidManifest } from 'expo/config-plugins';

// In SDK 46 and lower, use the following import instead:
// import { ExpoConfig } from '@expo/config-types';

const DEEP_LINK_HOSTNAME = 'get.duolicious.app';

const SCREENSHOT_MODE = process.env.DUO_SCREENSHOT_MODE === '1';

const config: ExpoConfig = {
  name: 'Duolicious',
  slug: 'duolicious',
  // Registers an intent filter for `app.duolicious://` so Android can
  // dispatch the Google OAuth redirect (`app.duolicious:/oauthredirect`)
  // back into the app. expo-auth-session's Google provider derives the
  // redirect URI from the package name, so the scheme must match.
  scheme: 'app.duolicious',
  version: "33.1.4",
  orientation: "portrait",
  userInterfaceStyle: "automatic",
  icon: './assets/icon.png',
  updates: {
    fallbackToCacheTimeout: 0
  },
  assetBundlePatterns: [
    "**/*"
  ],
  extra: {
    eas: {
      projectId: "a756e088-c07a-4034-b9c5-51f50139ac21"
    },
    apiUrl: process.env.DUO_API_URL,
    chatUrl: process.env.DUO_CHAT_URL,
    imagesUrl: process.env.DUO_IMAGES_URL,
    audioUrl: process.env.DUO_AUDIO_URL,
    statusUrl: process.env.DUO_STATUS_URL,
    livenessPageUrl: process.env.DUO_LIVENESS_PAGE_URL,
    kidPublishableKey: process.env.DUO_KID_PUBLISHABLE_KEY,
    kidFrontendApiUrl: process.env.DUO_KID_FRONTEND_API_URL,
    inviteUrl: process.env.DUO_INVITE_URL,
    partnerUrl: process.env.DUO_PARTNER_URL,
    webVersion: process.env.DUO_WEB_VERSION,
    screenshotMode: SCREENSHOT_MODE,
    klipyApiKey: process.env.DUO_KLIPY_API_KEY,
    notificationIconUrl: process.env.NOTIFICATION_ICON_URL,
    notificationSoundUrl: process.env.NOTIFICATION_SOUND_URL,
    webPushVapidPublicKey: process.env.DUO_WEB_PUSH_VAPID_PUBLIC_KEY,
    googleIosClientId: process.env.DUO_GOOGLE_IOS_CLIENT_ID,
    googleAndroidClientId: process.env.DUO_GOOGLE_ANDROID_CLIENT_ID,
    googleWebClientId: process.env.DUO_GOOGLE_WEB_CLIENT_ID,
    appleWebClientId: process.env.DUO_APPLE_WEB_CLIENT_ID,
    appleRedirectUri: process.env.DUO_APPLE_REDIRECT_URI,
    appleAndroidReturnUrl: process.env.DUO_APPLE_ANDROID_RETURN_URL,
    deepLinkHostname: DEEP_LINK_HOSTNAME,
  },
  web: {
    favicon: "./assets/favicon.png"
  },
  ios: {
    bundleIdentifier: "app.duolicious",
    supportsTablet: false,
    // App Store Guideline 4.8 requires Sign In with Apple alongside any
    // other third-party sign-in option. The capability is added by the
    // expo-apple-authentication plugin below.
    usesAppleSignIn: true,
    associatedDomains: [`applinks:${DEEP_LINK_HOSTNAME}`],
    appStoreUrl: "https://apps.apple.com/us/app/duolicious-dating-app/id6499066647",
    infoPlist: {
      NSMicrophoneUsageDescription: "This app uses the microphone to capture audio for updating and sharing on your profile.",
      NSCameraUsageDescription: "This app uses the camera to do a face check for verifying your profile.",
      ITSAppUsesNonExemptEncryption: false
    },
  },
  android: {
    googleServicesFile: "./google-services.json",
    package: "app.duolicious",
    adaptiveIcon: {
      foregroundImage: "./assets/adaptive-icon.png",
      backgroundColor: "#7700ff"
    },
    intentFilters: [
      {
        action: "VIEW",
        autoVerify: true,
        data: [
          {
            scheme: "https",
            host: DEEP_LINK_HOSTNAME
          }
        ],
        category: ["BROWSABLE", "DEFAULT"]
      }
    ],
    playStoreUrl: "https://play.google.com/store/apps/details?id=app.duolicious",
    permissions: [
      'android.permission.CAMERA',
    ],
    blockedPermissions: [
      'android.permission.READ_MEDIA_IMAGES',
      'android.permission.READ_MEDIA_VIDEO',
    ],
  },
  plugins: [
    "expo-apple-authentication",
    "expo-image-picker",
    [
      "expo-location",
      {
        locationWhenInUsePermission: "Duolicious uses your location to fill in the city on your profile so people nearby can find you.",
        isAndroidBackgroundLocationEnabled: false,
        isIosBackgroundLocationEnabled: false,
      }
    ],
    "expo-secure-store",
    [
      "expo-notifications",
      {
        "icon": "./assets/notification.png",
        "color": "#7700ff",
        "sounds": [
          "./assets/audio/notification.mp3"
        ]
      }
    ],
    [
      "expo-splash-screen",
      {
        backgroundColor: "#7700ff",
        image: "./assets/splash.png",
        imageWidth: 300,
      }
    ],
    "expo-image",
    "expo-web-browser",
    "expo-asset",
    [
      "expo-audio",
      {
        enableBackgroundPlayback: false,
      }
    ],
    [
      "expo-navigation-bar",
      {
        style: "dark",
      }
    ],
    [
      "expo-build-properties",
      {
        android: {
          usesCleartextTraffic: process.env.DUO_API_URL?.startsWith('http:'),
        },
        ios: {
          enableSceneSupport: true,
        },
      }
    ],
  ],
};

const withoutGwpAsan: ConfigPlugin = (config) =>
  withAndroidManifest(config, (config) => {
    AndroidConfig.Manifest.getMainApplicationOrThrow(config.modResults)
      .$['android:gwpAsanMode'] = 'never';
    return config;
  });

export default withoutGwpAsan(config);
