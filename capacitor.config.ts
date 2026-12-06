import type { CapacitorConfig } from "@capacitor/cli";

/**
 * Capacitor loads the live Next.js deployment in a WebView (not a static export).
 * Override with CAPACITOR_SERVER_URL when pointing a build at another host.
 * Leave the URL unprefixed; next-intl redirects `/` to the right locale.
 */
const serverUrl =
  process.env.CAPACITOR_SERVER_URL ?? "https://alwaysgrowingahead.com/";

const config: CapacitorConfig = {
  appId: "uk.co.alwaysgrowingahead.app",
  appName: "alwaysgrowingahead",
  webDir: "capacitor-web",
  server: {
    url: serverUrl,
    cleartext: serverUrl.startsWith("http://"),
  },
  plugins: {
    PushNotifications: {
      presentationOptions: ["badge", "sound", "alert"],
    },
  },
};

export default config;
