import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import type { Mock } from 'vitest';
import type { BodyZone } from '@hyrox-sponsor/shared/body-zone';
import BodyZoneSpotlight from './BodyZoneSpotlight.svelte';
import Host from './BodyZoneSpotlightHost.test.svelte';
import type { SpotlightSceneOptions } from './spotlight-scene.ts';
import type { SpotlightZone } from './zone-data.ts';

const capability = vi.hoisted(() => ({ mode: 'svg' as 'svg' | 'webgl' }));
const sceneInstances = vi.hoisted(() => ({ list: [] as unknown[], failLoad: false }));

vi.mock('./capability.ts', () => ({
  readDeviceSignals: (): object => ({}),
  chooseSpotlightMode: (): string => capability.mode,
  prefersReducedMotion: (): boolean => false,
}));

vi.mock('./spotlight-scene.ts', () => ({
  SpotlightScene: class {
    readonly options: SpotlightSceneOptions;
    readonly setZones = vi.fn();
    readonly setSelected = vi.fn();
    readonly setView = vi.fn();
    readonly setLook = vi.fn();
    readonly rotateBy = vi.fn();
    readonly dispose = vi.fn();
    readonly load = vi.fn(async (): Promise<void> => {
      if (sceneInstances.failLoad) {
        throw new Error('load_failed');
      }
    });

    constructor(options: SpotlightSceneOptions) {
      this.options = options;
      sceneInstances.list.push(this);
    }
  },
}));

interface FakeScene {
  options: SpotlightSceneOptions;
  setZones: ReturnType<typeof vi.fn>;
  setSelected: ReturnType<typeof vi.fn>;
  setView: ReturnType<typeof vi.fn>;
  setLook: ReturnType<typeof vi.fn>;
  rotateBy: ReturnType<typeof vi.fn>;
  dispose: ReturnType<typeof vi.fn>;
  load: ReturnType<typeof vi.fn>;
}

const SPONSORED: SpotlightZone[] = [{ zone: 'LEFT_PEC', availability: 'sponsored', sponsorName: 'Nordic Fuel' }];
const HELD: SpotlightZone[] = [{ zone: 'LEFT_ARM', availability: 'held', sponsorName: null }];

function lastScene(): FakeScene {
  return sceneInstances.list[sceneInstances.list.length - 1] as FakeScene;
}

