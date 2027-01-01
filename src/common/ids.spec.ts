import { InvalidValueError } from './domain-error';
import {
  athleteId,
  auctionId,
  bidderId,
  bidderStrikeId,
  bidId,
  disputeId,
  raceEntryId,
  raceId,
  raceResultId,
  sponsorshipProofId,
  staffId,
  strikeId,
} from './ids';

describe('athleteId', () => {
  describe('when the value is a non-blank string', () => {
    it('returns the trimmed value', () => {
      expect(athleteId('  ath_1 ')).toBe('ath_1');
    });
  });

  describe('when the value is blank', () => {
    it('throws an InvalidValueError', () => {
      expect(() => athleteId('   ')).toThrow(InvalidValueError);
      expect(() => athleteId('   ')).toThrow('athlete_id_invalid');
    });
  });

  describe('when the value is longer than 64 characters', () => {
    it('throws', () => {
      expect(() => athleteId('a'.repeat(65))).toThrow('athlete_id_invalid');
    });
  });
});

describe('raceEntryId', () => {
  describe('when the value is a non-blank string', () => {
    it('returns the trimmed value', () => {
      expect(raceEntryId('  id_1 ')).toBe('id_1');
    });
  });

  describe('when the value is blank', () => {
    it('throws an InvalidValueError', () => {
      expect(() => raceEntryId('   ')).toThrow(InvalidValueError);
      expect(() => raceEntryId('   ')).toThrow('race_entry_id_invalid');
    });
  });

  describe('when the value is longer than 64 characters', () => {
    it('throws', () => {
      expect(() => raceEntryId('a'.repeat(65))).toThrow('race_entry_id_invalid');
    });
  });
});

describe('staffId', () => {
  describe('when the value is a non-blank string', () => {
    it('returns the trimmed value', () => {
      expect(staffId('  id_1 ')).toBe('id_1');
    });
  });

  describe('when the value is blank', () => {
    it('throws an InvalidValueError', () => {
      expect(() => staffId('   ')).toThrow(InvalidValueError);
      expect(() => staffId('   ')).toThrow('staff_id_invalid');
    });
  });

  describe('when the value is longer than 64 characters', () => {
    it('throws', () => {
      expect(() => staffId('a'.repeat(65))).toThrow('staff_id_invalid');
    });
  });
});

describe.each([
  ['raceId', raceId, 'race_id_invalid'],
  ['raceResultId', raceResultId, 'race_result_id_invalid'],
])('%s', (_name, build, code) => {
  describe('when the value is a non-blank string', () => {
    it('returns the trimmed value', () => {
      expect(build('  id_1 ')).toBe('id_1');
    });
  });

  describe('when the value is blank', () => {
    it('throws an InvalidValueError', () => {
      expect(() => build('   ')).toThrow(InvalidValueError);
      expect(() => build('   ')).toThrow(code);
    });
  });

  describe('when the value is longer than 64 characters', () => {
    it('throws', () => {
      expect(() => build('a'.repeat(65))).toThrow(code);
    });
  });
});

describe('auctionId', () => {
  describe('when the value is a non-blank string', () => {
    it('returns the trimmed value', () => {
      expect(auctionId(' auction_1 ')).toBe('auction_1');
    });
  });

  describe('when the value is blank', () => {
    it('throws auction_id_invalid', () => {
      expect(() => auctionId('  ')).toThrow(new InvalidValueError('auction_id_invalid'));
    });
  });

  describe('when the value is longer than 64 characters', () => {
    it('throws auction_id_invalid', () => {
      expect(() => auctionId('x'.repeat(65))).toThrow(new InvalidValueError('auction_id_invalid'));
    });
  });
});

describe('bidderId', () => {
  describe('when the value is a non-blank string', () => {
    it('returns the trimmed value', () => {
      expect(bidderId(' bidder_1 ')).toBe('bidder_1');
    });
  });

  describe('when the value is blank', () => {
    it('throws bidder_id_invalid', () => {
      expect(() => bidderId('')).toThrow(new InvalidValueError('bidder_id_invalid'));
    });
  });
});

describe('bidId', () => {
  describe('when the value is a non-blank string', () => {
    it('returns the trimmed value', () => {
      expect(bidId(' bid_1 ')).toBe('bid_1');
    });
  });

  describe('when the value is blank', () => {
    it('throws bid_id_invalid', () => {
      expect(() => bidId('')).toThrow(new InvalidValueError('bid_id_invalid'));
    });
  });

  describe('when the value is longer than 64 characters', () => {
    it('throws bid_id_invalid', () => {
      expect(() => bidId('b'.repeat(65))).toThrow(new InvalidValueError('bid_id_invalid'));
    });
  });
});

describe('disputeId', () => {
  describe('when the value is a non-blank string', () => {
    it('returns the trimmed value', () => {
      expect(disputeId(' dispute_1 ')).toBe('dispute_1');
    });
  });

  describe('when the value is blank', () => {
    it('throws dispute_id_invalid', () => {
      expect(() => disputeId('')).toThrow(new InvalidValueError('dispute_id_invalid'));
    });
  });

  describe('when the value is longer than 64 characters', () => {
    it('throws dispute_id_invalid', () => {
      expect(() => disputeId('d'.repeat(65))).toThrow(new InvalidValueError('dispute_id_invalid'));
    });
  });
});

describe('sponsorshipProofId', () => {
  describe('when the value is a non-blank string', () => {
    it('returns the trimmed value', () => {
      expect(sponsorshipProofId(' proof_1 ')).toBe('proof_1');
    });
  });

  describe('when the value is blank', () => {
    it('throws sponsorship_proof_id_invalid', () => {
      expect(() => sponsorshipProofId('')).toThrow(new InvalidValueError('sponsorship_proof_id_invalid'));
    });
  });

  describe('when the value is longer than 64 characters', () => {
    it('throws sponsorship_proof_id_invalid', () => {
      expect(() => sponsorshipProofId('x'.repeat(65))).toThrow(new InvalidValueError('sponsorship_proof_id_invalid'));
    });
  });
});

describe('strikeId', () => {
  describe('when the value is a non-blank string', () => {
    it('returns the trimmed value', () => {
      expect(strikeId(' strike_1 ')).toBe('strike_1');
    });
  });

  describe('when the value is blank', () => {
    it('throws strike_id_invalid', () => {
      expect(() => strikeId('')).toThrow(new InvalidValueError('strike_id_invalid'));
    });
  });

  describe('when the value is longer than 64 characters', () => {
    it('throws strike_id_invalid', () => {
      expect(() => strikeId('x'.repeat(65))).toThrow(new InvalidValueError('strike_id_invalid'));
    });
  });
});

describe('bidderStrikeId', () => {
  describe('when the value is a non-blank string', () => {
    it('returns the trimmed value', () => {
      expect(bidderStrikeId(' bstrike_1 ')).toBe('bstrike_1');
    });
  });

  describe('when the value is blank', () => {
    it('throws bidder_strike_id_invalid', () => {
      expect(() => bidderStrikeId('')).toThrow(new InvalidValueError('bidder_strike_id_invalid'));
    });
  });

  describe('when the value is longer than 64 characters', () => {
    it('throws bidder_strike_id_invalid', () => {
      expect(() => bidderStrikeId('x'.repeat(65))).toThrow(new InvalidValueError('bidder_strike_id_invalid'));
    });
  });
});
