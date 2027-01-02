export function auctionDescription(zoneLabel: string, athleteName: string, raceName: string, location: string): string {
  const place = location.trim() === '' ? '' : `, ${location.trim()}`;

  return `Bid on the ${zoneLabel} sponsor spot of ${athleteName} at ${raceName}${place}.`;
}
