const FILENAME_PATTERN = /filename="?([^";]+)"?/i;

function filenameFrom(response: Response, fallbackName: string): string {
  const header = response.headers.get('content-disposition');
  const match = header == null ? null : FILENAME_PATTERN.exec(header);

  return match?.[1] ?? fallbackName;
}

export async function downloadJson(response: Response, fallbackName: string): Promise<void> {
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');

  anchor.href = url;
  anchor.download = filenameFrom(response, fallbackName);
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
