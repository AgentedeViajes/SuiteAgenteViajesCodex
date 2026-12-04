import type { City, FlightLeg, Trip } from '../domain';
import { addDays, daysBetween, formatDate, isDateOnly } from './date-only';

export type TimelineIssue = { severity: 'warning' | 'error'; confidence?: 'confirmed' | 'possible'; code: string; message: string; entityId?: string };
export type DayEntry = { id: string; number: number; date: string; label: string; cityIds: string[]; details: string[]; hotelNightCityIds: string[] };
export type CityStay = { cityId: string; arrivalDate: string; departureDate: string; nights: number };
export type Timeline = { days: DayEntry[]; stays: CityStay[]; startDate: string; endDate: string; hotelNights: number; transitNights: number; issues: TimelineIssue[] };
export type DayOverride = { text: string; fingerprint: string };

const cityName = (city?: City, fallback = 'Ciudad'): string => city?.name.trim() || fallback;
const validLegs = (legs: FlightLeg[]) => legs.filter(leg => isDateOnly(leg.dateOut) || isDateOnly(leg.dateIn));
const appendUnique = (values: string[], value: string) => { if (value && !values.includes(value)) values.push(value); };
const sentence = (value: string) => value.trim().replace(/[.\s]+$/, '');
const localMinutes = (value: string): number | undefined => {
  const match = /^(?:([01]\d|2[0-3])):([0-5]\d)$/.exec(value.trim());
  return match ? Number(match[1]) * 60 + Number(match[2]) : undefined;
};
const connectionLabel = (city: City, next: City) => {
  const connection = city.connection;
  if (!connection?.mode) return '';
  if (connection.mode === 'Por cuenta del pasajero') return `Desplazamiento hacia ${cityName(next, 'el próximo destino')} por cuenta del pasajero (no incluido).`;
  const subject = connection.mode === 'Avión' ? 'vuelo' : connection.mode.toLowerCase();
  const origin = connection.origin ? ` desde ${connection.origin}` : '';
  const destination = connection.destination || next.name;
  const times = [connection.departureTime && `salida local ${connection.departureTime}`, connection.arrivalTime && `llegada local ${connection.arrivalTime}`].filter(Boolean).join(', ');
  return `Salida en ${subject}${origin}${destination ? ` con destino a ${destination}` : ''}${connection.company ? ` · ${connection.company}` : ''}${connection.serviceNumber ? ` ${connection.serviceNumber}` : ''}${connection.overnight ? ' · conexión nocturna' : ''}${times ? ` (${times})` : ''}${connection.notes.trim() ? ` · ${connection.notes.trim()}` : ''}.`;
};
const excursionLine = (item: City['excursions'][number]) => `${item.time.trim() ? `${item.time.trim()} · ` : ''}${item.name.trim()}${item.description.trim() ? ` — ${item.description.trim()}` : ''}.`;
const arrivalFor = (date: string, index: number, trip: Trip, firstOutboundArrival: string) => {
  if (index === 0 && firstOutboundArrival) return firstOutboundArrival;
  if (index > 0) {
    const prev = trip.cities[index - 1];
    if (isDateOnly(prev.connection?.arrivalDate ?? '')) return prev.connection!.arrivalDate;
  }
  return date;
};

function flightBounds(legs: FlightLeg[]): { departure: string; arrival: string; route: string[] } | null {
  const usable = validLegs(legs);
  if (!usable.length) return null;
  const sorted = [...usable].sort((a, b) => (a.dateOut || a.dateIn).localeCompare(b.dateOut || b.dateIn));
  const first = sorted[0];
  const last = sorted.reduce((current, leg) => (leg.dateIn || leg.dateOut) > (current.dateIn || current.dateOut) ? leg : current, sorted[0]);
  const route = [first.fromCity, ...sorted.map(leg => leg.toCity)].map(x => x.trim()).filter((value, i, all) => value && (i === 0 || value !== all[i - 1]));
  return { departure: first.dateOut, arrival: last.dateIn, route };
}

