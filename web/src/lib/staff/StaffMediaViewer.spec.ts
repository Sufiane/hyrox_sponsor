import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import type { Mock } from 'vitest';
import StaffMediaViewer from './StaffMediaViewer.svelte';
import type { StaffProofApi } from './staff-proof-api.ts';
import type { StaffProofItem } from './staff-proof-types.ts';

function item(overrides: Partial<StaffProofItem> = {}): StaffProofItem {
  return {
    auctionId: 'a1',
    athleteId: 'athlete-1',
    athleteName: 'Adaeze Obi',
    raceName: 'Hyrox London',
    raceDate: '2026-12-01T09:00:00.000Z',
    zone: 'LEFT_PEC',
    bibNumber: '1234',
    mediaKey: 'sponsorship-proofs/a1/x.jpg',
    mediaKind: 'PHOTO',
    contentType: 'image/jpeg',
    sizeBytes: 2_621_440,
    submittedAt: '2026-12-05T09:00:00.000Z',
    proofDeadlineAt: '2026-12-07T12:00:00.000Z',
    ...overrides,
  };
}

function createApi(getMediaUrl: Mock<StaffProofApi['getMediaUrl']>): StaffProofApi {
  return {
    listAwaitingReview: vi.fn<StaffProofApi['listAwaitingReview']>().mockResolvedValue({
      ok: true,
      value: { items: [], pendingTotal: 0 },
    }),
    getMediaUrl,
    approve: vi.fn<StaffProofApi['approve']>().mockResolvedValue({ ok: true, value: undefined }),
    reject: vi.fn<StaffProofApi['reject']>().mockResolvedValue({ ok: true, value: undefined }),
  };
}

