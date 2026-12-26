import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import type { AthleteProfileSettings } from '@hyrox-sponsor/shared/athlete-profile';
import type { Mock } from 'vitest';
import type { ApiResult } from '../results/api-result.ts';
import type { AccountProfileApi } from './account-profile-api.ts';
import CountryPanel from './CountryPanel.svelte';

const UNSET: AthleteProfileSettings = { country: null, countryPublic: false };
const PUBLIC_ES: AthleteProfileSettings = { country: 'ES', countryPublic: true };

describe('CountryPanel', () => {
  let get: Mock<AccountProfileApi['get']>;
  let update: Mock<AccountProfileApi['update']>;

  function renderPanel(): void {
    render(CountryPanel, { api: { get, update } });
  }

  function select(): HTMLSelectElement {
    return screen.getByLabelText('Your country');
  }

  function checkbox(): HTMLInputElement {
    return screen.getByRole('checkbox', { name: /Show my country/ });
  }

  beforeEach(() => {
    get = vi.fn<AccountProfileApi['get']>();
    update = vi.fn<AccountProfileApi['update']>();
  });

  describe('when loading', () => {
    it('shows a status message', () => {
      get.mockReturnValue(new Promise<ApiResult<AthleteProfileSettings>>(() => undefined));

      renderPanel();

      expect(screen.getByRole('status')).toHaveTextContent('Loading');
    });
  });

  describe('when loading fails', () => {
    it('shows an alert and retries', async () => {
      get.mockResolvedValueOnce({ ok: false, status: 502, code: 'request_failed' });
      get.mockResolvedValueOnce({ ok: true, value: UNSET });
      renderPanel();

      expect(await screen.findByRole('alert')).toHaveTextContent('could not load');
      await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

      expect(await screen.findByLabelText('Your country')).toBeInTheDocument();
    });
  });

  describe('when loaded without a country', () => {
    beforeEach(async () => {
      get.mockResolvedValue({ ok: true, value: UNSET });
      renderPanel();
      await screen.findByLabelText('Your country');
    });

    it('selects Not set', () => {
      expect(select()).toHaveValue('');
    });

    it('leaves the checkbox unchecked and disabled', () => {
      expect(checkbox()).not.toBeChecked();
      expect(checkbox()).toBeDisabled();
    });

    it('states that sharing is off by default', () => {
      expect(screen.getByText(/Off by default/)).toBeInTheDocument();
    });

    it('disables Save while unchanged', () => {
      expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    });

    describe('when a country is picked', () => {
      beforeEach(async () => {
        await userEvent.selectOptions(select(), 'ES');
      });

      it('enables the checkbox, still unchecked', () => {
        expect(checkbox()).toBeEnabled();
        expect(checkbox()).not.toBeChecked();
      });

      it('saves only the country', async () => {
        update.mockResolvedValue({ ok: true, value: { country: 'ES', countryPublic: false } });

        await userEvent.click(screen.getByRole('button', { name: 'Save' }));

        expect(update).toHaveBeenCalledWith({ country: 'ES' });
        expect(await screen.findByRole('status')).toHaveTextContent('up to a minute');
      });
    });
  });

  describe('when loaded as public', () => {
    beforeEach(async () => {
      get.mockResolvedValue({ ok: true, value: PUBLIC_ES });
      renderPanel();
      await screen.findByLabelText('Your country');
    });

    it('reflects the saved state', () => {
      expect(select()).toHaveValue('ES');
      expect(checkbox()).toBeChecked();
    });

    describe('when the checkbox is unticked', () => {
      it('saves only the flag', async () => {
        update.mockResolvedValue({ ok: true, value: { country: 'ES', countryPublic: false } });

        await userEvent.click(checkbox());
        await userEvent.click(screen.getByRole('button', { name: 'Save' }));

        expect(update).toHaveBeenCalledWith({ countryPublic: false });
      });
    });

    describe('when the country is cleared', () => {
      beforeEach(async () => {
        await userEvent.selectOptions(select(), '');
      });

      it('unchecks and disables the checkbox', () => {
        expect(checkbox()).not.toBeChecked();
        expect(checkbox()).toBeDisabled();
      });

      it('saves a null country only', async () => {
        update.mockResolvedValue({ ok: true, value: UNSET });

        await userEvent.click(screen.getByRole('button', { name: 'Save' }));

        expect(update).toHaveBeenCalledWith({ country: null });
      });
    });
  });

  describe('when saving', () => {
    it('marks the form busy and disables Save', async () => {
      get.mockResolvedValue({ ok: true, value: UNSET });
      update.mockReturnValue(new Promise<ApiResult<AthleteProfileSettings>>(() => undefined));
      renderPanel();
      await userEvent.selectOptions(await screen.findByLabelText('Your country'), 'FR');

      await userEvent.click(screen.getByRole('button', { name: 'Save' }));

      await waitFor(() => expect(screen.getByRole('button', { name: 'Saving...' })).toBeDisabled());
      expect(select().closest('form')).toHaveAttribute('aria-busy', 'true');
    });
  });

  describe.each([
    ['country_invalid', /not valid/],
    ['country_required_for_public', /Choose a country/],
    ['validation_failed', /could not save/],
  ])('when saving fails with %s', (code, message) => {
    it('shows the mapped message', async () => {
      get.mockResolvedValue({ ok: true, value: UNSET });
      update.mockResolvedValue({ ok: false, status: 400, code });
      renderPanel();
      await userEvent.selectOptions(await screen.findByLabelText('Your country'), 'FR');

      await userEvent.click(screen.getByRole('button', { name: 'Save' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(message);
    });
  });
});
