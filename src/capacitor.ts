import { Capacitor } from '@capacitor/core';
import { initPushNotifications } from './services/pushNotifications';

export const isNative = Capacitor.isNativePlatform();
export const platform = Capacitor.getPlatform(); // 'ios' | 'android' | 'web'

export async function initCapacitor(): Promise<void> {
  if (!isNative) return;

  await setStatusBarTheme(document.documentElement.classList.contains('dark'));

  try {
    const { SplashScreen } = await import('@capacitor/splash-screen');
    await SplashScreen.hide({ fadeOutDuration: 300 });
  } catch (_) {}

  // Initialise push + local notification channels (FCM registration happens here)
  initPushNotifications().catch(() => {});
}

/** Status bar in the page colour: stone with dark icons by day, near-black with light icons at night. */
export async function setStatusBarTheme(dark: boolean): Promise<void> {
  if (!isNative) return;
  try {
    const { StatusBar, Style } = await import('@capacitor/status-bar');
    await StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light });
    if (platform === 'android') await StatusBar.setBackgroundColor({ color: dark ? '#0e0e0d' : '#f7f6f3' });
  } catch (_) {}
}

export function setupBackButtonHandler(onBack: () => void): void {
  if (!isNative) return;
  import('@capacitor/app').then(({ App }) => {
    App.addListener('backButton', ({ canGoBack }) => {
      if (canGoBack) {
        window.history.back();
      } else {
        onBack();
      }
    });
  });
}