function flightLine(legs: FlightLeg[], lead: string): string {
  const usable = validLegs(legs);
  if (!usable.length) return '';
  const route = [usable[0].fromCity, ...usable.map(leg => leg.toCity)].map(x => x.trim()).filter((value, i, all) => value && (i === 0 || value !== all[i - 1]));
  return `${lead}${route.length ? ` ${route.join(' – ')}` : ''}.`;
}

function destinationFor(date: string, trip: Trip): string {
  for (const stay of calculateStays(trip).slice().reverse()) {
    if (date >= stay.arrivalDate && date <= stay.departureDate) {
      const city = trip.cities.find(item => item.id === stay.cityId);
      if (city) return cityName(city);
    }
  }
  return '';
}

function calculateStays(trip: Trip): CityStay[] {
  const outbound = trip.outboundIncluded ? flightBounds(trip.outbound) : null;
  let cursor = outbound?.arrival || trip.startDate;
  const stays: CityStay[] = [];
  trip.cities.forEach((city, index) => {
    let arrival = arrivalFor(cursor, index, trip, outbound?.arrival || '');
    if (!isDateOnly(arrival)) arrival = '';
    const departure = arrival ? addDays(arrival, Math.max(0, Math.floor(city.nights))) : '';
    stays.push({ cityId: city.id, arrivalDate: arrival, departureDate: departure, nights: Math.max(0, Math.floor(city.nights)) });
    const connectionArrival = city.connection?.arrivalDate;
    cursor = isDateOnly(connectionArrival ?? '') && departure && connectionArrival! > departure ? connectionArrival! : departure;
  });
  return stays;
}

