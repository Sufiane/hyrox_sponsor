import { chooseSpotlightMode } from './capability.ts';
import type { DeviceSignals } from './capability.ts';

const CAPABLE: DeviceSignals = { webgl: true, saveData: false, hardwareConcurrency: 8, deviceMemory: 8 };

describe('chooseSpotlightMode', () => {
  describe('when the device is capable', () => {
    it('uses webgl', () => {
      expect(chooseSpotlightMode(CAPABLE)).toBe('webgl');
    });
  });

  describe('when signals are unknown', () => {
    it('uses webgl', () => {
      expect(chooseSpotlightMode({ ...CAPABLE, hardwareConcurrency: null, deviceMemory: null })).toBe('webgl');
    });
  });

  describe('when webgl is unavailable', () => {
    it('falls back to svg', () => {
      expect(chooseSpotlightMode({ ...CAPABLE, webgl: false })).toBe('svg');
    });
  });

  describe('when data saver is on', () => {
    it('falls back to svg', () => {
      expect(chooseSpotlightMode({ ...CAPABLE, saveData: true })).toBe('svg');
    });
  });

  describe('when the device has two cores or fewer', () => {
    it('falls back to svg', () => {
      expect(chooseSpotlightMode({ ...CAPABLE, hardwareConcurrency: 2 })).toBe('svg');
    });
  });

  describe('when the device has 2 GB of memory or less', () => {
    it('falls back to svg', () => {
      expect(chooseSpotlightMode({ ...CAPABLE, deviceMemory: 2 })).toBe('svg');
    });
  });
});
