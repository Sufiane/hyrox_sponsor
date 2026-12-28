import { render, screen } from '@testing-library/svelte';
import StaffStat from './StaffStat.svelte';

describe('StaffStat', () => {
  describe('when rendered with a label and a value', () => {
    beforeEach(() => render(StaffStat, { label: 'Days waiting', value: '41 days' }));

    it('shows the label', () => {
      expect(screen.getByText('Days waiting')).toBeInTheDocument();
    });

    it('shows the value the caller formatted', () => {
      expect(screen.getByText('41 days')).toBeInTheDocument();
    });

    it('pairs the label as the term of the value', () => {
      expect(screen.getByText('Days waiting').tagName).toBe('DT');
      expect(screen.getByText('41 days').tagName).toBe('DD');
    });
  });

  describe('when the value is empty', () => {
    it('still shows the label', () => {
      render(StaffStat, { label: 'Held (gross)', value: '' });

      expect(screen.getByText('Held (gross)')).toBeInTheDocument();
    });
  });
});
