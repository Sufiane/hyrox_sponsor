import { BODY_ZONES } from '@hyrox-sponsor/shared/body-zone';
import { MODEL_BONES, ZONE_GEOMETRY } from './zone-geometry.ts';

describe('zone geometry', () => {
  it('maps every zone', () => {
    expect(Object.keys(ZONE_GEOMETRY).sort()).toEqual([...BODY_ZONES].sort());
  });

  it('keeps the total proxy count within the shader budget', () => {
    const total = BODY_ZONES.reduce((sum, zone) => sum + ZONE_GEOMETRY[zone].proxies.length, 0);

    expect(total).toBeLessThanOrEqual(10);
  });

  describe('every proxy', () => {
    it('attaches to a known bone with positive radii', () => {
      for (const zone of BODY_ZONES) {
        expect(ZONE_GEOMETRY[zone].proxies.length).toBeGreaterThan(0);

        for (const proxy of ZONE_GEOMETRY[zone].proxies) {
          expect(MODEL_BONES).toContain(proxy.bone);
          expect(proxy.radii.every((radius) => radius > 0)).toBe(true);
        }
      }
    });
  });

  describe('left and right pairs', () => {
    it('mirror across the body midline', () => {
      for (const [left, right] of [
        ['LEFT_PEC', 'RIGHT_PEC'],
        ['LEFT_ARM', 'RIGHT_ARM'],
        ['LEFT_THIGH', 'RIGHT_THIGH'],
      ] as const) {
        expect(ZONE_GEOMETRY[left].proxies[0].center[0]).toBeCloseTo(-ZONE_GEOMETRY[right].proxies[0].center[0]);
        expect(ZONE_GEOMETRY[left].focusY).toBe(ZONE_GEOMETRY[right].focusY);
      }
    });
  });

  describe('back zones', () => {
    it('face away from the camera', () => {
      for (const zone of ['UPPER_BACK', 'LOWER_BACK', 'ASS'] as const) {
        expect(ZONE_GEOMETRY[zone].outward[2]).toBeLessThan(0);
        expect(ZONE_GEOMETRY[zone].focusAzimuth).toBeCloseTo(Math.PI);
      }
    });
  });
});
