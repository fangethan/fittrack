import type { ConfigContext, ExpoConfig } from 'expo/config';

// Extends app.json with two build-time switches, read from .env.local (or the shell):
//
// USE_HEALTHKIT=1   Turn on Apple Health on iOS. Apple only lets apps that read Health be signed by a
//                   paid Apple Developer Program account ($99/yr), so it's OFF by default. With it off,
//                   the iPhone app gets weight and calories burned from Garmin instead.
//                   Android's Health Connect is free and always on.
//
// APP_ID=com.yourname.fittrack
//                   Your unique app ID. Apple won't sign "com.example" IDs.

const useHealthKit = process.env.USE_HEALTHKIT === '1';
const appId = process.env.APP_ID?.trim();

const pluginName = (p: string | [] | [string] | [string, unknown]) => (Array.isArray(p) ? p[0] : p);

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: config.name ?? 'FitTrack',
  slug: config.slug ?? 'fittrack',
  ios: { ...config.ios, bundleIdentifier: appId ?? config.ios?.bundleIdentifier },
  android: { ...config.android, package: appId ?? config.android?.package },
  plugins: (config.plugins ?? []).filter((p) => useHealthKit || pluginName(p) !== '@kingstinct/react-native-healthkit'),
  extra: { ...config.extra, healthKit: useHealthKit },
});
