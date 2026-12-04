import type { DestinationPhoto } from '../domain';
import { destinationIdentity } from './destinationIdentity';

export const MAX_DESTINATION_PHOTOS = 3;

export function destinationPhotoKey(destinationId: string | undefined, name: string, country: string): string {
  return destinationIdentity(destinationId, name, country);
}

export function addDestinationPhoto(photos: DestinationPhoto[], photo: DestinationPhoto): DestinationPhoto[] {
  if (photos.length >= MAX_DESTINATION_PHOTOS || photos.some(item => item.id === photo.id)) return photos;
  return [...photos, photo];
}

export function reorderDestinationPhoto(photos: DestinationPhoto[], photoId: string, direction: -1 | 1): DestinationPhoto[] {
  const index = photos.findIndex(photo => photo.id === photoId);
  const next = index + direction;
  if (index < 0 || next < 0 || next >= photos.length) return photos;
  const copy = [...photos];
  [copy[index], copy[next]] = [copy[next], copy[index]];
  return copy;
}

export function setPrimaryDestinationPhoto(photos: DestinationPhoto[], photoId: string): DestinationPhoto[] {
  const index = photos.findIndex(photo => photo.id === photoId);
  if (index <= 0) return photos;
  return [photos[index], ...photos.slice(0, index), ...photos.slice(index + 1)];
}

export function removeDestinationPhoto(photos: DestinationPhoto[], photoId: string): DestinationPhoto[] {
  return photos.filter(photo => photo.id !== photoId);
}
