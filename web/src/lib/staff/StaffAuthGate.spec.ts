import type { Mock } from 'vitest';
import { createRawSnippet } from 'svelte';
import { render, screen } from '@testing-library/svelte';
import StaffAuthGate from './StaffAuthGate.svelte';
import { createFakeStaffSession } from './test-staff-session.ts';

const children = createRawSnippet(() => ({ render: (): string => '<p>secret content</p>' }));

describe('StaffAuthGate', () => {
  let goto: Mock<(url: string) => void>;

  beforeEach(() => {
    goto = vi.fn<(url: string) => void>();
  });

  describe('when the session is loading', () => {
    it('shows status text and hides children', () => {
      render(StaffAuthGate, { session: createFakeStaffSession('loading'), goto, children });

      expect(screen.getByRole('status')).toHaveTextContent('Checking session...');
      expect(screen.queryByText('secret content')).not.toBeInTheDocument();
      expect(goto).not.toHaveBeenCalled();
    });
  });

  describe('when the session is anonymous', () => {
    it('redirects to staff login once with the encoded next path', () => {
      window.history.pushState({}, '', '/staff/proofs?x=1');

      render(StaffAuthGate, { session: createFakeStaffSession('anonymous'), goto, children });

      expect(goto).toHaveBeenCalledTimes(1);
      expect(goto).toHaveBeenCalledWith('/staff/login?next=%2Fstaff%2Fproofs%3Fx%3D1');
      expect(screen.queryByText('secret content')).not.toBeInTheDocument();
    });
  });

  describe('when the session is authenticated', () => {
    it('renders children', () => {
      render(StaffAuthGate, { session: createFakeStaffSession('authenticated'), goto, children });

      expect(screen.getByText('secret content')).toBeInTheDocument();
      expect(goto).not.toHaveBeenCalled();
    });
  });
});
