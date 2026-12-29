// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/svelte';
import HardwareProfileCard from '../../src/lib/components/scanning/HardwareProfileCard.svelte';
import { translate } from '../../src/lib/i18n';

afterEach(cleanup);
const hwProfile = { logicalCores: 8, estimatedRAMGB: 16, simdSupported: true, fileSystemAccessAPI: true, recommendedMode: 'parallel' } as const;

it('keeps the device details behind the info icon unless the device limits processing', () => {
  render(HardwareProfileCard, { hwProfile });
  expect(screen.getByRole('button', { name: translate('scanning.hardwareCard.title') })).toBeTruthy();
  expect(screen.queryByText(/16 GB/)).toBeNull();
  cleanup();
  render(HardwareProfileCard, { hwProfile, inConstrainedMode: true });
  expect(screen.getByText(/16 GB/)).toBeTruthy();
  expect(screen.getByText(translate('scanning.hardwareCard.modeConstrained'))).toBeTruthy();
});
