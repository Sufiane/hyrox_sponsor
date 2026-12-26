import { saveErrorMessage } from './account-profile-copy.ts';

describe('saveErrorMessage', () => {
  it.each(['country_invalid', 'country_required_for_public', 'not_authenticated'])('maps %s', (code) => {
    expect(saveErrorMessage(code)).not.toMatch(/could not save/);
  });

  describe('when the code is unknown', () => {
    it('returns the generic message', () => {
      expect(saveErrorMessage('validation_failed')).toMatch(/could not save/);
    });
  });
});
