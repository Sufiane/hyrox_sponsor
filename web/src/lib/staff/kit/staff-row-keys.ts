export function handleRowArrowKeys(event: KeyboardEvent): void {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
    return;
  }

  const list = event.currentTarget;

  if (!(list instanceof HTMLElement)) {
    return;
  }

  const rows = Array.from(list.querySelectorAll<HTMLElement>('button'));
  const current = rows.findIndex((row) => row === event.target || row.contains(event.target as Node));

  if (current === -1) {
    return;
  }

  event.preventDefault();

  const step = event.key === 'ArrowDown' ? 1 : -1;
  const next = Math.min(rows.length - 1, Math.max(0, current + step));

  rows[next]?.focus();
}

export function rowArrowKeys(list: HTMLElement): { destroy: () => void } {
  list.addEventListener('keydown', handleRowArrowKeys);

  return {
    destroy: (): void => {
      list.removeEventListener('keydown', handleRowArrowKeys);
    },
  };
}
