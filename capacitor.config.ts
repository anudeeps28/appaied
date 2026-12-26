import type { CapacitorConfig } from '@capacitor/cli';

/** The App Store and Play Store apps. They carry their own copy of the phone page (`npm run build:store`). */
const config: CapacitorConfig = {
  appId: 'io.github.anudeeps28.appaied',
  appName: 'AppAIed',
  webDir: 'out/store',
  backgroundColor: '#0F2E2A',
  android: { path: 'mobile/android' },
  ios: { path: 'mobile/ios', contentInset: 'never' },
  plugins: { SystemBars: { style: 'DARK' /* Light clock and icons, over the green. */ }, PushNotifications: { presentationOptions: ['banner', 'list', 'sound'] } },
};
export default config;
