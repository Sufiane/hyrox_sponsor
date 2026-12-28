import { handleRowArrowKeys, rowArrowKeys } from './staff-row-keys.ts';

function setup(): { rows: HTMLButtonElement[]; list: HTMLElement } {
  const list = document.createElement('ul');
  const rows = [0, 1, 2].map(() => {
    const row = document.createElement('button');

    const item = document.createElement('li');

    item.append(row);
    list.append(item);

    return row;
  });

  document.body.append(list);

  return { rows, list };
}

function press(key: string, target: HTMLElement, list: HTMLElement): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });

  Object.defineProperty(event, 'target', { value: target });
  Object.defineProperty(event, 'currentTarget', { value: list });
  handleRowArrowKeys(event);

  return event;
}

describe('handleRowArrowKeys', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  describe('when ArrowDown is pressed on a row', () => {
    it('focuses the next row', () => {
      const { rows, list } = setup();
      const event = press('ArrowDown', rows[0], list);

      expect(document.activeElement).toBe(rows[1]);
      expect(event.defaultPrevented).toBe(true);
    });
  });

  describe('when ArrowUp is pressed on a row', () => {
    it('focuses the previous row', () => {
      const { rows, list } = setup();

      press('ArrowUp', rows[2], list);

      expect(document.activeElement).toBe(rows[1]);
    });
  });

  describe('when at the first or last row', () => {
    it('stays on the edge row', () => {
      const { rows, list } = setup();

      rows[0].focus();
      press('ArrowUp', rows[0], list);

      expect(document.activeElement).toBe(rows[0]);

      rows[2].focus();
      press('ArrowDown', rows[2], list);

      expect(document.activeElement).toBe(rows[2]);
    });
  });

  describe('when another key is pressed', () => {
    it('leaves the event alone', () => {
      const { rows, list } = setup();
      const event = press('Enter', rows[0], list);

      expect(event.defaultPrevented).toBe(false);
    });
  });
});

describe('rowArrowKeys', () => {
  it('moves focus on arrow keys and stops after destroy', () => {
    const { rows, list } = setup();
    const action = rowArrowKeys(list);

    rows[0].focus();
    rows[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));

    expect(rows[1]).toHaveFocus();

    action.destroy();
    rows[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));

    expect(rows[1]).toHaveFocus();
  });
});
