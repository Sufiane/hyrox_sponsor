import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import PasswordField from './PasswordField.svelte';

describe('PasswordField', () => {
  const baseProps = { idPrefix: 'pw', label: 'Password', value: '', autocomplete: 'current-password' as const };

  describe('when rendered', () => {
    it('masks the password and offers to show it', () => {
      render(PasswordField, baseProps);

      expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password');
      expect(screen.getByRole('button', { name: 'Show password' })).toHaveTextContent('Show');
    });
  });

  describe('when the toggle is clicked', () => {
    it('reveals and re-masks the password', async () => {
      const user = userEvent.setup();
      render(PasswordField, baseProps);

      await user.click(screen.getByRole('button', { name: 'Show password' }));

      expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'text');
      expect(screen.getByRole('button', { name: 'Hide password' })).toHaveTextContent('Hide');

      await user.click(screen.getByRole('button', { name: 'Hide password' }));

      expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password');
    });
  });

  describe('when a hint is given', () => {
    it('describes the input by the hint', () => {
      render(PasswordField, { ...baseProps, hint: '10 to 128 characters.' });

      expect(screen.getByLabelText('Password')).toHaveAccessibleDescription('10 to 128 characters.');
    });
  });

  describe('when an error is given', () => {
    it('marks the input invalid and describes it by the hint and the error', () => {
      render(PasswordField, { ...baseProps, hint: 'A hint.', error: 'Too short.' });

      expect(screen.getByLabelText('Password')).toHaveAttribute('aria-invalid', 'true');
      expect(screen.getByLabelText('Password')).toHaveAccessibleDescription('A hint. Too short.');
    });
  });
});
