import { describe, expect, it } from 'vitest';
import { initialTrip, newCity, newConnection, newLeg } from '../domain';
import type { City, Trip } from '../domain';
import { addDays, daysBetween, formatDate, isDateOnly } from './date-only';
import { buildDetailedText, buildReducedText, buildTimeline, dayFingerprint } from './timeline';

const city = (name: string, nights: number, patch: Partial<City> = {}): City => ({ ...newCity(), id: name.toLowerCase().replaceAll(' ', '-'), name, country: 'Prueba', nights, hotel: `Hotel ${name}`, ...patch });
const flight = (fromCity: string, toCity: string, dateOut: string, dateIn: string) => ({ ...newLeg(), id: `${fromCity}-${toCity}-${dateOut}`, fromCity, toCity, dateOut, dateIn, timeOut: '22:15', timeIn: '09:30' });
const tripWith = (cities: City[], startDate = '2027-05-11'): Trip => ({ ...initialTrip(), startDate, cities });
const dailyRouteTrip = (): Trip => {
  const rome = city('Roma', 3, { connection: { ...newConnection(), mode: 'Tren', origin: 'Roma Termini', destination: 'Firenze SMN' } });
  const florence = city('Florencia', 2, { connection: { ...newConnection(), mode: 'Tren', origin: 'Firenze SMN', destination: 'Venezia S. Lucia' } });
  const venice = city('Venecia', 2);
  return { ...tripWith([rome, florence, venice]), outboundIncluded: true, outbound: [flight('Buenos Aires', 'Roma', '2027-05-10', '2027-05-11')], returnIncluded: true, inbound: [flight('Venecia', 'Buenos Aires', '2027-05-18', '2027-05-19')] };
};

describe('fechas de calendario sin conversión de zona horaria', () => {
  it('valida fechas reales y rechaza entradas imposibles', () => { expect(isDateOnly('2027-02-28')).toBe(true); expect(isDateOnly('2027-02-29')).toBe(false); expect(isDateOnly('2027-13-01')).toBe(false); });
  it('suma días en cambios de mes y año', () => { expect(addDays('2027-01-31', 1)).toBe('2027-02-01'); expect(addDays('2027-12-31', 1)).toBe('2028-01-01'); });
  it('respeta años bisiestos', () => { expect(addDays('2028-02-28', 1)).toBe('2028-02-29'); expect(addDays('2028-02-29', 1)).toBe('2028-03-01'); });
  it('calcula diferencias de fechas sin depender de zona horaria', () => { expect(daysBetween('2027-05-10', '2027-05-19')).toBe(9); expect(daysBetween('2027-05-19', '2027-05-10')).toBe(-9); });
  it('formatea fechas preservando el día local ingresado', () => { expect(formatDate('2027-05-11')).toContain('11 de mayo de 2027'); });
});

