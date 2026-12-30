import { BIDDER_DISPUTE_STATES, BIDDER_PROOF_STATES, BIDDER_STANDINGS } from '@hyrox-sponsor/shared/bidder-portal';
import { disputeCopy, proofCopy, standingCopy } from './standing-copy.ts';

describe('standing copy', () => {
  it.each(BIDDER_STANDINGS)('covers standing %s', (standing) => {
    const copy = standingCopy(standing);

    expect(copy.label).not.toBe('');
    expect(copy.hint).not.toBe('');
    expect(copy.badgeClass).toContain('rounded');
  });

  it.each(BIDDER_PROOF_STATES)('covers proof %s', (state) => {
    expect(proofCopy(state).label).not.toBe('');
  });

  it.each(BIDDER_DISPUTE_STATES)('covers dispute %s', (state) => {
    expect(disputeCopy(state).hint).not.toBe('');
  });

  it('uses distinct labels per standing', () => {
    const labels = BIDDER_STANDINGS.map((standing) => standingCopy(standing).label);

    expect(new Set(labels).size).toBe(BIDDER_STANDINGS.length);
  });
});
