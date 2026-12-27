import { entryErrorMessage, isFinalUploadError } from './entry-errors.ts';

describe('entryErrorMessage', () => {
  describe('when the code is a date conflict', () => {
    it('explains the duplicate', () => {
      expect(entryErrorMessage('race_entry_date_conflict')).toBe(
        'You already have an entry for this race on that date.',
      );
    });
  });

  describe('when the code is unknown', () => {
    it('returns a generic message', () => {
      expect(entryErrorMessage('boom')).toBe('Something went wrong. Try again.');
    });
  });

  describe('when the status is 429', () => {
    it('asks the user to wait', () => {
      expect(entryErrorMessage('anything', 429)).toBe('Too many attempts. Wait a minute and try again.');
    });
  });

  describe('when the code is request_failed with a client error status', () => {
    it('shows a validation message instead of a connection message', () => {
      expect(entryErrorMessage('request_failed', 400)).toBe('Check what you entered and try again.');
    });
  });

  describe('when the server fails with an unmapped code', () => {
    it('invites a retry', () => {
      expect(entryErrorMessage('internal_error', 500)).toBe('Something went wrong on our side. Try again in a moment.');
    });
  });

  describe('when the upload times out', () => {
    it('invites a retry', () => {
      expect(entryErrorMessage('upload_timeout')).toMatch(/too long/);
    });
  });

  describe('when the status is 413', () => {
    it('explains the size limit', () => {
      expect(entryErrorMessage('request_failed', 413)).toMatch(/10 MB/);
    });
  });

  describe('when the code is a document problem', () => {
    it.each(['document_missing', 'document_too_large', 'document_type_unsupported'])(
      'maps %s to plain copy',
      (code) => {
        expect(entryErrorMessage(code)).not.toBe('Something went wrong. Try again.');
      },
    );
  });

  describe('when the code is a state problem', () => {
    it.each(['race_entry_already_verified', 'race_already_started', 'race_entry_not_found', 'athlete_banned'])(
      'maps %s to plain copy',
      (code) => {
        expect(entryErrorMessage(code)).not.toBe('Something went wrong. Try again.');
      },
    );
  });
});

describe('isFinalUploadError', () => {
  it('is true for an already verified entry', () => {
    expect(isFinalUploadError('race_entry_already_verified')).toBe(true);
  });

  it('is true once the race has started', () => {
    expect(isFinalUploadError('race_already_started')).toBe(true);
  });

  it('is false for a retryable problem', () => {
    expect(isFinalUploadError('document_too_large')).toBe(false);
  });
});
