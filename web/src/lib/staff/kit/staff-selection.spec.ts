import { readSelected, selectedHref } from './staff-selection.ts';

describe('readSelected', () => {
  describe('when the selected param is present', () => {
    it('returns it', () => {
      expect(readSelected(new URL('https://app.test/staff/bibs?selected=a1'))).toBe('a1');
    });
  });

  describe('when the selected param is missing or empty', () => {
    it.each(['https://app.test/staff/bibs', 'https://app.test/staff/bibs?selected='])('returns null for %s', (href) => {
      expect(readSelected(new URL(href))).toBeNull();
    });
  });
});

describe('selectedHref', () => {
  const url = new URL('https://app.test/staff/bibs?status=pending');

  describe('when an id is given', () => {
    it('sets it and keeps other params', () => {
      expect(selectedHref(url, 'a1')).toBe('/staff/bibs?status=pending&selected=a1');
    });

    it('replaces an existing selection', () => {
      expect(selectedHref(new URL('https://app.test/staff/bibs?selected=old'), 'a1')).toBe('/staff/bibs?selected=a1');
    });
  });

  describe('when the id is null', () => {
    it('removes the selection and keeps other params', () => {
      expect(selectedHref(new URL('https://app.test/staff/bibs?status=pending&selected=a1'), null)).toBe(
        '/staff/bibs?status=pending',
      );
    });

    it('returns the bare path when nothing else remains', () => {
      expect(selectedHref(new URL('https://app.test/staff/bibs?selected=a1'), null)).toBe('/staff/bibs');
    });
  });
});
