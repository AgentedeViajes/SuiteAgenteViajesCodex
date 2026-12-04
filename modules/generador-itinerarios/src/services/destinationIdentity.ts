import { destinationNameMatches, findDestinationById, normalizeDestinationText } from '../library';

export function destinationIdentity(destinationId: string | undefined, name: string, country: string): string {
  const linked = findDestinationById(destinationId);
  if (linked && destinationNameMatches(name, linked)) return `id:${destinationId}`;
  const normalized = normalizeDestinationText(`${name} ${country}`);
  return normalized ? `manual:${normalized}` : '';
}