describe('StaffMediaViewer', () => {
  describe('while the media is loading', () => {
    it('announces loading', () => {
      const getMediaUrl = vi.fn<StaffProofApi['getMediaUrl']>().mockReturnValue(new Promise(() => undefined));

      render(StaffMediaViewer, { item: item(), api: createApi(getMediaUrl) });

      expect(screen.getByRole('status')).toHaveTextContent('Loading media...');
    });
  });

  describe('when a photo loads', () => {
    it('renders the image with a download fallback', async () => {
      const getMediaUrl = vi.fn<StaffProofApi['getMediaUrl']>().mockResolvedValue({
        ok: true,
        value: {
          url: 'https://s3.test/photo.jpg',
          expiresAt: '2026-12-06T12:05:00.000Z',
          mediaKey: 'sponsorship-proofs/a1/x.jpg',
          mediaKind: 'PHOTO',
          contentType: 'image/jpeg',
        },
      });

      render(StaffMediaViewer, { item: item(), api: createApi(getMediaUrl) });

      const image = await screen.findByAltText('Sponsorship proof');

      expect(image).toHaveAttribute('src', 'https://s3.test/photo.jpg');
      expect(image).toHaveAttribute('referrerPolicy', 'no-referrer');
      expect(screen.getByRole('link', { name: 'Download original' })).toHaveAttribute(
        'href',
        'https://s3.test/photo.jpg',
      );
      expect(screen.getByText(/PHOTO · image\/jpeg · 2\.5 MB/)).toBeInTheDocument();
      expect(screen.getByText(/Link expires/)).toBeInTheDocument();
    });
  });

  describe('when a video loads', () => {
    it('renders the player with a download fallback', async () => {
      const getMediaUrl = vi.fn<StaffProofApi['getMediaUrl']>().mockResolvedValue({
        ok: true,
        value: {
          url: 'https://s3.test/video.mov',
          expiresAt: '2026-12-06T12:05:00.000Z',
          mediaKey: 'sponsorship-proofs/a1/clip.mov',
          mediaKind: 'VIDEO',
          contentType: 'video/quicktime',
        },
      });

      render(StaffMediaViewer, {
        item: item({ mediaKind: 'VIDEO', contentType: 'video/quicktime' }),
        api: createApi(getMediaUrl),
      });

      const video = await screen.findByText((text, element) => element?.tagName === 'VIDEO' && text === '');

      expect(video).toHaveAttribute('src', 'https://s3.test/video.mov');
      expect(video).toHaveAttribute('referrerPolicy', 'no-referrer');
      expect(screen.getByRole('link', { name: 'Download original' })).toHaveAttribute(
        'href',
        'https://s3.test/video.mov',
      );
    });
  });

  describe('when the media url is not https', () => {
    it('shows the error state and never renders the url', async () => {
      const getMediaUrl = vi.fn<StaffProofApi['getMediaUrl']>().mockResolvedValue({
        ok: true,
        value: {
          url: 'http://s3.test/photo.jpg',
          expiresAt: '2026-12-06T12:05:00.000Z',
          mediaKey: 'sponsorship-proofs/a1/x.jpg',
          mediaKind: 'PHOTO',
          contentType: 'image/jpeg',
        },
      });

      render(StaffMediaViewer, { item: item(), api: createApi(getMediaUrl) });

      expect(await screen.findByRole('alert')).toHaveTextContent('We could not reach the server.');
      expect(screen.queryByAltText('Sponsorship proof')).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Download original' })).not.toBeInTheDocument();
    });

    it('rejects a javascript url', async () => {
      const getMediaUrl = vi.fn<StaffProofApi['getMediaUrl']>().mockResolvedValue({
        ok: true,
        value: {
          url: 'javascript:alert(1)',
          expiresAt: '2026-12-06T12:05:00.000Z',
          mediaKey: 'sponsorship-proofs/a1/x.jpg',
          mediaKind: 'PHOTO',
          contentType: 'image/jpeg',
        },
      });

      render(StaffMediaViewer, { item: item(), api: createApi(getMediaUrl) });

      expect(await screen.findByRole('alert')).toHaveTextContent('We could not reach the server.');
      expect(screen.queryByAltText('Sponsorship proof')).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Download original' })).not.toBeInTheDocument();
    });
  });

  describe('when the media load fails', () => {
    it('shows the message and reloads on retry', async () => {
      const getMediaUrl = vi.fn<StaffProofApi['getMediaUrl']>();
      const user = userEvent.setup();

      getMediaUrl.mockResolvedValueOnce({ ok: false, status: 404, code: 'proof_not_found' });
      getMediaUrl.mockResolvedValue({
        ok: true,
        value: {
          url: 'https://s3.test/retry.jpg',
          expiresAt: '2026-12-06T12:05:00.000Z',
          mediaKey: 'sponsorship-proofs/a1/x.jpg',
          mediaKind: 'PHOTO',
          contentType: 'image/jpeg',
        },
      });

      render(StaffMediaViewer, { item: item(), api: createApi(getMediaUrl) });

      expect(await screen.findByRole('alert')).toHaveTextContent('This proof could not be found.');
      await user.click(screen.getByRole('button', { name: 'Reload' }));

      expect(await screen.findByAltText('Sponsorship proof')).toHaveAttribute('src', 'https://s3.test/retry.jpg');
      expect(getMediaUrl).toHaveBeenCalledTimes(2);
    });
  });

  describe('when the link is near expiry', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-06T12:00:00.000Z'));
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('refetches and shows the expired state while reloading', async () => {
      let resolveFresh: (result: { ok: true; value: unknown }) => void = () => undefined;
      const getMediaUrl = vi.fn<StaffProofApi['getMediaUrl']>();

      getMediaUrl.mockResolvedValueOnce({
        ok: true,
        value: {
          url: 'https://s3.test/first.jpg',
          expiresAt: '2026-12-06T12:00:10.000Z',
          mediaKey: 'sponsorship-proofs/a1/x.jpg',
          mediaKind: 'PHOTO',
          contentType: 'image/jpeg',
        },
      });
      getMediaUrl.mockReturnValueOnce(
        new Promise((resolve) => {
          resolveFresh = (result: { ok: true; value: unknown }): void => {
            resolve(result as never);
          };
        }),
      );

      render(StaffMediaViewer, { item: item(), api: createApi(getMediaUrl) });
      await vi.advanceTimersByTimeAsync(0);

      expect(screen.getByAltText('Sponsorship proof')).toHaveAttribute('src', 'https://s3.test/first.jpg');
      await vi.advanceTimersByTimeAsync(5_000);
      await vi.advanceTimersByTimeAsync(10_000);

      expect(screen.getByText('Media link expired. Reloading...')).toBeInTheDocument();
      expect(screen.queryByAltText('Sponsorship proof')).not.toBeInTheDocument();

      resolveFresh({
        ok: true,
        value: {
          url: 'https://s3.test/fresh.jpg',
          expiresAt: '2026-12-06T12:05:15.000Z',
          mediaKey: 'sponsorship-proofs/a1/x.jpg',
          mediaKind: 'PHOTO',
          contentType: 'image/jpeg',
        },
      });
      await vi.advanceTimersByTimeAsync(0);

      expect(screen.getByAltText('Sponsorship proof')).toHaveAttribute('src', 'https://s3.test/fresh.jpg');
      expect(getMediaUrl).toHaveBeenCalledTimes(2);
    });
  });

  describe('when media is rendered', () => {
    it('does not persist or log the signed url', async () => {
      const getMediaUrl = vi.fn<StaffProofApi['getMediaUrl']>().mockResolvedValue({
        ok: true,
        value: {
          url: 'https://s3.test/secret.jpg?sig=abc',
          expiresAt: '2026-12-06T12:05:00.000Z',
          mediaKey: 'sponsorship-proofs/a1/x.jpg',
          mediaKind: 'PHOTO',
          contentType: 'image/jpeg',
        },
      });
      const setItem = vi.spyOn(Storage.prototype, 'setItem');
      const consoleLog = vi.spyOn(console, 'log').mockImplementation(() => undefined);
      const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      render(StaffMediaViewer, { item: item(), api: createApi(getMediaUrl) });
      await screen.findByAltText('Sponsorship proof');

      expect(setItem).not.toHaveBeenCalled();
      expect(consoleLog).not.toHaveBeenCalled();
      expect(consoleWarn).not.toHaveBeenCalled();
      expect(consoleError).not.toHaveBeenCalled();
      consoleLog.mockRestore();
      consoleWarn.mockRestore();
      consoleError.mockRestore();
      setItem.mockRestore();
    });
  });
});
