const SELECTED_PARAM = 'selected';

interface UrlLike {
  pathname: string;
  searchParams: { get(name: string): string | null; toString(): string };
}

export function readSelected(url: UrlLike): string | null {
  const value = url.searchParams.get(SELECTED_PARAM);

  return value == null || value === '' ? null : value;
}

export function selectedHref(url: UrlLike, id: string | null): string {
  const params = new URLSearchParams(url.searchParams.toString());

  if (id == null) {
    params.delete(SELECTED_PARAM);
  } else {
    params.set(SELECTED_PARAM, id);
  }

  const query = params.toString();

  return query === '' ? url.pathname : `${url.pathname}?${query}`;
}
