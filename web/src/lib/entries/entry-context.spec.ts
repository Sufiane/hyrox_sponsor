import { loadEntryContext } from './entry-context.ts';
import type { OwnEntry } from '../results/results-types.ts';

const ENTRY: OwnEntry = {
  raceEntryId: 'e1',
  raceName: 'Hyrox Berlin',
  raceDate: '2026-10-10T08:00:00.000Z',
  timezone: 'Europe/Berlin',
  division: 'SINGLE_PRO_MEN',
  bibVerificationStatus: 'PENDING',
  resultStatus: null,
};

describe('loadEntryContext', () => {
  describe('when there is no entry id', () => {
    it('returns null without listing', async () => {
      const listOwnEntries = vi.fn();

      expect(await loadEntryContext({ listOwnEntries }, null)).toBeNull();
      expect(listOwnEntries).not.toHaveBeenCalled();
    });
  });

  describe('when the entry exists', () => {
    it('returns it', async () => {
      const listOwnEntries = vi.fn().mockResolvedValue({ ok: true, value: { items: [ENTRY] } });

      expect(await loadEntryContext({ listOwnEntries }, 'e1')).toEqual(ENTRY);
    });
  });

  describe('when the entry id is unknown', () => {
    it('returns null', async () => {
      const listOwnEntries = vi.fn().mockResolvedValue({ ok: true, value: { items: [ENTRY] } });

      expect(await loadEntryContext({ listOwnEntries }, 'other')).toBeNull();
    });
  });

  describe('when listing fails', () => {
    it('returns null for an error result', async () => {
      const listOwnEntries = vi.fn().mockResolvedValue({ ok: false, status: 500, code: 'boom' });

      expect(await loadEntryContext({ listOwnEntries }, 'e1')).toBeNull();
    });

    it('returns null when the request throws', async () => {
      const listOwnEntries = vi.fn().mockRejectedValue(new Error('offline'));

      expect(await loadEntryContext({ listOwnEntries }, 'e1')).toBeNull();
    });

    it('returns null when the payload has no items', async () => {
      const listOwnEntries = vi.fn().mockResolvedValue({ ok: true, value: {} });

      expect(await loadEntryContext({ listOwnEntries }, 'e1')).toBeNull();
    });
  });
});
