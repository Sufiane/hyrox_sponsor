import { BODY_ZONES } from '@hyrox-sponsor/shared/body-zone';
import {
  AVAILABLE_SPOTLIGHT_ZONES,
  ZONE_VIEW,
  normalizeZones,
  spotlightZonesFromProfile,
  zoneAccessibleName,
  zoneStatusText,
} from './zone-data.ts';

describe('zone data', () => {
  describe('AVAILABLE_SPOTLIGHT_ZONES', () => {
    it('covers all nine sponsorable zones as available', () => {
      expect(AVAILABLE_SPOTLIGHT_ZONES.map((entry) => entry.zone)).toEqual([...BODY_ZONES]);
      expect(AVAILABLE_SPOTLIGHT_ZONES.every((entry) => entry.availability === 'available')).toBe(true);
    });
  });

  describe('ZONE_VIEW', () => {
    it('assigns a view to every zone', () => {
      expect(Object.keys(ZONE_VIEW).sort()).toEqual([...BODY_ZONES].sort());
    });

    it('puts back zones on the back view', () => {
      expect(ZONE_VIEW.UPPER_BACK).toBe('back');
      expect(ZONE_VIEW.LOWER_BACK).toBe('back');
      expect(ZONE_VIEW.ASS).toBe('back');
    });
  });

  describe('zoneStatusText', () => {
    describe('when the zone is sponsored', () => {
      it('names the sponsor', () => {
        expect(zoneStatusText({ zone: 'LEFT_PEC', availability: 'sponsored', sponsorName: 'Nordic Fuel' })).toBe(
          'Sponsored by Nordic Fuel',
        );
      });
    });

    describe('when the zone is sponsored without a name', () => {
      it('says sponsored', () => {
        expect(zoneStatusText({ zone: 'LEFT_PEC', availability: 'sponsored', sponsorName: null })).toBe('Sponsored');
      });
    });

    describe('when the zone is held', () => {
      it('says the leading bid is held', () => {
        expect(zoneStatusText({ zone: 'LEFT_PEC', availability: 'held', sponsorName: null })).toBe('Leading bid held');
      });
    });

    describe('when the zone is available', () => {
      it('says available', () => {
        expect(zoneStatusText({ zone: 'LEFT_PEC', availability: 'available', sponsorName: null })).toBe('Available');
      });
    });
  });

  describe('zoneAccessibleName', () => {
    it('combines label, view and status', () => {
      expect(zoneAccessibleName({ zone: 'UPPER_BACK', availability: 'available', sponsorName: null })).toBe(
        'Upper back, back, Available',
      );
    });
  });

  describe('zoneAccessibleName for a held zone', () => {
    it('includes the held status', () => {
      expect(zoneAccessibleName({ zone: 'LEFT_ARM', availability: 'held', sponsorName: null })).toBe(
        'Left arm, front, Leading bid held',
      );
    });
  });

  describe('spotlightZonesFromProfile', () => {
    it('maps state to availability with no sponsor name', () => {
      expect(
        spotlightZonesFromProfile([
          { zone: 'LEFT_PEC', state: 'held' },
          { zone: 'ASS', state: 'sponsored' },
        ]),
      ).toEqual([
        { zone: 'LEFT_PEC', availability: 'held', sponsorName: null },
        { zone: 'ASS', availability: 'sponsored', sponsorName: null },
      ]);
    });
  });

  describe('normalizeZones', () => {
    describe('when only some zones are supplied', () => {
      it('fills the rest as available in canonical order', () => {
        const result = normalizeZones([{ zone: 'ASS', availability: 'sponsored', sponsorName: 'Volt Gym' }]);

        expect(result.map((entry) => entry.zone)).toEqual([...BODY_ZONES]);
        expect(result.find((entry) => entry.zone === 'ASS')?.sponsorName).toBe('Volt Gym');
        expect(result.find((entry) => entry.zone === 'LEFT_ARM')?.availability).toBe('available');
      });
    });
  });
});
