import type { City } from '../domain';
import { destinationNameMatches, findDestinationById } from './index';
import type { Destination } from './types';
import { destinationIdentity } from '../services/destinationIdentity';

export function selectLibraryDestination(city: City, destination: Destination): City {
  const introWasCustomized = Boolean(city.intro.trim()) &&
    (city.introSourceId === undefined || city.intro !== city.introSourceText);
  return {
    ...city,
    name: destination.name,
    country: destination.country,
    destinationId: destination.id,
    intro: introWasCustomized ? city.intro : destination.introduction,
    introSourceId: introWasCustomized ? city.introSourceId : destination.id,
    introSourceText: introWasCustomized ? city.introSourceText : destination.introduction,
    introDestinationKey: introWasCustomized ? city.introDestinationKey : `id:${destination.id}`,
    introAttribution: introWasCustomized ? city.introAttribution : undefined,
  };
}

export function introductionNeedsReview(city: City): boolean {
  if (!city.intro.trim()) return false;
  const selected = findDestinationById(city.destinationId);
  if (selected && (!destinationNameMatches(city.name, selected) || city.introSourceId !== selected.id)) return true;
  return Boolean(city.introDestinationKey && city.introDestinationKey !== destinationIdentity(city.destinationId, city.name, city.country));
}

export function keepCurrentIntroduction(city: City): City {
  const selected = findDestinationById(city.destinationId);
  if (selected && destinationNameMatches(city.name, selected)) {
    return { ...city, introSourceId: city.destinationId, introSourceText: city.intro, introDestinationKey: `id:${city.destinationId}` };
  }
  return { ...city, destinationId: undefined, introSourceId: undefined, introSourceText: city.intro, introDestinationKey: destinationIdentity(undefined, city.name, city.country) };
}

export function restoreLibraryIntroduction(city: City): City {
  const destination = findDestinationById(city.destinationId);
  if (!destination) return city;
  return { ...city, intro: destination.introduction, introSourceId: destination.id, introSourceText: destination.introduction, introDestinationKey: `id:${destination.id}`, introAttribution: undefined };
}

export function removeIntroduction(city: City): City {
  return { ...city, intro: '', introSourceId: city.destinationId, introSourceText: '', introDestinationKey: undefined, introAttribution: undefined };
}

export function editIntroduction(city: City, intro: string): City {
  return { ...city, intro, introDestinationKey: city.introDestinationKey || destinationIdentity(city.destinationId, city.name, city.country) };
}
