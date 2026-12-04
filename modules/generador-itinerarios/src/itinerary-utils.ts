import { uid } from './domain';
import type { City } from './domain';

export function duplicateCity(city: City): City {
  return { ...city, id: uid(), destinationPhotos: [], photoDestinationKey: undefined, excursions: city.excursions.map(excursion => ({ ...excursion, id: uid() })) };
}

export function moveCity(cities: City[], cityId: string, offset: number): City[] {
  const from = cities.findIndex(city => city.id === cityId);
  const to = from + offset;
  if (from < 0 || to < 0 || to >= cities.length) return cities;
  const next = [...cities];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

export function totalHotelNights(cities: City[]): number {
  return cities.reduce((sum, city) => sum + Math.max(0, city.nights), 0);
}