describe('motor cronológico de estancias y servicios', () => {
  it('resuelve el ejemplo obligatorio con 10 jornadas, 7 noches hotel y 2 noches de tránsito', () => {
    const result = buildTimeline(dailyRouteTrip());
    expect(result.days.map(day => day.date)).toEqual(Array.from({ length: 10 }, (_, index) => addDays('2027-05-10', index)));
    expect(result.days.map(day => day.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(result.days.map(day => day.label)).toEqual(['Buenos Aires / Roma', 'Roma', 'Roma', 'Roma', 'Roma / Florencia', 'Florencia', 'Florencia / Venecia', 'Venecia', 'Venecia / Buenos Aires', 'Buenos Aires']);
    expect(result.hotelNights).toBe(7);
    expect(result.transitNights).toBe(2);
    expect(result.startDate).toBe('2027-05-10');
    expect(result.endDate).toBe('2027-05-19');
    expect(result.stays.map(stay => [stay.arrivalDate, stay.departureDate])).toEqual([['2027-05-11', '2027-05-14'], ['2027-05-14', '2027-05-16'], ['2027-05-16', '2027-05-18']]);
    expect(result.days[1].details.join(' ')).toContain('Llegada a Roma');
    expect(result.days[4].details.join(' ')).toContain('tren');
    expect(result.days[8].details.join(' ')).toContain('Salida internacional de regreso');
    expect(result.days[9].details.join(' ')).toContain('Llegada a Buenos Aires');
  });

  it('muestra los siete días de alojamiento en sus noches y nunca agrega hotel en salida', () => {
    const result = buildTimeline(dailyRouteTrip());
    expect(result.days.filter(day => day.hotelNightCityIds.length).map(day => day.date)).toEqual(['2027-05-11', '2027-05-12', '2027-05-13', '2027-05-14', '2027-05-15', '2027-05-16', '2027-05-17']);
    expect(result.days.find(day => day.date === '2027-05-14')?.hotelNightCityIds).toEqual(['florencia']);
    expect(result.days.find(day => day.date === '2027-05-18')?.hotelNightCityIds).toEqual([]);
  });

  it('calcula ciudad única y estancia de una noche sin vuelos', () => {
    const result = buildTimeline(tripWith([city('Lisboa', 1)]));
    expect(result.days.map(day => day.date)).toEqual(['2027-05-11', '2027-05-12']);
    expect(result.hotelNights).toBe(1);
    expect(result.stays[0]).toMatchObject({ arrivalDate: '2027-05-11', departureDate: '2027-05-12' });
  });

  it('calcula un circuito de varias ciudades desde la fecha indicada', () => {
    const result = buildTimeline(tripWith([city('Roma', 2), city('Florencia', 2), city('Venecia', 1)]));
    expect(result.stays.map(stay => [stay.arrivalDate, stay.departureDate])).toEqual([['2027-05-11', '2027-05-13'], ['2027-05-13', '2027-05-15'], ['2027-05-15', '2027-05-16']]);
    expect(result.days).toHaveLength(6);
  });

  it('acepta vuelo internacional directo con llegada el mismo día', () => {
    const trip = { ...tripWith([city('Santiago', 1)], '2027-06-01'), outboundIncluded: true, outbound: [flight('Buenos Aires', 'Santiago', '2027-06-01', '2027-06-01')] };
    const result = buildTimeline(trip);
    expect(result.days).toHaveLength(2);
    expect(result.transitNights).toBe(0);
    expect(result.days[0].details.join(' ')).toContain('Salida internacional');
    expect(result.days[0].details.join(' ')).toContain('Llegada a Santiago');
  });

  it('resuelve vuelo con escala y llegada al día siguiente sin crear estancia en la escala', () => {
    const first = { ...flight('Buenos Aires', 'Lima', '2027-06-01', '2027-06-01'), id: 'leg-1', number: 'XX100' };
    const second = { ...flight('Lima', 'Madrid', '2027-06-01', '2027-06-02'), id: 'leg-2', number: 'XX200' };
    const result = buildTimeline({ ...tripWith([city('Madrid', 1)]), outboundIncluded: true, outbound: [first, second] });
    expect(result.days).toHaveLength(3);
    expect(result.days[0].details.join(' ')).toContain('Buenos Aires – Lima – Madrid');
    expect(result.days.some(day => day.label.includes('Lima'))).toBe(false);
    expect(result.days[0].details.join(' ')).toContain('Llegada aérea a Lima');
    expect(result.days[0].details.join(' ')).toContain('Tramo aéreo Lima – Madrid');
    expect(result.days[2].label).toBe('Madrid');
    expect(result.transitNights).toBe(1);
  });

  it('conserva horas locales de salida y llegada sin conversión', () => {
    const leg = { ...flight('Buenos Aires', 'Madrid', '2027-06-01', '2027-06-02'), timeOut: '23:40', timeIn: '17:05' };
    const result = buildTimeline({ ...tripWith([city('Madrid', 1)]), outboundIncluded: true, outbound: [leg] });
    expect(result.days[0].details.join(' ')).toContain('23:40');
    expect(result.days[1].details.join(' ')).toContain('17:05');
  });

  it('conserva fechas aunque la conexión aérea incluya una escala sin hotel turístico', () => {
    const legs = [flight('Buenos Aires', 'Bogotá', '2027-06-01', '2027-06-01'), flight('Bogotá', 'Madrid', '2027-06-01', '2027-06-02')];
    const result = buildTimeline({ ...tripWith([city('Madrid', 1)]), outboundIncluded: true, outbound: legs });
    expect(result.stays[0].arrivalDate).toBe('2027-06-02');
    expect(result.days.filter(day => day.hotelNightCityIds.length)).toHaveLength(1);
    expect(result.hotelNights).toBe(1);
  });

  it('integra viaje de solo ida sin agregar un vuelo de regreso', () => {
    const result = buildTimeline({ ...tripWith([city('París', 2)]), outboundIncluded: true, outbound: [flight('Buenos Aires', 'París', '2027-08-01', '2027-08-02')] });
    expect(result.startDate).toBe('2027-08-01');
    expect(result.days.at(-1)?.date).toBe('2027-08-04');
    expect(result.days.some(day => day.details.some(line => line.includes('Vuelo de regreso')))).toBe(false);
  });

  it('integra regreso sin vuelo de ida', () => {
    const result = buildTimeline({ ...tripWith([city('Londres', 2)], '2027-09-01'), returnIncluded: true, inbound: [flight('Londres', 'Buenos Aires', '2027-09-03', '2027-09-04')] });
    expect(result.days.at(-1)?.date).toBe('2027-09-04');
    expect(result.days[2].details.join(' ')).toContain('Salida internacional de regreso');
    expect(result.days[3].details.join(' ')).toContain('Llegada a Buenos Aires');
  });

  it('mantiene las fechas de vuelo aunque contradigan la noche calculada y advierte', () => {
    const result = buildTimeline({ ...tripWith([city('Madrid', 1)], '2027-06-02'), outboundIncluded: true, outbound: [flight('Buenos Aires', 'Madrid', '2027-06-01', '2027-06-03')] });
    expect(result.issues.some(issue => issue.code === 'outbound-start-mismatch')).toBe(true);
    expect(result.stays[0].arrivalDate).toBe('2027-06-03');
  });

  it('no supone la fecha faltante de un tramo internacional incompleto', () => {
    const leg = { ...flight('Buenos Aires', 'Madrid', '', '2027-06-02'), dateOut: '' };
    const result = buildTimeline({ ...tripWith([city('Madrid', 1)], ''), outboundIncluded: true, outbound: [leg] });
    expect(result.startDate).toBe('2027-06-02');
    expect(result.days.map(day => day.date)).toEqual(['2027-06-02', '2027-06-03']);
    expect(result.issues.some(issue => issue.code === 'flight-dates-incomplete')).toBe(true);
  });

  it('detecta cuando reordenar destinos deja una conexión apuntando a la ciudad anterior', () => {
    const first = city('Milán', 1, { connection: { ...newConnection(), mode: 'Tren', origin: 'Milán', destination: 'Como' } });
    const moved = tripWith([first, city('Interlaken', 1), city('Como', 1)]);
    expect(buildTimeline(moved).issues.some(issue => issue.code === 'connection-route-mismatch')).toBe(true);
  });

  it('acepta formatos de precio decimal habituales y advierte un valor inválido sin bloquear la generación', () => {
    expect(buildTimeline({ ...tripWith([city('Roma', 1)]), price: '2.890,00' }).issues.some(issue => issue.code === 'invalid-price')).toBe(false);
    const result = buildTimeline({ ...tripWith([city('Roma', 1)]), price: '12..34' });
    expect(result.issues.some(issue => issue.code === 'invalid-price')).toBe(true);
    expect(result.days).toHaveLength(2);
  });

  it('mantiene conexión en tren dentro de una única jornada de llegada', () => {
    const first = city('Milán', 1, { connection: { ...newConnection(), mode: 'Tren', company: 'Trenitalia' } });
    const result = buildTimeline(tripWith([first, city('Como', 1)]));
    expect(result.days.find(day => day.date === '2027-05-12')?.label).toBe('Milán / Como');
    expect(result.days.map(day => day.date)).toEqual(['2027-05-11', '2027-05-12', '2027-05-13']);
  });

  it.each(['Avión', 'Tren', 'Bus', 'Ferry', 'Traslado privado', 'Auto de alquiler', 'Otro'] as const)('redacta la conexión %s hacia el destino siguiente', mode => {
    const from = city('Origen', 1, { connection: { ...newConnection(), mode, destination: 'Destino' } });
    expect(buildTimeline(tripWith([from, city('Destino', 1)])).days[1].details.join(' ')).toContain(mode === 'Avión' ? 'vuelo' : mode.toLowerCase());
  });

  it('identifica conexión pagada por pasajero como no incluida', () => {
    const from = city('Roma', 1, { connection: { ...newConnection(), mode: 'Por cuenta del pasajero' } });
    const text = buildTimeline(tripWith([from, city('Florencia', 1)])).days[1].details.join(' ');
    expect(text).toContain('por cuenta del pasajero');
    expect(text).toContain('no incluido');
  });

  it('integra conexión nocturna con llegada al día posterior sin inventar hotel intermedio', () => {
    const from = city('Tirano', 1, { connection: { ...newConnection(), mode: 'Tren', departureDate: '2027-05-12', arrivalDate: '2027-05-14', overnight: true } });
    const to = city('St. Moritz', 1);
    const result = buildTimeline(tripWith([from, to]));
    expect(result.days.map(day => day.date)).toEqual(['2027-05-11', '2027-05-12', '2027-05-13', '2027-05-14', '2027-05-15']);
    expect(result.days[2].details.join(' ')).toContain('conexión nocturna');
    expect(result.days[2].hotelNightCityIds).toEqual([]);
    expect(result.transitNights).toBe(2);
  });

  it('advierte como conflicto confirmado si una conexión llega después del inicio de una excursión', () => {
    const rome = city('Roma', 1, { connection: { ...newConnection(), mode: 'Tren', origin: 'Roma Termini', destination: 'Firenze SMN', departureDate: '2027-05-12', departureTime: '10:00', arrivalDate: '2027-05-12', arrivalTime: '11:36' } });
    const florence = city('Florencia', 2, { excursions: [{ id: 'uffizi', name: 'Galería Uffizi', description: '', stayDay: 1, time: '10:00' }] });
    const result = buildTimeline(tripWith([rome, florence]));
    const issue = result.issues.find(item => item.code === 'confirmed-time-conflict');
    expect(issue?.entityId).toBe('uffizi');
    expect(issue?.confidence).toBe('confirmed');
    expect(issue?.message).toContain('11:36');
    expect(issue?.message).toContain('10:00');
    expect(issue?.message).toContain('Florencia');
  });

  it('marca como posible y no confirmado el cruce del mismo día si falta una hora', () => {
    const rome = city('Roma', 1, { connection: { ...newConnection(), mode: 'Tren', arrivalDate: '2027-05-12', arrivalTime: '' } });
    const florence = city('Florencia', 1, { excursions: [{ id: 'paseo', name: 'Paseo por el centro', description: '', stayDay: 1, time: '10:00' }] });
    const result = buildTimeline(tripWith([rome, florence]));
    expect(result.issues.some(item => item.code === 'possible-time-conflict' && item.confidence === 'possible' && item.entityId === 'paseo')).toBe(true);
    expect(result.issues.some(item => item.code === 'confirmed-time-conflict')).toBe(false);
  });

  it('no señala conflicto cuando la conexión llega antes de la excursión', () => {
    const rome = city('Roma', 1, { connection: { ...newConnection(), mode: 'Tren', arrivalDate: '2027-05-12', arrivalTime: '09:15' } });
    const florence = city('Florencia', 1, { excursions: [{ id: 'paseo', name: 'Paseo por el centro', description: '', stayDay: 1, time: '10:00' }] });
    const result = buildTimeline(tripWith([rome, florence]));
    expect(result.issues.some(item => item.code.endsWith('time-conflict'))).toBe(false);
  });

  it('advierte llegada tardía de un vuelo internacional frente a una excursión de llegada', () => {
    const roma = city('Roma', 1, { excursions: [{ id: 'tour', name: 'Visita guiada', description: '', stayDay: 1, time: '10:00' }] });
    const leg = { ...flight('Buenos Aires', 'Roma', '2027-05-10', '2027-05-11'), timeIn: '11:36' };
    const result = buildTimeline({ ...tripWith([roma], '2027-05-10'), outboundIncluded: true, outbound: [leg] });
    expect(result.issues.some(issue => issue.code === 'confirmed-time-conflict' && issue.entityId === 'tour')).toBe(true);
  });

  it('advierte una excursión que comienza después de la salida de conexión', () => {
    const rome = city('Roma', 2, { connection: { ...newConnection(), mode: 'Tren', departureDate: '2027-05-13', departureTime: '10:00', arrivalDate: '2027-05-13', arrivalTime: '11:30' }, excursions: [{ id: 'tour-out', name: 'Visita de despedida', description: '', stayDay: 3, time: '11:00' }] });
    const result = buildTimeline(tripWith([rome, city('Florencia', 1)]));
    expect(result.issues.some(issue => issue.code === 'confirmed-time-conflict' && issue.entityId === 'tour-out')).toBe(true);
  });

  it('advierte sobre traslado de llegada sin inventar una hora de traslado', () => {
    const arrival = city('Roma', 1, { arrival: { included: true, from: 'Aeropuerto', to: 'Hotel' }, excursions: [{ id: 'coliseo', name: 'Coliseo', description: '', stayDay: 1, time: '09:00' }] });
    const result = buildTimeline(tripWith([arrival]));
    expect(result.issues.some(item => item.code === 'possible-time-conflict' && item.entityId === 'coliseo')).toBe(true);
    expect(result.issues.some(item => item.code === 'confirmed-time-conflict')).toBe(false);
  });

  it('coloca traslados IN y OUT solo cuando fueron seleccionados', () => {
    const selected = city('Roma', 1, { arrival: { included: true, from: 'Aeropuerto', to: 'Hotel' }, departure: { included: true, from: 'Hotel', to: 'Estación' } });
    const result = buildTimeline(tripWith([selected, city('Florencia', 1)]));
    expect(result.days[0].details.join(' ')).toContain('Traslado desde Aeropuerto hasta Hotel');
    expect(result.days[1].details.join(' ')).toContain('Traslado desde Hotel hasta Estación');
    expect(buildTimeline(tripWith([city('Roma', 1)])).days.flatMap(day => day.details).some(line => line.includes('Traslado'))).toBe(false);
  });

  it('ofrece terminal sugerida por transporte sin imponerla a la redacción cargada', () => {
    const ferry = city('Naxos', 1, { connection: { ...newConnection(), mode: 'Ferry', origin: 'Puerto de Pireo', destination: 'Puerto de Naxos' } });
    expect(buildTimeline(tripWith([ferry, city('Santorini', 1)])).days[1].details.join(' ')).toContain('desde Puerto de Pireo');
  });

  it('aplica desayuno después de cada noche, también en la salida y nunca en llegada', () => {
    const result = buildTimeline(tripWith([city('Roma', 2, { meal: 'Desayuno' })]));
    expect(result.days[0].details.join(' ')).not.toContain('Desayuno');
    expect(result.days[1].details.join(' ')).toContain('Desayuno incluido');
    expect(result.days[1].details.join(' ')).toContain('Alojamiento en Hotel Roma');
    expect(result.days[2].details.join(' ')).toContain('Desayuno incluido');
    expect(result.days.flatMap(day => day.details).join(' ')).not.toContain('Desayuno (desayuno)');
  });

  it.each(['Solo alojamiento', 'Media pensión', 'Pensión completa', 'All inclusive'] as const)('no inventa comidas específicas para régimen %s', meal => {
    const lines = buildTimeline(tripWith([city('Roma', 1, { meal })])).days.flatMap(day => day.details).join(' ');
    expect(lines).not.toContain('Desayuno incluido');
    expect(lines).not.toContain('(desayuno)');
  });

  it('asigna excursión de llegada, días intermedios y salida, con múltiples servicios', () => {
    const c = city('Roma', 3, { excursions: [
      { id: 'arrival', name: 'Paseo de bienvenida', description: '', stayDay: 1, time: '' },
      { id: 'middle-a', name: 'Coliseo', description: 'Visita guiada', stayDay: 2, time: '10:00' },
      { id: 'middle-b', name: 'Foro', description: '', stayDay: 2, time: '' },
      { id: 'departure', name: 'Mercado', description: '', stayDay: 4, time: '' },
    ] });
    const result = buildTimeline(tripWith([c]));
    expect(result.days[0].details.join(' ')).toContain('Paseo de bienvenida');
    expect(result.days[1].details.join(' ')).toContain('Coliseo — Visita guiada');
    expect(result.days[1].details.join(' ')).toContain('Foro');
    expect(result.days[3].details.join(' ')).toContain('Mercado');
  });

  it('advierte una excursión fuera de la estancia sin eliminar ni reasignar su ID', () => {
    const excursion = { id: 'keep-me', name: 'Museo', description: '', stayDay: 5, time: '' };
    const result = buildTimeline(tripWith([city('Roma', 2, { excursions: [excursion] })]));
    expect(result.issues.some(issue => issue.code === 'excursion-outside-stay' && issue.entityId === 'keep-me')).toBe(true);
    expect(result.days.flatMap(day => day.details).join(' ')).not.toContain('Museo');
  });

  it('conserva excursiones tras reordenar ciudades e identifica conexión sin medio', () => {
    const moved = tripWith([city('Venecia', 2), city('Roma', 1, { excursions: [{ id: 'stable', name: 'Museos', description: '', stayDay: 1, time: '' }] })]);
    const result = buildTimeline(moved);
    expect(moved.cities[1].excursions[0].id).toBe('stable');
    expect(result.issues.some(issue => issue.code === 'missing-connection-mode')).toBe(true);
  });

  it('produce advertencias claras para campos incompletos y fechas inválidas', () => {
    const result = buildTimeline({ ...tripWith([city('', -2)]), startDate: '2027-02-30', outboundIncluded: true, outbound: [newLeg()] });
    expect(result.issues.map(issue => issue.code)).toEqual(expect.arrayContaining(['invalid-start-date', 'missing-city-name', 'invalid-nights', 'outbound-dates-missing']));
  });

  it('advierte fecha de regreso incompatible sin cambiar la fecha ingresada', () => {
    const result = buildTimeline({ ...tripWith([city('Madrid', 3)]), returnIncluded: true, inbound: [flight('Madrid', 'Buenos Aires', '2027-05-12', '2027-05-13')] });
    expect(result.issues.some(issue => issue.code === 'return-before-stay-ends')).toBe(true);
    expect(result.days.some(day => day.date === '2027-05-12' && day.details.some(line => line.includes('Salida internacional de regreso')))).toBe(true);
  });
});

describe('presentaciones sincronizadas y texto manual', () => {
  it('presenta una introducción una sola vez al volver a una ciudad y la limita al texto detallado', () => {
    const roma = city('Roma', 1, { destinationId: 'it-roma', intro: 'Roma conserva monumentos antiguos y plazas llenas de vida.' });
    const florencia = city('Florencia', 1, { destinationId: 'it-florencia', intro: 'Florencia destaca por su arte renacentista junto al Arno.' });
    const romaDeNuevo = { ...roma, id: 'roma-regreso' };
    const trip = tripWith([roma, florencia, romaDeNuevo]);
    const timeline = buildTimeline(trip);
    const allDetails = timeline.days.flatMap(day => day.details).join(' ');
    expect(allDetails.match(/Roma conserva monumentos/g)).toHaveLength(1);
    expect(buildDetailedText(trip, timeline)).toContain('Roma conserva monumentos');
    expect(buildReducedText(trip, timeline)).not.toContain('Roma conserva monumentos');
    expect(timeline.stays.map(stay => stay.nights)).toEqual([1, 1, 1]);
  });

  it('genera resumen comercial con noches, fechas, hotel, conexión, precio y agente', () => {
    const trip = { ...dailyRouteTrip(), title: 'Italia clásica', price: '2890', agent: 'Ana' };
    const text = buildReducedText(trip, buildTimeline(trip));
    expect(text).toContain('ROMA — 3 noches');
    expect(text).toContain('11 de mayo al 14 de mayo de 2027');
    expect(text).toContain('Hotel Roma');
    expect(text).toContain('tren');
    expect(text).toContain('USD 2890');
    expect(text).toContain('Cotizado por: Ana');
    expect(text).not.toContain('undefined');
    expect(text).not.toContain('null');
  });

  it('genera texto detallado y conserva numeración, fecha y orden de ciudades', () => {
    const trip = dailyRouteTrip();
    const timeline = buildTimeline(trip);
    const text = buildDetailedText(trip, timeline);
    expect(text).toContain('DÍA 1 — 10 DE MAYO DE 2027\nBUENOS AIRES');
    expect(text).toContain('DÍA 5 — 14 DE MAYO DE 2027\nROMA / FLORENCIA');
    expect(text).toContain('DÍA 10 — 19 DE MAYO DE 2027\nBUENOS AIRES');
    expect(text.match(/DÍA /g)).toHaveLength(10);
  });

  it('no inventa excursiones, precios ni traslados que no estén cargados', () => {
    const text = buildReducedText(tripWith([city('Lisboa', 2)]), buildTimeline(tripWith([city('Lisboa', 2)])));
    expect(text).not.toContain('Excursión');
    expect(text).not.toContain('Traslado');
    expect(text).not.toContain('Precio');
  });

  it('marca narración desactualizada por cambios relevantes y preserva la edición manual', () => {
    const trip = tripWith([city('Roma', 2)]);
    const before = buildTimeline(trip);
    const day = before.days[1];
    const manual = { [day.id]: { text: 'Texto editado por agente.', fingerprint: dayFingerprint(trip, day) } };
    const editedTrip = { ...trip, cities: [{ ...trip.cities[0], hotel: 'Hotel nuevo' }] };
    const after = buildTimeline(editedTrip);
    expect(dayFingerprint(editedTrip, after.days[1])).not.toBe(manual[day.id].fingerprint);
    expect(buildDetailedText(editedTrip, after, manual, true)).toContain('Texto editado por agente.');
    expect(buildDetailedText(editedTrip, after, manual, false)).not.toContain('Texto editado por agente.');
    expect(manual[day.id].text).toBe('Texto editado por agente.');
  });

  it('mantiene los textos manuales aunque cambie la fecha y el identificador cronológico', () => {
    const trip = tripWith([city('Roma', 1)]);
    const day = buildTimeline(trip).days[0];
    const manual = { [day.id]: { text: 'Conservar mi redacción', fingerprint: dayFingerprint(trip, day) } };
    const changed = { ...trip, startDate: '2027-06-01' };
    expect(manual[day.id].text).toBe('Conservar mi redacción');
    expect(buildDetailedText(changed, buildTimeline(changed), manual)).not.toContain('Conservar mi redacción');
  });
});

describe('caso integral de 10 noches: circuito ferroviario europeo', () => {
  const names = ['Milán', 'Como', 'Tirano', 'St. Moritz', 'Interlaken', 'Lucerna'];
  const nights = [2, 2, 1, 1, 2, 2];
  const cities = names.map((name, index) => city(name, nights[index], {
    hotel: `Hotel de prueba ${name}`,
    meal: index % 2 ? 'Solo alojamiento' : 'Desayuno',
    arrival: { included: index === 0, from: 'Estación', to: 'Hotel' },
    departure: { included: index === 5, from: 'Hotel', to: 'Estación' },
    excursions: index === 1 ? [{ id: 'como-tour', name: 'Paseo de prueba', description: 'Actividad ficticia', stayDay: 2, time: '' }] : [],
    connection: index < names.length - 1 ? { ...newConnection(), mode: 'Tren', company: index === 2 ? 'Bernina Express (servicio de prueba)' : 'Ferrocarril de prueba', origin: name, destination: names[index + 1] } : undefined,
  }));

  it('abarca 11 fechas de calendario, 10 noches, seis hoteles y cero jornadas duplicadas', () => {
    const result = buildTimeline(tripWith(cities, '2027-06-01'));
    expect(result.hotelNights).toBe(10);
    expect(result.days).toHaveLength(11);
    expect(result.days.map(day => day.date)).toEqual(Array.from({ length: 11 }, (_, index) => addDays('2027-06-01', index)));
    expect(new Set(result.days.map(day => day.date)).size).toBe(11);
    expect(result.stays.map(stay => stay.nights)).toEqual(nights);
    expect(result.days.filter(day => day.hotelNightCityIds.length).length).toBe(10);
  });

  it('coloca Bernina Express al salir de Tirano y llega a St. Moritz el mismo día', () => {
    const result = buildTimeline(tripWith(cities, '2027-06-01'));
    const departureDay = result.days.find(day => day.date === '2027-06-06');
    expect(departureDay?.label).toBe('Tirano / St. Moritz');
    expect(departureDay?.details.join(' ')).toContain('Bernina Express');
    expect(result.stays[2]).toMatchObject({ arrivalDate: '2027-06-05', departureDate: '2027-06-06' });
    expect(result.stays[3]).toMatchObject({ arrivalDate: '2027-06-06', departureDate: '2027-06-07' });
  });

  it('coloca traslados únicamente en la ciudad donde fueron seleccionados', () => {
    const result = buildTimeline(tripWith(cities, '2027-06-01'));
    expect(result.days[0].details.join(' ')).toContain('Traslado desde Estación hasta Hotel');
    expect(result.days.at(-1)?.details.join(' ')).toContain('Traslado desde Hotel hasta Estación');
    expect(result.days.slice(1, -2).flatMap(day => day.details).some(line => line.startsWith('Traslado'))).toBe(false);
  });

  it('presenta el mismo total de noches y paradas en resumen y detalle', () => {
    const trip = tripWith(cities, '2027-06-01');
    const result = buildTimeline(trip);
    const reduced = buildReducedText(trip, result);
    const detailed = buildDetailedText(trip, result);
    expect(reduced.match(/— \d noches?/g)).toHaveLength(6);
    expect(reduced).toContain('Bernina Express (servicio de prueba)');
    expect(detailed.match(/DÍA /g)).toHaveLength(11);
    expect(detailed).toContain('Bernina Express (servicio de prueba)');
    expect(result.hotelNights).toBe(10);
  });
});
