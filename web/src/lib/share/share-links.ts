export function profileShareUrl(origin: string, athleteId: string): string {
  return new URL(`/athletes/${encodeURIComponent(athleteId)}`, origin).toString();
}

export function profileShareText(displayName: string): string {
  return `Sponsor ${displayName}'s Hyrox race on Hyrox Sponsor. See their verified results and trust score.`;
}

export function xIntentUrl(text: string, url: string): string {
  const params = new URLSearchParams({ text, url });

  return `https://x.com/intent/post?${params.toString()}`;
}

export function whatsappUrl(text: string, url: string): string {
  const params = new URLSearchParams({ text: `${text} ${url}` });

  return `https://wa.me/?${params.toString()}`;
}
