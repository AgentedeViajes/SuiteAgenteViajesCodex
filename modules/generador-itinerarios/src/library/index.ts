import libraryData from './data/europe.json';
import type { Destination, DestinationLibraryData } from './types';

const data = libraryData as DestinationLibraryData;

export const destinationCountries = data.countries;
export const destinations: Destination[] = data.countries.flatMap(group => group.destinations);

export function findDestinationById(id: string | undefined): Destination | undefined {
  return id ? destinations.find(destination => destination.id === id) : undefined;
}

export function normalizeDestinationText(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es').replace(/[’']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}

export function destinationAliases(destination: Destination): string[] {
  return [destination.name, ...destination.aliases.es, ...destination.aliases.en, ...destination.aliases.local]
    .map(normalizeDestinationText)
    .filter(Boolean);
}

export function destinationNameMatches(name: string, destination: Destination): boolean {
  const query = normalizeDestinationText(name);
  return Boolean(query && destinationAliases(destination).includes(query));
}

export function searchDestinations(query: string, countryCode?: string, limit = 8): Destination[] {
  const normalized = normalizeDestinationText(query);
  if (normalized.length < 2) return [];
  const words = normalized.split(' ');
  return destinations
    .filter(destination => !countryCode || destination.countryCode === countryCode)
    .map(destination => {
      const aliases = destinationAliases(destination);
      const exact = aliases.includes(normalized);
      const prefix = aliases.some(alias => alias.startsWith(normalized) || words.every(word => alias.split(' ').some(part => part.startsWith(word))));
      return { destination, rank: exact ? 0 : prefix ? 1 : 2 };
    })
    .filter(result => result.rank < 2)
    .sort((a, b) => a.rank - b.rank || a.destination.name.localeCompare(b.destination.name, 'es'))
    .slice(0, limit)
    .map(result => result.destination);
}

export function matchDestination(name: string, countryCode?: string): Destination | undefined {
  const query = normalizeDestinationText(name);
  if (!query) return undefined;
  const matches = destinations.filter(destination => (!countryCode || destination.countryCode === countryCode) && destinationAliases(destination).includes(query));
  return matches.length === 1 ? matches[0] : undefined;
}
