import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import ShareButton from './ShareButton.svelte';
import { whatsappUrl, xIntentUrl } from './share-links.ts';

const PROPS = {
  url: 'https://example.com/athletes/ath_1',
  title: 'Sam K. on Hyrox Sponsor',
  text: 'Sponsor Sam K.',
};

function stubNavigator(share: unknown, writeText: unknown): void {
  vi.stubGlobal('navigator', { ...navigator, share, clipboard: writeText ? { writeText } : undefined });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ShareButton', () => {
  describe('when the browser supports the Web Share API', () => {
    let share: ReturnType<typeof vi.fn>;

    beforeEach(() => {
      share = vi.fn().mockResolvedValue(undefined);
      stubNavigator(share, undefined);
      render(ShareButton, PROPS);
    });

    it('shares title, text and url on click', async () => {
      await userEvent.click(screen.getByRole('button', { name: 'Share' }));

      expect(share).toHaveBeenCalledTimes(1);
      expect(share).toHaveBeenCalledWith({ title: PROPS.title, text: PROPS.text, url: PROPS.url });
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    });

    describe('when the user dismisses the sheet', () => {
      beforeEach(() => {
        share.mockRejectedValue(new DOMException('cancelled', 'AbortError'));
      });

      it('stays closed', async () => {
        await userEvent.click(screen.getByRole('button', { name: 'Share' }));

        expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
      });
    });

    describe('when sharing fails for another reason', () => {
      beforeEach(() => {
        share.mockRejectedValue(new DOMException('denied', 'NotAllowedError'));
      });

      it('opens the fallback panel', async () => {
        await userEvent.click(screen.getByRole('button', { name: 'Share' }));

        expect(await screen.findByRole('textbox')).toHaveValue(PROPS.url);
      });

      describe('when the panel is open after the failure', () => {
        beforeEach(async () => {
          await userEvent.click(screen.getByRole('button', { name: 'Share' }));
          await screen.findByRole('textbox');
        });

        it('reports expanded state', () => {
          expect(screen.getByRole('button', { name: 'Share' })).toHaveAttribute('aria-expanded', 'true');
        });

        it('closes on the next click without sharing again', async () => {
          await userEvent.click(screen.getByRole('button', { name: 'Share' }));

          expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
          expect(screen.getByRole('button', { name: 'Share' })).toHaveAttribute('aria-expanded', 'false');
          expect(share).toHaveBeenCalledTimes(1);
        });
      });
    });
  });

  describe('when the browser has no Web Share API', () => {
    beforeEach(() => {
      stubNavigator(undefined, vi.fn().mockResolvedValue(undefined));
      render(ShareButton, PROPS);
    });

    it('opens the panel with the link controls', async () => {
      await userEvent.click(screen.getByRole('button', { name: 'Share' }));

      expect(screen.getByRole('textbox')).toHaveValue(PROPS.url);
      expect(screen.getByRole('textbox')).toHaveAttribute('readonly');
      expect(screen.getByRole('button', { name: 'Copy link' })).toBeInTheDocument();

      const xLink = screen.getByRole('link', { name: /X/ });
      const whatsappLink = screen.getByRole('link', { name: /WhatsApp/ });

      expect(xLink).toHaveAttribute('href', xIntentUrl(PROPS.text, PROPS.url));
      expect(whatsappLink).toHaveAttribute('href', whatsappUrl(PROPS.text, PROPS.url));

      for (const link of [xLink, whatsappLink]) {
        expect(link).toHaveAttribute('target', '_blank');
        expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      }
    });

    it('toggles aria-expanded on the trigger', async () => {
      const trigger = screen.getByRole('button', { name: 'Share' });

      expect(trigger).toHaveAttribute('aria-expanded', 'false');

      await userEvent.click(trigger);
      expect(trigger).toHaveAttribute('aria-expanded', 'true');

      await userEvent.click(trigger);
      expect(trigger).toHaveAttribute('aria-expanded', 'false');
    });
  });

  describe('when Web Share becomes available after render', () => {
    it('uses native share at click time', async () => {
      stubNavigator(undefined, undefined);
      render(ShareButton, PROPS);

      const share = vi.fn().mockResolvedValue(undefined);
      stubNavigator(share, undefined);
      await userEvent.click(screen.getByRole('button', { name: 'Share' }));

      expect(share).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    });
  });

  describe('when copying succeeds', () => {
    let writeText: ReturnType<typeof vi.fn>;

    beforeEach(async () => {
      writeText = vi.fn().mockResolvedValue(undefined);
      stubNavigator(undefined, writeText);
      render(ShareButton, PROPS);
      await userEvent.click(screen.getByRole('button', { name: 'Share' }));
      await userEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    });

    it('confirms in a status region', async () => {
      await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Link copied'));
      expect(writeText).toHaveBeenCalledWith(PROPS.url);
    });
  });

  describe('when the clipboard rejects', () => {
    beforeEach(async () => {
      stubNavigator(undefined, vi.fn().mockRejectedValue(new Error('nope')));
      render(ShareButton, PROPS);
      await userEvent.click(screen.getByRole('button', { name: 'Share' }));
      await userEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    });

    it('asks for a manual copy and keeps the input', async () => {
      await waitFor(() =>
        expect(screen.getByRole('status')).toHaveTextContent('Copy failed, select the link and copy it'),
      );
      expect(screen.getByRole('textbox')).toBeInTheDocument();
    });
  });

  describe('when the clipboard is unavailable', () => {
    beforeEach(async () => {
      stubNavigator(undefined, undefined);
      render(ShareButton, PROPS);
      await userEvent.click(screen.getByRole('button', { name: 'Share' }));
      await userEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    });

    it('asks for a manual copy', () => {
      expect(screen.getByRole('status')).toHaveTextContent('Copy failed, select the link and copy it');
    });
  });
});
