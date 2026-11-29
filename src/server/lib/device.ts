/**
 * A coarse description of the browser and system a session was signed in from (S39, D-227): only
 * a browser family and an operating system family, taken from the User-Agent header when the session is
 * made. The header itself is never stored (it can carry a version and model number that single a
 * device out), and no IP address is kept with a session.
 */
export const DEVICE_BROWSERS = ['chrome', 'edge', 'firefox', 'safari', 'opera', 'samsung', 'other'] as const;
export const DEVICE_SYSTEMS = ['windows', 'macos', 'ios', 'android', 'chromeos', 'linux', 'other'] as const;
export type DeviceBrowser = (typeof DEVICE_BROWSERS)[number];
export type DeviceSystem = (typeof DEVICE_SYSTEMS)[number];
export interface DeviceInfo {
  browser: DeviceBrowser | null;
  os: DeviceSystem | null;
}

/** Order matters: Edge, Opera and Samsung Internet also say "Chrome"; every iOS browser says "Safari". */
export function describeDevice(userAgent: string | null | undefined): DeviceInfo {
  const ua = (userAgent ?? '').slice(0, 512);
  if (!ua) return { browser: null, os: null };
  const browser: DeviceBrowser | null = /\b(?:Edg|EdgA|EdgiOS|Edge)\//u.test(ua)
    ? 'edge'
    : /\b(?:OPR|OPT|Opera)\b/u.test(ua)
      ? 'opera'
      : /SamsungBrowser\//u.test(ua)
        ? 'samsung'
        : /\b(?:Firefox|FxiOS)\//u.test(ua)
          ? 'firefox'
          : /\b(?:Chrome|CriOS|Chromium)\//u.test(ua)
            ? 'chrome'
            : /\bSafari\//u.test(ua)
              ? 'safari'
              : 'other';
  const os: DeviceSystem | null = /\b(?:iPhone|iPad|iPod)\b/u.test(ua)
    ? 'ios'
    : /\bAndroid\b/u.test(ua)
      ? 'android'
      : /\bCrOS\b/u.test(ua)
        ? 'chromeos'
        : /\bWindows\b/u.test(ua)
          ? 'windows'
          : /\bMac OS X\b|\bMacintosh\b/u.test(ua)
            ? 'macos'
            : /\bLinux\b|\bX11\b/u.test(ua)
              ? 'linux'
              : 'other';
  return { browser, os };
}
