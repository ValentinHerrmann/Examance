/** Hardware detection and heap monitor: probes CPU cores, device memory and WASM SIMD, and downgrades parallel pipeline processing to assembly-line mode when Chrome's heap exceeds 70%. */

export interface HardwareProfile {
  logicalCores: number;
  /** null when the browser reports none (Safari, privacy-hardened Firefox). */
  estimatedRAMGB: number | null;
  simdSupported: boolean;
  fileSystemAccessAPI: boolean;
  recommendedMode: 'parallel' | 'constrained';
}

/** Check WebAssembly SIMD support via short probe. */
function checkSimdSupport(): boolean {
  try {
    // 15-byte WASM SIMD probe module bytes
    const simdProbeBytes = new Uint8Array([
      0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123,
    ]);
    return WebAssembly.validate(simdProbeBytes);
  } catch {
    return false;
  }
}

/** Few-GB devices, and iPhones and iPads: their WebKit reports no `deviceMemory` and ends a tab far below the device's RAM. iPadOS Safari poses as a Mac; only a touch screen tells them apart, and workers cannot see it, so the main thread decides. */
export function lowMemoryDevice(): boolean {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  if (!nav) return false;
  const memory = (nav as { deviceMemory?: number }).deviceMemory;
  if (memory !== undefined) return memory <= 4;
  const ua = nav.userAgent ?? '';
  return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1);
}

/** A Mac without a touch screen (not an iPad posing as one): it has the memory, but Safari and Firefox report none. */
function macDesktop(nav: Navigator): boolean {
  return /Macintosh/.test(nav.userAgent ?? '') && (nav.maxTouchPoints ?? 0) <= 1;
}

/** Probe current browser environment hardware profile. */
export function detectHardware(): HardwareProfile {
    // `navigator` is guarded like `window`: absent under SSR/prerender and Node < 21. The conservative defaults below apply when the probe cannot run.
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const logicalCores = nav?.hardwareConcurrency || 2;
  // Rounded to powers of 2 by browsers; Safari never reports it and Firefox's privacy.resistFingerprinting omits it: null, never a guess shown as a value.
  const estimatedRAMGB = (nav as { deviceMemory?: number } | undefined)?.deviceMemory ?? null;
  const simdSupported = checkSimdSupport();
  const fileSystemAccessAPI = typeof window !== 'undefined' && 'showSaveFilePicker' in window;

  // An unknown size stays constrained (Firefox never reports one) except on a Mac, whose Safari never does either.
  const unknownLow = estimatedRAMGB === null && !(nav && macDesktop(nav));
  const isLowEnd = lowMemoryDevice() || unknownLow || logicalCores < 4;
  const recommendedMode: 'parallel' | 'constrained' = isLowEnd ? 'constrained' : 'parallel';

  return {
    logicalCores,
    estimatedRAMGB,
    simdSupported,
    fileSystemAccessAPI,
    recommendedMode,
  };
}

export type PipelineMonitorEvent = 'downgrade';

export class PipelineMonitor {
  private readonly listeners: Set<(evt: PipelineMonitorEvent) => void> = new Set();
  private isDowngraded = false;

  constructor(initialProfile?: HardwareProfile) {
    const profile = initialProfile || detectHardware();
    if (profile.recommendedMode === 'constrained') {
      this.isDowngraded = true;
    }
  }

  public on(event: PipelineMonitorEvent, callback: (evt: PipelineMonitorEvent) => void) {
    this.listeners.add(callback);
  }

  public off(event: PipelineMonitorEvent, callback: (evt: PipelineMonitorEvent) => void) {
    this.listeners.delete(callback);
  }

  /** Call after processing each scan page/group to monitor memory health. */
  public checkMemoryHealth(): void {
    if (this.isDowngraded) return;

    // Chromium only, untyped in lib.dom.
    const perfMemory = (performance as Performance & { memory?: { usedJSHeapSize?: number; jsHeapSizeLimit?: number } }).memory;
    if (perfMemory?.usedJSHeapSize && perfMemory.jsHeapSizeLimit) {
      const usageRatio = perfMemory.usedJSHeapSize / perfMemory.jsHeapSizeLimit;
      if (usageRatio > 0.7) {
        console.warn(
          `[PipelineMonitor] High memory usage detected (${(usageRatio * 100).toFixed(
            1
          )}%). Downgrading to constrained assembly-line mode.`
        );
        this.triggerDowngrade();
      }
    }
  }

  /** Explicitly trigger downgrade (e.g. on QuotaExceededError or RangeError). */
  public triggerDowngrade(): void {
    if (this.isDowngraded) return;
    this.isDowngraded = true;
    for (const listener of this.listeners) {
      listener('downgrade');
    }
  }

  public get inConstrainedMode(): boolean {
    return this.isDowngraded;
  }
}
