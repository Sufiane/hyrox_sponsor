import { createRawSnippet } from 'svelte';
import { render, screen } from '@testing-library/svelte';
import StaffLayout from './+layout.svelte';

const { bootstrap } = vi.hoisted(() => ({ bootstrap: vi.fn<() => Promise<void>>() }));

vi.mock('../../lib/staff/staff-session.svelte.ts', () => ({
  staffSession: { status: 'anonymous', bootstrap },
}));

const children = createRawSnippet(() => ({ render: (): string => '<p>reset page</p>' }));

describe('staff layout', () => {
  describe('when the visitor is signed out', () => {
    beforeEach(() => {
      bootstrap.mockResolvedValue(undefined);
      render(StaffLayout, { children });
    });

    it('still renders the page so forgot and reset password stay reachable', () => {
      expect(screen.getByText('reset page')).toBeInTheDocument();
    });

    it('bootstraps the session without redirecting', () => {
      expect(bootstrap).toHaveBeenCalledTimes(1);
    });
  });
});
