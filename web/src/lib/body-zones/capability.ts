export type SpotlightMode = 'webgl' | 'svg';

export interface DeviceSignals {
  webgl: boolean;
  saveData: boolean;
  hardwareConcurrency: number | null;
  deviceMemory: number | null;
}

export function hasWebGl(): boolean {
  try {
    const canvas = document.createElement('canvas');

    return canvas.getContext('webgl2') != null;
  } catch {
    return false;
  }
}

export function readDeviceSignals(): DeviceSignals {
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { saveData?: boolean };
  };

  return {
    webgl: hasWebGl(),
    saveData: nav.connection?.saveData === true,
    hardwareConcurrency: nav.hardwareConcurrency ?? null,
    deviceMemory: nav.deviceMemory ?? null,
  };
}

export function chooseSpotlightMode(signals: DeviceSignals): SpotlightMode {
  if (!signals.webgl || signals.saveData) {
    return 'svg';
  }

  if (signals.hardwareConcurrency != null && signals.hardwareConcurrency <= 2) {
    return 'svg';
  }

  if (signals.deviceMemory != null && signals.deviceMemory <= 2) {
    return 'svg';
  }

  return 'webgl';
}

export function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
