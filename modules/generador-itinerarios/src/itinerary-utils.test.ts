import { describe, expect, it } from 'vitest';
import { newCity } from './domain';
import { duplicateCity, moveCity, totalHotelNights } from './itinerary-utils';

describe('operaciones básicas de itinerario', () => {
  it('duplica ciudad y actividades con identificadores estables nuevos', () => {
    const city = { ...newCity(), name: 'Roma', excursions: [{ id: 'exc-1', name: 'Coliseo', description: '', stayDay: 2, time: '' }] };
    const copy = duplicateCity(city);
    expect(copy.name).toBe('Roma');
    expect(copy.id).not.toBe(city.id);
    expect(copy.excursions[0].id).not.toBe(city.excursions[0].id);
    expect(city.excursions[0].id).toBe('exc-1');
  });

  it('reordena ciudades sin cambiar las identidades de actividades', () => {
    const a = { ...newCity(), name: 'Roma' };
    const b = { ...newCity(), name: 'Florencia', excursions: [{ id: 'stable-exc', name: 'Museo', description: '', stayDay: 1, time: '' }] };
    const moved = moveCity([a, b], a.id, 1);
    expect(moved.map(city => city.name)).toEqual(['Florencia', 'Roma']);
    expect(moved[0].excursions[0].id).toBe('stable-exc');
    expect(moveCity([a, b], a.id, -1)).toEqual([a, b]);
  });

  it('suma noches de alojamiento, sin añadir noches de viaje', () => {
    expect(totalHotelNights([{ ...newCity(), nights: 3 }, { ...newCity(), nights: 2 }])).toBe(5);
  });
});
