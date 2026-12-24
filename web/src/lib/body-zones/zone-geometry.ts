import type { BodyZone } from '@hyrox-sponsor/shared/body-zone';

export type Vec3 = readonly [number, number, number];

export interface ZoneProxy {
  bone: string;
  center: Vec3;
  radii: Vec3;
}

export interface ZoneGeometry {
  proxies: readonly ZoneProxy[];
  outward: Vec3;
  focusY: number;
  focusAzimuth: number;
}

export const MODEL_BONES = [
  'pelvis',
  'spine_01',
  'spine_02',
  'spine_03',
  'upperarm_l',
  'upperarm_r',
  'thigh_l',
  'thigh_r',
] as const;

export const ZONE_GEOMETRY: Record<BodyZone, ZoneGeometry> = {
  LEFT_PEC: {
    proxies: [{ bone: 'spine_03', center: [0.09, 1.33, 0.11], radii: [0.1, 0.085, 0.07] }],
    outward: [0, 0, 1],
    focusY: 1.34,
    focusAzimuth: -0.25,
  },
  RIGHT_PEC: {
    proxies: [{ bone: 'spine_03', center: [-0.09, 1.33, 0.11], radii: [0.1, 0.085, 0.07] }],
    outward: [0, 0, 1],
    focusY: 1.34,
    focusAzimuth: 0.25,
  },
  UPPER_BACK: {
    proxies: [{ bone: 'spine_03', center: [0, 1.32, -0.15], radii: [0.17, 0.13, 0.08] }],
    outward: [0, 0, -1],
    focusY: 1.33,
    focusAzimuth: Math.PI,
  },
  LOWER_BACK: {
    proxies: [{ bone: 'spine_02', center: [0, 1.1, -0.11], radii: [0.14, 0.095, 0.08] }],
    outward: [0, 0, -1],
    focusY: 1.1,
    focusAzimuth: Math.PI,
  },
  LEFT_ARM: {
    proxies: [{ bone: 'upperarm_l', center: [0.34, 1.455, -0.075], radii: [0.15, 0.12, 0.12] }],
    outward: [0.8, 0, 0.2],
    focusY: 1.3,
    focusAzimuth: -0.6,
  },
  RIGHT_ARM: {
    proxies: [{ bone: 'upperarm_r', center: [-0.34, 1.455, -0.075], radii: [0.15, 0.12, 0.12] }],
    outward: [-0.8, 0, 0.2],
    focusY: 1.3,
    focusAzimuth: 0.6,
  },
  LEFT_THIGH: {
    proxies: [{ bone: 'thigh_l', center: [0.105, 0.76, -0.03], radii: [0.115, 0.22, 0.14] }],
    outward: [0.3, 0, 0.9],
    focusY: 0.78,
    focusAzimuth: -0.3,
  },
  RIGHT_THIGH: {
    proxies: [{ bone: 'thigh_r', center: [-0.105, 0.76, -0.03], radii: [0.115, 0.22, 0.14] }],
    outward: [-0.3, 0, 0.9],
    focusY: 0.78,
    focusAzimuth: 0.3,
  },
  ASS: {
    proxies: [
      { bone: 'pelvis', center: [0.065, 0.92, -0.13], radii: [0.08, 0.09, 0.08] },
      { bone: 'pelvis', center: [-0.065, 0.92, -0.13], radii: [0.08, 0.09, 0.08] },
    ],
    outward: [0, 0, -1],
    focusY: 0.93,
    focusAzimuth: Math.PI,
  },
};
