function decodeLeniently(pathname: string): string {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return pathname.replace(/%([0-9a-f]{2})/gi, (_match, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
  }
}

function normalise(pathname: string): string {
  return decodeLeniently(pathname)
    .toLowerCase()
    .replace(/\/{2,}/g, '/');
}

export function isBlockedDevPath(pathname: string, isDevelopment: boolean): boolean {
  if (isDevelopment) {
    return false;
  }

  const normalised = normalise(pathname);

  return normalised === '/dev' || normalised.startsWith('/dev/');
}
