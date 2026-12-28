import { fireEvent, render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import StaffSignedImage from './StaffSignedImage.svelte';
import type { ApiResult } from '../../results/api-result.ts';

interface Signed {
  url: string;
  expiresAt: string;
}

function signed(url: string, expiresInMs: number): ApiResult<Signed> {
  return { ok: true, value: { url, expiresAt: new Date(Date.now() + expiresInMs).toISOString() } };
}

const FAR_MS = 600_000;

describe('StaffSignedImage', () => {
  describe('while loading', () => {
    it('shows a status message', () => {
      render(StaffSignedImage, { load: () => new Promise(() => undefined), alt: 'Bib photo' });

      expect(screen.getByRole('status')).toHaveTextContent('Loading image...');
    });
  });

  describe('when the image loads', () => {
    beforeEach(async () => {
      render(StaffSignedImage, {
        load: vi.fn().mockResolvedValue(signed('https://cdn.test/a.jpg', FAR_MS)),
        alt: 'Bib photo',
      });
      await screen.findByRole('img', { name: 'Bib photo' });
    });

    it('shows the image', () => {
      expect(screen.getByRole('img', { name: 'Bib photo' })).toHaveAttribute('src', 'https://cdn.test/a.jpg');
    });

    it('always offers Open original', () => {
      expect(screen.getByRole('link', { name: 'Open original' })).toHaveAttribute('href', 'https://cdn.test/a.jpg');
    });
  });

  describe('when the image element errors', () => {
    it('shows fallback text and keeps Open original', async () => {
      render(StaffSignedImage, {
        load: vi.fn().mockResolvedValue(signed('https://cdn.test/a.jpg', FAR_MS)),
        alt: 'Bib photo',
      });
      await fireEvent.error(await screen.findByRole('img', { name: 'Bib photo' }));

      expect(screen.getByText(/could not be displayed/)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Open original' })).toBeInTheDocument();
    });
  });

  describe('when loading fails', () => {
    it('alerts and reloads on demand', async () => {
      const load = vi
        .fn()
        .mockResolvedValueOnce({ ok: false, status: 500, code: 'x' })
        .mockResolvedValueOnce(signed('https://cdn.test/a.jpg', FAR_MS));

      render(StaffSignedImage, { load, alt: 'Bib photo' });
      expect(await screen.findByRole('alert')).toHaveTextContent('The image could not be loaded.');

      await userEvent.click(screen.getByRole('button', { name: 'Reload' }));

      expect(await screen.findByRole('img', { name: 'Bib photo' })).toBeInTheDocument();
    });
  });

  describe('when the url is not https', () => {
    it('rejects it', async () => {
      render(StaffSignedImage, {
        load: vi.fn().mockResolvedValue(signed('http://cdn.test/a.jpg', FAR_MS)),
        alt: 'Bib photo',
      });

      expect(await screen.findByRole('alert')).toBeInTheDocument();
      expect(screen.queryByRole('img')).not.toBeInTheDocument();
    });
  });

  describe('when the link is about to expire', () => {
    beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
    afterEach(() => vi.useRealTimers());

    it('refreshes before expiry', async () => {
      const load = vi
        .fn()
        .mockResolvedValueOnce(signed('https://cdn.test/a.jpg', 30_000))
        .mockResolvedValue(signed('https://cdn.test/b.jpg', FAR_MS));

      render(StaffSignedImage, { load, alt: 'Bib photo' });
      await screen.findByRole('img', { name: 'Bib photo' });
      await vi.advanceTimersByTimeAsync(5_100);

      expect(load).toHaveBeenCalledTimes(2);
      expect(screen.getByRole('img', { name: 'Bib photo' })).toHaveAttribute('src', 'https://cdn.test/b.jpg');
    });
  });

  describe('when refreshing keeps failing', () => {
    beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
    afterEach(() => vi.useRealTimers());

    it('retries once then stops until the user reloads', async () => {
      const load = vi
        .fn()
        .mockResolvedValueOnce(signed('https://cdn.test/a.jpg', 30_000))
        .mockResolvedValue({ ok: false, code: 'request_failed' });

      render(StaffSignedImage, { load, alt: 'Bib photo' });
      await screen.findByRole('img', { name: 'Bib photo' });
      await vi.advanceTimersByTimeAsync(30_000);

      expect(load).toHaveBeenCalledTimes(3);
      expect(await screen.findByRole('button', { name: 'Reload' })).toBeInTheDocument();
    });
  });
});
