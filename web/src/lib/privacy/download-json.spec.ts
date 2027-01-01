import type { Mock } from 'vitest';
import { downloadJson } from './download-json.ts';

describe('downloadJson', () => {
  let clicked: HTMLAnchorElement[];
  let revoke: Mock<(url: string) => void>;

  beforeEach(() => {
    clicked = [];
    revoke = vi.fn<(url: string) => void>();
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:export');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(revoke);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement): void {
      clicked.push(this);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('when content-disposition has a filename', () => {
    it('uses it as the download name', async () => {
      const response = new Response('{}', {
        headers: { 'content-disposition': 'attachment; filename="athlete-export-2027-01-01.json"' },
      });

      await downloadJson(response, 'fallback.json');

      expect(clicked).toHaveLength(1);
      expect(clicked[0]?.download).toBe('athlete-export-2027-01-01.json');
      expect(clicked[0]?.href).toBe('blob:export');
    });
  });

  describe('when content-disposition is absent', () => {
    it('uses the fallback name', async () => {
      await downloadJson(new Response('{}'), 'fallback.json');

      expect(clicked[0]?.download).toBe('fallback.json');
    });
  });

  it('revokes the object URL and leaves no anchor behind', async () => {
    await downloadJson(new Response('{}'), 'fallback.json');

    expect(revoke).toHaveBeenCalledWith('blob:export');
    expect(document.querySelector('a[download]')).toBeNull();
  });
});