describe('BodyZoneSpotlight', () => {
  beforeEach(() => {
    capability.mode = 'svg';
    sceneInstances.list = [];
    sceneInstances.failLoad = false;
  });

  describe('when webgl is unavailable', () => {
    beforeEach(() => {
      render(BodyZoneSpotlight, { zones: SPONSORED });
    });

    it('renders the svg fallback and no canvas host', () => {
      expect(screen.getByTestId('body-zone-svg')).toBeInTheDocument();
      expect(screen.queryByTestId('body-zone-canvas')).not.toBeInTheDocument();
      expect(sceneInstances.list).toHaveLength(0);
    });

    it('lists all nine zones as buttons with accessible names', () => {
      expect(screen.getAllByRole('button', { name: /, (front|back), / })).toHaveLength(9);
      expect(screen.getByRole('button', { name: 'Left pec, front, Sponsored by Nordic Fuel' })).toBeInTheDocument();
    });

    describe('when a zone button is pressed', () => {
      beforeEach(async () => {
        await userEvent.click(screen.getByRole('button', { name: 'Upper back, back, Available' }));
      });

      it('marks it pressed and announces its status', () => {
        expect(screen.getByRole('button', { name: 'Upper back, back, Available' })).toHaveAttribute(
          'aria-pressed',
          'true',
        );
        expect(screen.getByRole('status')).toHaveTextContent('Upper back: Available');
      });

      it('switches to the back view', () => {
        expect(screen.getByRole('button', { name: 'Back' })).toHaveAttribute('aria-pressed', 'true');
      });
    });

    describe('when a pressed zone is pressed again', () => {
      beforeEach(async () => {
        const button = screen.getByRole('button', { name: 'Left arm, front, Available' });
        await userEvent.click(button);
        await userEvent.click(button);
      });

      it('clears the selection', () => {
        expect(screen.getByRole('status')).toHaveTextContent('');
      });
    });

    it('offers no rotate controls', () => {
      expect(screen.queryByRole('button', { name: 'Rotate left' })).not.toBeInTheDocument();
    });
  });

  describe('when webgl is available', () => {
    beforeEach(() => {
      capability.mode = 'webgl';
    });

    describe('when the scene loads', () => {
      beforeEach(async () => {
        render(BodyZoneSpotlight, { zones: SPONSORED });
        await waitFor(() => expect(screen.getByTestId('body-zone-spotlight')).toHaveAttribute('data-phase', 'ready'));
      });

      it('mounts the canvas host and loads the zones', () => {
        expect(screen.getByTestId('body-zone-canvas')).toBeInTheDocument();
        expect(lastScene().load).toHaveBeenCalledOnce();
        expect(lastScene().options.modelUrl).toBe('/models/athlete-body.glb');
        expect(lastScene().options.look).toBe('scan');
      });

      it('offers rotate controls', async () => {
        await userEvent.click(screen.getByRole('button', { name: 'Rotate right' }));

        expect(lastScene().rotateBy).toHaveBeenCalledWith(0.45);
      });

      describe('when a zone button is pressed', () => {
        beforeEach(async () => {
          await userEvent.click(screen.getByRole('button', { name: 'Right thigh, front, Available' }));
        });

        it('focuses the scene on that zone', () => {
          expect(lastScene().setSelected).toHaveBeenLastCalledWith('RIGHT_THIGH');
        });
      });

      describe('when the scene reports a tap on a zone', () => {
        beforeEach(async () => {
          lastScene().options.onSelect('LEFT_ARM');
          await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Left arm: Available'));
        });

        it('selects the zone in the list', () => {
          expect(screen.getByRole('button', { name: 'Left arm, front, Available' })).toHaveAttribute(
            'aria-pressed',
            'true',
          );
        });
      });

      describe('when the scan look is toggled off', () => {
        beforeEach(async () => {
          await userEvent.click(screen.getByRole('button', { name: 'Scan look' }));
        });

        it('switches the scene to the solid look', () => {
          expect(lastScene().setLook).toHaveBeenLastCalledWith('solid');
        });
      });

      describe('when the view is switched', () => {
        beforeEach(async () => {
          await userEvent.click(screen.getByRole('button', { name: 'Back' }));
        });

        it('turns the scene', () => {
          expect(lastScene().setView).toHaveBeenCalledWith('back');
        });
      });

      describe('when the device turns out too slow', () => {
        beforeEach(async () => {
          lastScene().options.onSlow(12);
          await waitFor(() => expect(screen.getByTestId('body-zone-spotlight')).toHaveAttribute('data-phase', 'svg'));
        });

        it('disposes the scene and shows the svg fallback', () => {
          expect(lastScene().dispose).toHaveBeenCalled();
          expect(screen.getByTestId('body-zone-svg')).toBeInTheDocument();
        });
      });

      describe('when the component unmounts', () => {
        it('disposes the scene', async () => {
          const scene = lastScene();
          const { unmount } = render(BodyZoneSpotlight);
          await waitFor(() => expect(sceneInstances.list.length).toBeGreaterThan(1));
          unmount();

          expect(scene.dispose).not.toHaveBeenCalled();
          expect(lastScene().dispose).toHaveBeenCalled();
        });
      });
    });

    describe('when the model fails to load', () => {
      beforeEach(async () => {
        sceneInstances.failLoad = true;
        render(BodyZoneSpotlight);
        await waitFor(() => expect(screen.getByTestId('body-zone-spotlight')).toHaveAttribute('data-phase', 'svg'));
      });

      it('falls back to svg and disposes the partial scene', () => {
        expect(screen.getByTestId('body-zone-svg')).toBeInTheDocument();
        expect(lastScene().dispose).toHaveBeenCalled();
      });
    });
  });

  describe('when a zone is held', () => {
    describe('when webgl is unavailable', () => {
      beforeEach(() => {
        render(BodyZoneSpotlight, { zones: HELD });
      });

      it('names it as a held leading bid in the list', () => {
        expect(screen.getByRole('button', { name: 'Left arm, front, Leading bid held' })).toBeInTheDocument();
      });

      it('gives the svg region the held fill', () => {
        const fills = Array.from(screen.getByTestId('body-zone-svg').querySelectorAll('path[role="presentation"]')).map(
          (path) => path.getAttribute('fill'),
        );

        expect(fills).toContain('#b45309');
      });
    });

    describe('when webgl is available', () => {
      beforeEach(async () => {
        capability.mode = 'webgl';
        render(BodyZoneSpotlight, { zones: HELD });
        await waitFor(() => expect(screen.getByTestId('body-zone-spotlight')).toHaveAttribute('data-phase', 'ready'));
      });

      it('passes held to the scene', () => {
        expect(lastScene().setZones).toHaveBeenCalledWith(
          expect.arrayContaining([expect.objectContaining({ zone: 'LEFT_ARM', availability: 'held' })]),
        );
      });
    });
  });

  describe('when selected is bound by the parent', () => {
    describe('when a zone button is pressed', () => {
      let onselect: Mock<(zone: BodyZone | null) => void>;

      beforeEach(async () => {
        capability.mode = 'webgl';
        onselect = vi.fn<(zone: BodyZone | null) => void>();
        render(Host, { onselect });
        await waitFor(() => expect(screen.getByTestId('body-zone-spotlight')).toHaveAttribute('data-phase', 'ready'));
        await userEvent.click(screen.getByRole('button', { name: 'Right thigh, front, Available' }));
      });

      it('updates the parent value', () => {
        expect(screen.getByTestId('parent-selected')).toHaveTextContent('RIGHT_THIGH');
      });

      it('focuses the scene', () => {
        expect(lastScene().setSelected).toHaveBeenLastCalledWith('RIGHT_THIGH');
      });

      it('notifies onselect with the zone', () => {
        expect(onselect).toHaveBeenLastCalledWith('RIGHT_THIGH');
      });

      describe('when the same zone is pressed again', () => {
        beforeEach(async () => {
          await userEvent.click(screen.getByRole('button', { name: 'Right thigh, front, Available' }));
        });

        it('notifies onselect with null', () => {
          expect(onselect).toHaveBeenLastCalledWith(null);
          expect(screen.getByTestId('parent-selected')).toHaveTextContent('none');
        });
      });

      describe('when the view is switched', () => {
        beforeEach(async () => {
          await userEvent.click(screen.getByRole('button', { name: 'Back' }));
        });

        it('clears the selection and notifies', () => {
          expect(screen.getByTestId('parent-selected')).toHaveTextContent('none');
          expect(onselect).toHaveBeenLastCalledWith(null);
        });
      });
    });

    describe('when the parent changes the value', () => {
      beforeEach(async () => {
        capability.mode = 'webgl';
        render(Host);
        await waitFor(() => expect(screen.getByTestId('body-zone-spotlight')).toHaveAttribute('data-phase', 'ready'));
        await userEvent.click(screen.getByRole('button', { name: 'Parent picks lower back' }));
      });

      it('follows in the status line and the scene', async () => {
        await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Lower back: Available'));

        expect(lastScene().setSelected).toHaveBeenLastCalledWith('LOWER_BACK');
      });
    });
  });
});
