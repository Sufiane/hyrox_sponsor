import { auctionId } from '../common/ids';
import { SIGNAL_CODES, evaluateSignals, type Probe, type SignalCode } from './job-health.signals';

const now = new Date('2026-12-12T12:00:00Z');
const empty: Probe = { count: 0, sample: [] };

function probes(overrides: Partial<Record<SignalCode, Probe>>): Record<SignalCode, Probe> {
  const base = Object.fromEntries(SIGNAL_CODES.map((code) => [code, empty])) as Record<SignalCode, Probe>;

  return { ...base, ...overrides };
}

describe('evaluateSignals', () => {
  describe('when no probe has rows', () => {
    it('returns no findings', () => {
      expect(evaluateSignals(probes({}), now)).toEqual([]);
    });
  });

  describe('when settlement_stuck has rows', () => {
    const since = new Date('2026-12-12T10:25:00Z');
    const result = evaluateSignals(
      probes({ settlement_stuck: { count: 7, sample: [{ auctionId: auctionId('a1'), since }] } }),
      now,
    );

    it('reports an error finding with the full count', () => {
      expect(result).toEqual([
        { code: 'settlement_stuck', severity: 'error', count: 7, oldestAgeMinutes: 95, auctionIds: [auctionId('a1')] },
      ]);
    });
  });

  describe('when payment_failed_recent has rows', () => {
    it('reports a warn finding', () => {
      const since = new Date('2026-12-12T11:00:00Z');
      const [finding] = evaluateSignals(
        probes({ payment_failed_recent: { count: 1, sample: [{ auctionId: auctionId('a2'), since }] } }),
        now,
      );

      expect(finding?.severity).toBe('warn');
    });
  });

  describe('when auction_held_payout_gate has rows', () => {
    const since = new Date('2026-12-11T10:00:00Z');
    const [finding] = evaluateSignals(
      probes({ auction_held_payout_gate: { count: 4, sample: [{ auctionId: auctionId('a4'), since }] } }),
      now,
    );

    it('reports a warn finding with the full count', () => {
      expect(finding).toEqual({
        code: 'auction_held_payout_gate',
        severity: 'warn',
        count: 4,
        oldestAgeMinutes: 1560,
        auctionIds: [auctionId('a4')],
      });
    });
  });

  describe('when several signals have rows', () => {
    it('keeps the declared signal order', () => {
      const sample = [{ auctionId: auctionId('a3'), since: now }];
      const codes = evaluateSignals(
        probes({
          expiry_overdue: { count: 1, sample },
          auction_close_overdue: { count: 1, sample },
        }),
        now,
      ).map((finding) => finding.code);

      expect(codes).toEqual(['auction_close_overdue', 'expiry_overdue']);
    });
  });
});
