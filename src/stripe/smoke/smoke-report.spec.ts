import { describe, expect, it } from 'vitest';
import { exitCodeFor, formatResult, formatSummary, type SmokeResult } from './smoke-report';

const pass: SmokeResult = { id: 1, claim: 'claim one', status: 'PASS', note: null };
const fail: SmokeResult = { id: 2, claim: 'claim two', status: 'FAIL', note: 'boom' };
const skip: SmokeResult = { id: 3, claim: 'claim three', status: 'SKIP', note: 'unverified' };

describe('formatResult', () => {
  describe('when there is no note', () => {
    it('prints status, number and claim', () => {
      expect(formatResult(pass)).toBe('[PASS] 1. claim one');
    });
  });

  describe('when there is a note', () => {
    it('appends the note', () => {
      expect(formatResult(fail)).toBe('[FAIL] 2. claim two - boom');
    });
  });
});

describe('formatSummary', () => {
  it('counts each status', () => {
    expect(formatSummary([pass, fail, skip, pass])).toBe('pass=2 fail=1 skip=1');
  });
});

describe('exitCodeFor', () => {
  describe('when any check failed', () => {
    it('returns 1', () => {
      expect(exitCodeFor([pass, fail])).toBe(1);
    });
  });

  describe('when nothing failed', () => {
    it('returns 0', () => {
      expect(exitCodeFor([pass, skip])).toBe(0);
    });
  });
});
