import { render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import Countdown from './Countdown.svelte';

const TARGET = '2999-01-01T12:10:00.000Z';
const TARGET_MS = Date.parse(TARGET);

async function advance(ms: number): Promise<void> {
  vi.advanceTimersByTime(ms);
  await tick();
}

describe('Countdown', () => {
  let nowMs: number;

  beforeEach(() => {
    vi.useFakeTimers();
    nowMs = TARGET_MS - 600_000;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('when rendered', () => {
    beforeEach(() => {
      render(Countdown, { targetIso: TARGET, offsetMs: 0, label: 'Closes in', now: () => nowMs });
    });

    it('shows the remaining time visibly', () => {
      expect(screen.getByText('10m 00s')).toBeInTheDocument();
      expect(screen.getByText('Closes in')).toBeInTheDocument();
    });

    it('hides the ticking text from assistive tech', () => {
      expect(screen.getByText('10m 00s')).toHaveAttribute('aria-hidden', 'true');
    });

    it('exposes a polite timer region', () => {
      expect(screen.getByRole('timer')).toHaveAttribute('aria-live', 'polite');
    });
  });

  describe('when a second passes', () => {
    it('updates the visible text', async () => {
      render(Countdown, { targetIso: TARGET, offsetMs: 0, label: 'Closes in', now: () => nowMs });
      nowMs += 1000;
      await advance(1000);

      expect(screen.getByText('09m 59s')).toBeInTheDocument();
    });
  });

  describe('when ticks do not cross a mark', () => {
    it('does not announce', async () => {
      render(Countdown, { targetIso: TARGET, offsetMs: 0, label: 'Closes in', now: () => nowMs + 5000 });
      await advance(3000);

      expect(screen.getByRole('timer')).toHaveTextContent(/^Closes in:\s*$/);
    });
  });

  describe('when a minute mark is reached', () => {
    it('announces it once', async () => {
      nowMs = TARGET_MS - 301_000;
      render(Countdown, { targetIso: TARGET, offsetMs: 0, label: 'Closes in', now: () => nowMs });
      nowMs += 1000;
      await advance(1000);

      expect(screen.getByRole('timer')).toHaveTextContent('5 minutes remaining');
    });
  });

  describe('when the clock offset is set', () => {
    it('uses it to correct the remaining time', () => {
      render(Countdown, { targetIso: TARGET, offsetMs: 60_000, label: 'Closes in', now: () => nowMs });

      expect(screen.getByText('09m 00s')).toBeInTheDocument();
    });
  });

  describe('when the target has passed', () => {
    it('shows Closing', () => {
      render(Countdown, { targetIso: TARGET, offsetMs: 0, label: 'Closes in', now: () => TARGET_MS + 1000 });

      expect(screen.getByText('Closing')).toBeInTheDocument();
    });
  });

  describe('when unmounted', () => {
    it('clears its interval', () => {
      const view = render(Countdown, { targetIso: TARGET, offsetMs: 0, label: 'Closes in', now: () => nowMs });

      view.unmount();

      expect(vi.getTimerCount()).toBe(0);
    });
  });
});