export function buildTimeline(trip: Trip): Timeline {
  const issues: TimelineIssue[] = [];
  const outbound = trip.outboundIncluded ? flightBounds(trip.outbound) : null;
  const inbound = trip.returnIncluded ? flightBounds(trip.inbound) : null;
  const hotelNights = trip.cities.reduce((sum, city) => sum + Math.max(0, Math.floor(city.nights)), 0);
  const stays = calculateStays(trip);
  const start = outbound?.departure || (isDateOnly(trip.startDate) ? trip.startDate : stays.find(stay => stay.arrivalDate)?.arrivalDate || inbound?.departure || '');
  const finalStay = [...stays].reverse().find(stay => stay.departureDate);
  const itineraryEnd = inbound?.arrival || finalStay?.departureDate || '';
  if (trip.startDate && !isDateOnly(trip.startDate)) issues.push({ severity: 'error', code: 'invalid-start-date', message: 'La fecha de inicio no es válida.' });
  const price = trip.price.trim();
  const validPrice = /^(?:\d+|\d+(?:[.,]\d{1,2})?|\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?)$/.test(price);
  if (price && !validPrice) issues.push({ severity: 'warning', code: 'invalid-price', message: 'Revisá el precio: usá números y, si corresponde, un separador decimal.' });
  for (const [journey, included, legs] of [['ida', trip.outboundIncluded, trip.outbound], ['regreso', trip.returnIncluded, trip.inbound]] as const) {
    if (!included) continue;
    legs.forEach((leg, index) => {
      if (leg.dateOut && !isDateOnly(leg.dateOut) || leg.dateIn && !isDateOnly(leg.dateIn)) issues.push({ severity: 'error', code: 'invalid-flight-date', entityId: leg.id, message: `Revisá una fecha inválida del vuelo de ${journey}, tramo ${index + 1}.` });
      if (!isDateOnly(leg.dateOut) || !isDateOnly(leg.dateIn)) issues.push({ severity: 'warning', code: 'flight-dates-incomplete', entityId: leg.id, message: `Completá las fechas de salida y llegada del tramo ${index + 1} del vuelo de ${journey}; no se supone una fecha faltante.` });
      if (isDateOnly(leg.dateOut) && isDateOnly(leg.dateIn) && leg.dateIn < leg.dateOut) issues.push({ severity: 'error', code: 'flight-date-order', entityId: leg.id, message: `La llegada del tramo ${index + 1} del vuelo de ${journey} es anterior a su salida.` });
      if (!leg.fromCity.trim() || !leg.toCity.trim()) issues.push({ severity: 'warning', code: 'flight-route-incomplete', entityId: leg.id, message: `Completá origen y destino del tramo ${index + 1} del vuelo de ${journey}.` });
      if (index > 0) {
        const previous = legs[index - 1];
        if (previous.toCity.trim() && leg.fromCity.trim() && previous.toCity.trim().toLowerCase() !== leg.fromCity.trim().toLowerCase()) issues.push({ severity: 'warning', code: 'flight-route-disconnected', entityId: leg.id, message: `El tramo ${index + 1} del vuelo de ${journey} no continúa desde la llegada del tramo anterior.` });
        if (isDateOnly(previous.dateIn) && isDateOnly(leg.dateOut) && leg.dateOut < previous.dateIn) issues.push({ severity: 'error', code: 'flight-sequence-order', entityId: leg.id, message: `El tramo ${index + 1} del vuelo de ${journey} sale antes de la llegada del tramo anterior.` });
      }
    });
  }
  if (!trip.cities.length) issues.push({ severity: 'warning', code: 'no-cities', message: 'Agregá al menos una ciudad para calcular las estancias.' });
  trip.cities.forEach((city, index) => {
    const stay = stays[index];
    if (!city.name.trim()) issues.push({ severity: 'warning', code: 'missing-city-name', entityId: city.id, message: `Completá el nombre del destino ${index + 1}.` });
    if (!Number.isFinite(city.nights) || city.nights < 0) issues.push({ severity: 'error', code: 'invalid-nights', entityId: city.id, message: `${cityName(city)} tiene una cantidad de noches inválida.` });
    if (index && stay.arrivalDate && stays[index - 1].departureDate && stay.arrivalDate < stays[index - 1].departureDate) issues.push({ severity: 'warning', code: 'connection-before-departure', entityId: city.id, message: `La llegada a ${cityName(city)} es anterior a la salida calculada del destino previo.` });
    if (city.connection?.departureDate && stay.departureDate && city.connection.departureDate !== stay.departureDate) issues.push({ severity: 'warning', code: 'connection-departure-mismatch', entityId: city.id, message: `La salida de la conexión desde ${cityName(city)} (${formatDate(city.connection.departureDate) || city.connection.departureDate}) no coincide con la salida calculada (${formatDate(stay.departureDate)}).` });
    if (city.connection?.departureDate && city.connection?.arrivalDate && city.connection.arrivalDate < city.connection.departureDate) issues.push({ severity: 'error', code: 'connection-date-order', entityId: city.id, message: `La llegada de la conexión desde ${cityName(city)} es anterior a su salida.` });
    if (index < trip.cities.length - 1 && !city.connection?.mode) issues.push({ severity: 'warning', code: 'missing-connection-mode', entityId: city.id, message: `Definí el medio de conexión entre ${cityName(city)} y ${cityName(trip.cities[index + 1])}.` });
    if (index < trip.cities.length - 1 && city.connection?.mode && city.connection.mode !== 'Por cuenta del pasajero') {
      if (!city.connection.origin.trim() || !city.connection.destination.trim()) issues.push({ severity: 'warning', code: 'connection-route-incomplete', entityId: city.id, message: `Completá origen y destino de la conexión entre ${cityName(city)} y ${cityName(trip.cities[index + 1])}.` });
      const destinationCity = trip.cities.find(item => item.name.trim().toLowerCase() === city.connection!.destination.trim().toLowerCase());
      if (destinationCity && destinationCity.id !== trip.cities[index + 1].id) issues.push({ severity: 'warning', code: 'connection-route-mismatch', entityId: city.id, message: `La conexión cargada desde ${cityName(city)} apunta a ${cityName(destinationCity)}, pero el siguiente destino es ${cityName(trip.cities[index + 1])}.` });
      if (city.connection.overnight && (!isDateOnly(city.connection.departureDate) || !isDateOnly(city.connection.arrivalDate))) issues.push({ severity: 'warning', code: 'overnight-dates-missing', entityId: city.id, message: `Completá las fechas de la conexión nocturna entre ${cityName(city)} y ${cityName(trip.cities[index + 1])}; no se agrega una noche sin esas fechas.` });
    }
    city.excursions.forEach(excursion => {
      if (excursion.stayDay < 1 || excursion.stayDay > stay.nights + 1) issues.push({ severity: 'warning', code: 'excursion-outside-stay', entityId: excursion.id, message: `${excursion.name || 'Una excursión'} quedó fuera de la estancia de ${cityName(city)}. Reasignala; se conserva sin mover.` });
    });
  });
  const reportTimeConflict = (city: City, excursion: City['excursions'][number], event: { date: string; time: string; label: string; direction: 'arrival' | 'departure' }) => {
    const excursionDate = stays[trip.cities.findIndex(item => item.id === city.id)]?.arrivalDate;
    if (!excursionDate) return;
    const scheduledDate = addDays(excursionDate, excursion.stayDay - 1);
    if (scheduledDate !== event.date) return;
    const activityTime = localMinutes(excursion.time);
    const eventTime = localMinutes(event.time);
    if (activityTime === undefined || eventTime === undefined) {
      issues.push({ severity: 'warning', confidence: 'possible', code: 'possible-time-conflict', entityId: excursion.id, message: `La excursión «${excursion.name || 'sin nombre'}» y ${event.label} coinciden el ${formatDate(scheduledDate)}. Falta una o ambas horas para confirmar si se superponen.` });
      return;
    }
    const conflict = event.direction === 'arrival' ? activityTime <= eventTime : activityTime >= eventTime;
    if (conflict) {
      const reason = event.direction === 'arrival' ? `la llegada está prevista a las ${event.time}` : `la salida está prevista a las ${event.time}`;
      issues.push({ severity: 'warning', confidence: 'confirmed', code: 'confirmed-time-conflict', entityId: excursion.id, message: `La excursión «${excursion.name || 'sin nombre'}» empieza a las ${excursion.time}, pero ${event.label} y ${reason} el ${formatDate(scheduledDate)}.` });
    }
  };
  trip.cities.forEach((city, index) => {
    const stay = stays[index];
    const excursions = city.excursions.filter(item => item.name.trim() && item.stayDay >= 1 && item.stayDay <= stay.nights + 1);
    for (const excursion of excursions) {
      const excursionDate = stay.arrivalDate ? addDays(stay.arrivalDate, excursion.stayDay - 1) : '';
      if (!excursionDate) continue;
      if (excursion.stayDay === 1 && city.arrival.included) {
        reportTimeConflict(city, excursion, { date: excursionDate, time: '', label: `el traslado de llegada a ${cityName(city)}`, direction: 'arrival' });
      }
      if (excursion.stayDay === stay.nights + 1 && city.departure.included) {
        reportTimeConflict(city, excursion, { date: excursionDate, time: '', label: `el traslado de salida desde ${cityName(city)}`, direction: 'departure' });
      }
    }
  });
  const knownCity = (name: string) => trip.cities.find(city => city.name.trim().toLocaleLowerCase('es') === name.trim().toLocaleLowerCase('es'));
  for (const leg of [...(trip.outboundIncluded ? trip.outbound : []), ...(trip.returnIncluded ? trip.inbound : [])]) {
    const origin = knownCity(leg.fromCity);
    const destination = knownCity(leg.toCity);
    if (origin) for (const excursion of origin.excursions) {
      if (excursion.name.trim() && excursion.stayDay === stays[trip.cities.indexOf(origin)]?.nights + 1) reportTimeConflict(origin, excursion, { date: leg.dateOut, time: leg.timeOut, label: `el vuelo desde ${cityName(origin)}`, direction: 'departure' });
    }
    if (destination) for (const excursion of destination.excursions) {
      if (excursion.name.trim() && excursion.stayDay === 1) reportTimeConflict(destination, excursion, { date: leg.dateIn, time: leg.timeIn, label: `la llegada del vuelo a ${cityName(destination)}`, direction: 'arrival' });
    }
  }
  trip.cities.slice(0, -1).forEach((city, index) => {
    const next = trip.cities[index + 1];
    const connection = city.connection;
    if (!connection?.mode || connection.mode === 'Por cuenta del pasajero') return;
    const stay = stays[index];
    const arrivalDate = isDateOnly(connection.arrivalDate) ? connection.arrivalDate : stays[index + 1]?.arrivalDate;
    const departureDate = isDateOnly(connection.departureDate) ? connection.departureDate : stay?.departureDate;
    for (const excursion of next.excursions.filter(item => item.stayDay === 1 && item.name.trim())) {
      if (arrivalDate) reportTimeConflict(next, excursion, { date: arrivalDate, time: connection.arrivalTime, label: `la llegada de la conexión a ${cityName(next)} (${connection.mode})`, direction: 'arrival' });
    }
    for (const excursion of city.excursions.filter(item => item.stayDay === stay?.nights + 1 && item.name.trim())) {
      if (departureDate) reportTimeConflict(city, excursion, { date: departureDate, time: connection.departureTime, label: `la salida de la conexión desde ${cityName(city)} (${connection.mode})`, direction: 'departure' });
    }
  });
  if (trip.outboundIncluded && !outbound) issues.push({ severity: 'warning', code: 'outbound-dates-missing', message: 'Completá las fechas de los tramos de ida para integrarlos en el itinerario.' });
  if (trip.returnIncluded && !inbound) issues.push({ severity: 'warning', code: 'return-dates-missing', message: 'Completá las fechas de los tramos de regreso para integrarlos en el itinerario.' });
  if (outbound && isDateOnly(trip.startDate) && outbound.departure !== trip.startDate) issues.push({ severity: 'warning', code: 'outbound-start-mismatch', message: `La fecha de inicio (${formatDate(trip.startDate)}) no coincide con la salida del vuelo (${formatDate(outbound.departure)}). Se conserva la fecha del vuelo.` });
  if (outbound && stays[0]?.arrivalDate && outbound.arrival !== stays[0].arrivalDate) issues.push({ severity: 'warning', code: 'outbound-city-date-mismatch', message: 'La llegada del vuelo de ida no coincide con la fecha calculada de la primera estancia.' });
  if (inbound && finalStay?.departureDate && inbound.departure < finalStay.departureDate) issues.push({ severity: 'warning', code: 'return-before-stay-ends', message: 'El vuelo de regreso sale antes de completar las noches de la última ciudad.' });
  const end = itineraryEnd || start;
  if (start && end && end < start) issues.push({ severity: 'error', code: 'date-order', message: 'La fecha de finalización es anterior al inicio del viaje.' });
  const days: DayEntry[] = [];
  if (start && end && end >= start) {
    const presentedIntroductions = new Set<string>();
    const count = Math.min(daysBetween(start, end) + 1, 730);
    for (let offset = 0; offset < count; offset += 1) {
      const date = addDays(start, offset);
      const cityIds: string[] = [];
      const hotelNightCityIds: string[] = [];
      const details: string[] = [];
      const labelParts: string[] = [];
      const isOutboundDeparture = outbound && date === outbound.departure;
      const isOutboundArrival = outbound && date === outbound.arrival;
      const isReturnDeparture = inbound && date === inbound.departure;
      const isReturnArrival = inbound && date === inbound.arrival;
      if (isOutboundDeparture) {
        appendUnique(labelParts, outbound.route[0] || trip.outbound.find(leg => leg.dateOut === date)?.fromCity || 'Salida internacional');
        if (outbound.route.length > 1) appendUnique(labelParts, outbound.route[outbound.route.length - 1]);
        details.push(flightLine(trip.outbound, 'Salida internacional'));
      }
      stays.forEach((stay, index) => {
        const city = trip.cities[index];
        const nextCity = trip.cities[index + 1];
        const connectionDeparture = isDateOnly(city.connection?.departureDate ?? '') ? city.connection!.departureDate : stay.departureDate;
        const connectionArrival = isDateOnly(city.connection?.arrivalDate ?? '') ? city.connection!.arrivalDate : stays[index + 1]?.arrivalDate;
        if (date === stay.arrivalDate || (date > stay.arrivalDate && date < stay.departureDate)) appendUnique(cityIds, city.id);
        if (date >= stay.arrivalDate && date < stay.departureDate) appendUnique(hotelNightCityIds, city.id);
        if (date === stay.arrivalDate) {
          appendUnique(labelParts, cityName(city));
          if (index === 0 && isOutboundArrival) details.push(`Llegada a ${cityName(city)}.`);
          if (city.arrival.included) details.push(`Traslado desde ${city.arrival.from || 'el punto de llegada'} hasta ${city.arrival.to || 'el hotel'}.`);
          const introKey = city.destinationId || city.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es').trim();
          if (city.intro.trim() && !presentedIntroductions.has(introKey)) {
            details.push(sentence(city.intro) + '.');
            presentedIntroductions.add(introKey);
          }
          details.push(city.hotel.trim() ? `Alojamiento en ${city.hotel.trim()}${city.category.trim() ? ` (${city.category.trim()})` : ''}.` : `Alojamiento en ${cityName(city)} a confirmar.`);
          city.excursions.filter(item => item.name.trim() && item.stayDay === 1).forEach(item => details.push(excursionLine(item)));
        }
        if (date > stay.arrivalDate && date <= stay.departureDate) {
          if (city.meal === 'Desayuno') details.push('Desayuno incluido.');
          else if (city.meal !== 'Solo alojamiento') details.push(`${city.meal}.`);
          city.excursions.filter(item => item.name.trim() && item.stayDay === daysBetween(stay.arrivalDate, date) + 1).forEach(item => details.push(excursionLine(item)));
          if (date < stay.departureDate) details.push(city.hotel.trim() ? `Alojamiento en ${city.hotel.trim()}.` : `Alojamiento en ${cityName(city)} a confirmar.`);
          if (date < stay.departureDate && !city.excursions.some(item => item.name.trim() && item.stayDay === daysBetween(stay.arrivalDate, date) + 1)) details.push(`Día libre para actividades personales en ${cityName(city)}.`);
        }
        if (date === stay.departureDate) {
          appendUnique(labelParts, cityName(city));
          if (city.departure.included && (!isDateOnly(city.connection?.departureDate ?? '') || city.connection!.departureDate === stay.departureDate)) details.push(`Traslado desde ${city.departure.from || 'el hotel'} hasta ${city.departure.to || 'el punto de salida'}.`);
          if (index < trip.cities.length - 1) {
            const next = trip.cities[index + 1];
            if (connectionDeparture === date) details.push(connectionLabel(city, next));
            const nextArrival = stays[index + 1]?.arrivalDate;
            if (nextArrival === date) {
              appendUnique(cityIds, next.id);
              appendUnique(labelParts, cityName(next));
              if (next.arrival.included) details.push(`Traslado desde ${next.arrival.from || 'el punto de llegada'} hasta ${next.arrival.to || 'el hotel'}.`);
              if (next.hotel.trim()) details.push(`Alojamiento en ${next.hotel.trim()}${next.category.trim() ? ` (${next.category.trim()})` : ''}.`);
              else details.push(`Alojamiento en ${cityName(next)} a confirmar.`);
            }
          } else if (!inbound || inbound.departure !== date) details.push('Fin de los servicios contratados.');
        }
        if (nextCity && connectionDeparture === date && connectionDeparture !== stay.departureDate) {
          appendUnique(labelParts, cityName(city));
          if (city.departure.included) details.push(`Traslado desde ${city.departure.from || 'el hotel'} hasta ${city.departure.to || 'el punto de salida'}.`);
          details.push(connectionLabel(city, nextCity));
        }
        if (nextCity && connectionArrival && date > connectionDeparture && date < connectionArrival) {
          appendUnique(labelParts, `${cityName(city)} / ${cityName(nextCity)}`);
          details.push(`Conexión en curso hacia ${cityName(nextCity)}${city.connection?.overnight ? ', con conexión nocturna' : ''}.`);
        }
        if (nextCity && connectionArrival === date && date !== stays[index + 1]?.arrivalDate) {
          appendUnique(cityIds, nextCity.id);
          appendUnique(labelParts, cityName(nextCity));
          details.push(`Llegada a ${cityName(nextCity)}.`);
          if (nextCity.arrival.included) details.push(`Traslado desde ${nextCity.arrival.from || 'el punto de llegada'} hasta ${nextCity.arrival.to || 'el hotel'}.`);
          details.push(nextCity.hotel.trim() ? `Alojamiento en ${nextCity.hotel.trim()}.` : `Alojamiento en ${cityName(nextCity)} a confirmar.`);
        }
      });
      const activeFlightLegs = [...(outbound ? trip.outbound : []), ...(inbound ? trip.inbound : [])].filter(leg => leg.dateOut === date || leg.dateIn === date);
      for (const leg of activeFlightLegs) {
        if (leg.dateOut === date && !(isOutboundDeparture && leg === trip.outbound[0]) && !(isReturnDeparture && leg === trip.inbound[0])) details.push(`Tramo aéreo${leg.fromCity && leg.toCity ? ` ${leg.fromCity} – ${leg.toCity}` : ''}${leg.number ? ` · ${leg.number}` : ''}${leg.timeOut ? `, salida local ${leg.timeOut}` : ''}.`);
        if (leg.dateIn === date && !(isOutboundArrival && leg === trip.outbound.at(-1)) && !(isReturnArrival && leg === trip.inbound.at(-1))) details.push(`Llegada aérea${leg.toCity ? ` a ${leg.toCity}` : ''}${leg.timeIn ? ` a las ${leg.timeIn}` : ''}.`);
        else if (leg.dateIn === date && leg.timeIn) details.push(`Llegada local ${leg.timeIn}.`);
        if (leg.dateOut === date && ((isOutboundDeparture && leg === trip.outbound[0]) || (isReturnDeparture && leg === trip.inbound[0])) && leg.timeOut) details.push(`Salida local ${leg.timeOut}.`);
      }
      const inTransit = (outbound && date > outbound.departure && date < outbound.arrival) || (inbound && date > inbound.departure && date < inbound.arrival) || trip.cities.some((city, index) => {
        const departure = isDateOnly(city.connection?.departureDate ?? '') ? city.connection!.departureDate : stays[index]?.departureDate;
        const arrival = isDateOnly(city.connection?.arrivalDate ?? '') ? city.connection!.arrivalDate : stays[index + 1]?.arrivalDate;
        return Boolean(departure && arrival && date > departure && date < arrival);
      });
      if (isReturnDeparture) {
        const from = inbound.route[0] || trip.inbound.find(leg => leg.dateOut === date)?.fromCity;
        if (from) appendUnique(labelParts, from);
        if (inbound.route.length > 1) appendUnique(labelParts, inbound.route[inbound.route.length - 1]);
        details.push(flightLine(trip.inbound, 'Salida internacional de regreso'));
      }
      if (isReturnArrival) {
        const to = inbound.route.at(-1) || trip.inbound.find(leg => leg.dateIn === date)?.toCity;
        if (to) appendUnique(labelParts, to);
        details.push(`Llegada a ${to || 'destino final'}.`);
      }
      if (inTransit) details.push('En tránsito aéreo, según las fechas de los tramos.');
      if (!labelParts.length) {
        const location = destinationFor(date, trip);
        if (location) appendUnique(labelParts, location);
      }
      if (!details.length && hotelNightCityIds.length) details.push(`Estancia en ${cityName(trip.cities.find(city => city.id === hotelNightCityIds[0]))}.`);
      if (!details.length && inTransit) details.push('Jornada en tránsito.');
      if (!details.length && !cityIds.length && !inTransit) details.push('Jornada de viaje.');
      days.push({ id: `${date}:${cityIds.join(',')}`, number: days.length + 1, date, label: labelParts.join(' / ') || 'Día de viaje', cityIds, details: [...new Set(details.filter(Boolean))], hotelNightCityIds });
    }
  }
  const returnTransit = inbound && daysBetween(inbound.departure, inbound.arrival) > 0 ? daysBetween(inbound.departure, inbound.arrival) : 0;
  const outboundTransit = outbound && daysBetween(outbound.departure, outbound.arrival) > 0 ? daysBetween(outbound.departure, outbound.arrival) : 0;
  const connectionTransit = trip.cities.slice(0, -1).reduce((sum, city, index) => {
    const departure = isDateOnly(city.connection?.departureDate ?? '') ? city.connection!.departureDate : stays[index]?.departureDate;
    const arrival = isDateOnly(city.connection?.arrivalDate ?? '') ? city.connection!.arrivalDate : stays[index + 1]?.arrivalDate;
    return departure && arrival && arrival > departure ? sum + daysBetween(departure, arrival) : sum;
  }, 0);
  return { days, stays, startDate: start, endDate: end, hotelNights, transitNights: outboundTransit + returnTransit + connectionTransit, issues };
}

