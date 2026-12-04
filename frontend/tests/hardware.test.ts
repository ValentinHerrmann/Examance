import { describe, it, expect, vi, afterEach } from 'vitest';
import { detectHardware, lowMemoryDevice, PipelineMonitor } from '../src/lib/hardware/detect';

describe('Hardware Detection & Pipeline Monitor', () => {
  it('detects hardware profile correctly', () => {
    const profile = detectHardware();
    expect(profile.logicalCores).toBeGreaterThanOrEqual(1);
    expect(['parallel', 'constrained']).toContain(profile.recommendedMode);
  });

  it('falls back instead of throwing when there is no navigator global', async () => {
    // `navigator` only became a Node global in Node 21, and does not exist under SSR/prerendering either. CI pins Node 20, so an unguarded read here crashed there while passing on newer local Node versions.
    const had = 'navigator' in globalThis;
    const original = (globalThis as any).navigator;
    delete (globalThis as any).navigator;
    try {
      const profile = detectHardware();
      expect(profile.logicalCores).toBe(2);
      expect(profile.estimatedRAMGB).toBeNull();
      expect(profile.recommendedMode).toBe('constrained');
    } finally {
      if (had) (globalThis as any).navigator = original;
    }
  });

  it('triggers downgrade event when memory threshold is exceeded', () => {
    const monitor = new PipelineMonitor({
      logicalCores: 8,
      estimatedRAMGB: 8,
      simdSupported: true,
      fileSystemAccessAPI: true,
      recommendedMode: 'parallel',
    });

    let downgradeFired = false;
    monitor.on('downgrade', () => {
      downgradeFired = true;
    });

    expect(monitor.inConstrainedMode).toBe(false);

    // Trigger explicit downgrade
    monitor.triggerDowngrade();

    expect(downgradeFired).toBe(true);
    expect(monitor.inConstrainedMode).toBe(true);
  });
});

describe('lowMemoryDevice', () => {
  afterEach(() => vi.unstubAllGlobals());
  const IPAD_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';

  it('trusts deviceMemory where the browser reports it', () => {
    vi.stubGlobal('navigator', { deviceMemory: 4, userAgent: 'Chrome' });
    expect(lowMemoryDevice()).toBe(true);
    vi.stubGlobal('navigator', { deviceMemory: 8, userAgent: 'Chrome' });
    expect(lowMemoryDevice()).toBe(false);
  });

  // Regression: Safari has no deviceMemory, so iPads ran the 8 GB engine configuration and the tab crashed while compiling.
  it('treats an iPad posing as a Mac as low memory', () => {
    vi.stubGlobal('navigator', { userAgent: IPAD_UA, maxTouchPoints: 5 });
    expect(lowMemoryDevice()).toBe(true);
  });

  it('keeps a real Mac (no touch screen) at full memory', () => {
    vi.stubGlobal('navigator', { userAgent: IPAD_UA, maxTouchPoints: 0 });
    expect(lowMemoryDevice()).toBe(false);
  });

  // Regression: Safari's missing deviceMemory showed as "2 GB" and forced every Safari, Macs included, into single-worker scanning.
  it('reports unknown RAM on Safari and throttles only the iPad', () => {
    vi.stubGlobal('navigator', { userAgent: IPAD_UA, maxTouchPoints: 0, hardwareConcurrency: 8 });
    expect(detectHardware()).toMatchObject({ estimatedRAMGB: null, recommendedMode: 'parallel' });
    vi.stubGlobal('navigator', { userAgent: IPAD_UA, maxTouchPoints: 5, hardwareConcurrency: 6 });
    expect(detectHardware()).toMatchObject({ estimatedRAMGB: null, recommendedMode: 'constrained' });
  });

  it('keeps Firefox off a Mac, which reports no memory size, constrained', () => {
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0', hardwareConcurrency: 8 });
    expect(detectHardware()).toMatchObject({ estimatedRAMGB: null, recommendedMode: 'constrained' });
  });
});
