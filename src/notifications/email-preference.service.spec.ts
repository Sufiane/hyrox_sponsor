import { mock, type MockProxy } from 'vitest-mock-extended';
import { normalizeEmail } from '../common/email';
import type { EmailOptOutDb } from './email-opt-out.db';
import { EmailPreferenceService } from './email-preference.service';

const email = normalizeEmail('jane@example.com');

describe('EmailPreferenceService', () => {
  let db: MockProxy<EmailOptOutDb>;
  let service: EmailPreferenceService;

  beforeEach(() => {
    db = mock<EmailOptOutDb>();
    service = new EmailPreferenceService(db);
  });

  describe('get', () => {
    describe('when there are no opt-out rows', () => {
      it('returns send for every category', async () => {
        db.list.mockResolvedValue([]);

        await expect(service.get(email)).resolves.toEqual({ outbid: true, reminders: true });
      });
    });

    describe('when OUTBID is opted out', () => {
      it('returns outbid false only', async () => {
        db.list.mockResolvedValue(['OUTBID']);

        await expect(service.get(email)).resolves.toEqual({ outbid: false, reminders: true });
      });
    });
  });

  describe('set', () => {
    describe('when a category is switched off', () => {
      it('adds the opt-out', async () => {
        await service.set(email, { outbid: false, reminders: true });

        expect(db.add).toHaveBeenCalledWith(email, 'OUTBID');
        expect(db.add).toHaveBeenCalledTimes(1);
      });
    });

    describe('when a category is switched on', () => {
      it('removes the opt-out', async () => {
        await service.set(email, { outbid: true, reminders: false });

        expect(db.remove).toHaveBeenCalledWith(email, 'OUTBID');
        expect(db.add).toHaveBeenCalledWith(email, 'REMINDERS');
      });
    });
  });

  describe('isOptedOut', () => {
    it('delegates to the db', async () => {
      db.exists.mockResolvedValue(true);

      await expect(service.isOptedOut(email, 'REMINDERS')).resolves.toBe(true);
      expect(db.exists).toHaveBeenCalledWith(email, 'REMINDERS');
    });
  });
});