export function dayFingerprint(trip: Trip, day: DayEntry): string {
  const cityIds = new Set(day.cityIds.concat(day.hotelNightCityIds));
  const cities = trip.cities.filter(city => cityIds.has(city.id)).map(city => ({ id: city.id, name: city.name, destinationId: city.destinationId, introSourceId: city.introSourceId, introSourceText: city.introSourceText, hotel: city.hotel, category: city.category, meal: city.meal, intro: city.intro, arrival: city.arrival, departure: city.departure, excursions: city.excursions, connection: city.connection, nights: city.nights }));
  const flights = [...(trip.outboundIncluded ? trip.outbound : []), ...(trip.returnIncluded ? trip.inbound : [])].filter(leg => leg.dateOut === day.date || leg.dateIn === day.date);
  return JSON.stringify({ date: day.date, label: day.label, details: day.details, cities, flights });
}

export function buildReducedText(trip: Trip, timeline: Timeline): string {
  const lines = [trip.title.trim() || 'Itinerario de viaje', trip.agency.trim(), trip.passenger.trim() ? `Para ${trip.passenger.trim()}` : '', flightLine(trip.outboundIncluded ? trip.outbound : [], 'Vuelos internacionales de ida'), ...trip.cities.flatMap((city, index) => {
    const stay = timeline.stays[index];
    const dates = stay?.arrivalDate && stay.departureDate ? ` · ${formatDate(stay.arrivalDate, { day: 'numeric', month: 'long' })} al ${formatDate(stay.departureDate, { day: 'numeric', month: 'long', year: 'numeric' })}` : '';
    const items = [`${cityName(city).toUpperCase()} — ${city.nights} ${city.nights === 1 ? 'noche' : 'noches'}${dates}`];
    items.push(city.hotel.trim() ? `${city.hotel.trim()}${city.category.trim() ? ` · ${city.category.trim()}` : ''}${city.meal !== 'Solo alojamiento' ? ` · ${city.meal}` : ''}.` : `Alojamiento a confirmar${city.meal !== 'Solo alojamiento' ? ` · ${city.meal}` : ''}.`);
    if (city.arrival.included) items.push(`Traslado IN: ${city.arrival.from} – ${city.arrival.to}.`);
    if (city.departure.included) items.push(`Traslado OUT: ${city.departure.from} – ${city.departure.to}.`);
    city.excursions.filter(item => item.name.trim()).forEach(item => items.push(excursionLine(item)));
    if (index < trip.cities.length - 1 && city.connection?.mode) items.push(connectionLabel(city, trip.cities[index + 1]));
    return items;
  }), flightLine(trip.returnIncluded ? trip.inbound : [], 'Vuelos internacionales de regreso')];
  if (trip.price.trim()) lines.push(`Precio por persona: ${trip.currency} ${trip.price.trim()} en base ${trip.basis.toLowerCase()}.`);
  if (trip.agent.trim()) lines.push(`Cotizado por: ${trip.agent.trim()}.`);
  if (trip.contact.trim()) lines.push(trip.contact.trim());
  if (trip.notes.trim()) lines.push(trip.notes.trim());
  return lines.filter(Boolean).join('\n\n');
}

export function buildDetailedText(trip: Trip, timeline: Timeline, overrides: Record<string, DayOverride> = {}, preserveStale = false): string {
  const lines = [trip.title.trim() || 'Itinerario de viaje', trip.agency.trim(), trip.passenger.trim() ? `Para ${trip.passenger.trim()}` : '', ...timeline.days.map(day => {
    const override = overrides[day.id];
    const detail = override && (override.fingerprint === dayFingerprint(trip, day) || preserveStale) ? override.text.trim() : day.details.join(' ');
    return [`DÍA ${day.number} — ${formatDate(day.date).toUpperCase()}`, day.label.toUpperCase(), detail].filter(Boolean).join('\n');
  })];
  if (trip.price.trim()) lines.push(`Precio por persona: ${trip.currency} ${trip.price.trim()} en base ${trip.basis.toLowerCase()}.`);
  if (trip.agent.trim()) lines.push(`Cotizado por: ${trip.agent.trim()}.`);
  return lines.filter(Boolean).join('\n\n');
}
