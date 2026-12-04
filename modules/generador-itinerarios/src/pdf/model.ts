import type { City, DestinationPhoto, Trip } from '../domain';
import { buildReducedText, dayFingerprint } from '../engine/timeline';
import type { DayEntry, DayOverride, Timeline } from '../engine/timeline';
import { formatDate } from '../engine/date-only';

export type PdfStyle = 'classic' | 'catalog' | 'premium';
export type PdfDay = { number: number; date: string; label: string; details: string[]; introductions: Array<{ cityName: string; text: string; photo?: DestinationPhoto }>; cityNames: string[] };
export type PdfInclusion = { icon: string; category: string; detail: string; items: string[] };
export type PdfStay = { name: string; country: string; arrival: string; departure: string; nights: number; hotel: string; category: string; meal: string; introduction: string; arrivalTransfer?: string; departureTransfer?: string; excursions: string[]; connection?: string; photos: DestinationPhoto[] };
export type PdfCredit = { id: string; title: string; author: string; license: string; licenseVersion: string; licenseUrl: string; sourceUrl: string; attribution: string; modified: boolean; additionalRightsWarning?: string; kind: 'photo' | 'wikipedia' };
export type ItineraryPdfModel = {
  title: string; agency: string; agent: string; contact: string; logo?: string;
  startDate: string; endDate: string; daysCount: number; hotelNights: number; transitNights: number;
  destinationNames: string[]; stays: PdfStay[]; days: PdfDay[];
  inclusions: PdfInclusion[]; coverPhoto?: DestinationPhoto;
  reducedRoute: string[]; price: string; currency: Trip['currency']; basis: Trip['basis']; notes: string;
  credits: PdfCredit[];
};

const clean = (value: string | undefined) => (value ?? '').trim();
const cleanCityName = (city: City) => clean(city.name) || 'Destino';
const nameKey = (city: City) => city.destinationId || `${clean(city.name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es')} ${clean(city.country).toLocaleLowerCase('es')}`;
const transfer = (value: City['arrival']) => [clean(value.from), clean(value.to)].filter(Boolean).join(' – ');

function effectiveDayText(trip: Trip, day: DayEntry, overrides: Record<string, DayOverride>, preserveStale: Record<string, boolean>): string[] {
  const override = overrides[day.id];
  const hasValidOverride = override && (override.fingerprint === dayFingerprint(trip, day) || preserveStale[day.id]);
  const text = hasValidOverride ? override.text.trim() : day.details.join(' ').trim();
  return text ? [text] : [];
}

function toPdfDay(trip: Trip, day: DayEntry, overrides: Record<string, DayOverride>, preserveStale: Record<string, boolean>, arrivalInfo: Map<string, { arrivalDate: string; photo?: DestinationPhoto; first: boolean }>): PdfDay {
  const cities = day.cityIds.map(id => trip.cities.find(city => city.id === id)).filter((city): city is City => Boolean(city));
  const details = effectiveDayText(trip, day, overrides, preserveStale);
  const introductions: PdfDay['introductions'] = [];
  for (const city of cities) {
    const intro = clean(city.intro);
    const info = arrivalInfo.get(city.id);
    if (!info?.first || info.arrivalDate !== day.date) continue;
    const introAppearsInDetails = intro && details.some(line => line.includes(intro));
    if (introAppearsInDetails) {
      introductions.push({ cityName: cleanCityName(city), text: intro, ...(info.photo ? { photo: info.photo } : {}) });
      for (let index = 0; index < details.length; index += 1) details[index] = details[index].replace(intro, '').replace(/\s{2,}/g, ' ').trim();
    } else if (info.photo) introductions.push({ cityName: cleanCityName(city), text: '', photo: info.photo });
  }
  return {
    number: day.number,
    date: day.date,
    label: clean(day.label) || 'Jornada de viaje',
    details: details.filter(Boolean), introductions,
    cityNames: [...new Set(cities.map(cleanCityName))],
  };
}

function collectCredits(days: PdfDay[], trip: Trip): PdfCredit[] {
  const credits: PdfCredit[] = [];
  const seen = new Set<string>();
  // Photo licensing metadata remains attached to each DestinationPhoto in stays.
  // Only text attributions belong in this document-level collection.
  const includedTexts = days.flatMap(day => [...day.details, ...day.introductions.map(intro => intro.text)]).join(' ');
  for (const city of trip.cities) {
    const attribution = city.introAttribution;
    if (!attribution || !clean(city.intro) || !includedTexts.includes(clean(city.intro))) continue;
    const key = `wiki:${attribution.revisionId ?? attribution.articleUrl}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const originalText = clean(city.introSourceText);
    const modified = Boolean(originalText && originalText !== clean(city.intro));
    credits.push({ id: key, title: attribution.title, author: 'Colaboradores de Wikipedia', license: attribution.license, licenseVersion: '', licenseUrl: attribution.licenseUrl, sourceUrl: attribution.articleUrl, attribution: modified ? 'Texto modificado o adaptado por la agencia.' : 'Texto del artículo reproducido sin modificaciones.', modified, kind: 'wikipedia' });
  }
  return credits;
}

function buildInclusions(stays: PdfStay[], reducedRoute: string[]): PdfInclusion[] {
  const rows: PdfInclusion[] = [];
  const add = (icon: string, category: string, values: string[]) => {
    const items = [...new Set(values.map(value => value.trim()).filter(Boolean))];
    if (items.length) rows.push({ icon, category, detail: items.join(' · '), items });
  };
  add('plane', 'VUELOS INTERNACIONALES', reducedRoute.filter(line => /^Vuelos internacionales/i.test(line)));
  add('plane', 'VUELOS INTERNOS', stays.flatMap(stay => stay.connection && /avión|aéreo/i.test(stay.connection) ? [stay.connection] : []));
  add('bed', 'ALOJAMIENTO', stays.filter(stay => stay.nights > 0).map(stay => `${stay.name}: ${stay.nights} ${stay.nights === 1 ? 'noche' : 'noches'}${stay.hotel ? ` en ${stay.hotel}${stay.category ? ` (${stay.category})` : ''}` : ''}`));
  add('meal', 'RÉGIMEN DE COMIDAS', stays.filter(stay => stay.meal && stay.meal !== 'Solo alojamiento').map(stay => `${stay.name}: ${stay.meal.toLocaleLowerCase('es')}`));
  add('car', 'TRASLADOS', stays.flatMap(stay => [stay.arrivalTransfer ? `${stay.name}: llegada, ${stay.arrivalTransfer}` : '', stay.departureTransfer ? `${stay.name}: salida, ${stay.departureTransfer}` : '']));
  add('trip', 'EXCURSIONES', stays.flatMap(stay => stay.excursions.map(item => `${stay.name}: ${item}`)));
  for (const [icon, category, pattern] of [['rail', 'TRENES', /tren|rail|ferrocarril/i], ['bus', 'AUTOBUSES', /bus|autob[uú]s|coach/i], ['ferry', 'FERRIS', /ferry|ferris|barco|mar[ií]timo/i]] as const) {
    add(icon, category, stays.flatMap(stay => stay.connection && pattern.test(stay.connection) ? [stay.connection] : []));
  }
  add('trip', 'OTRAS CONEXIONES', stays.flatMap(stay => stay.connection && !/no incluida/i.test(stay.connection) && !/tren|rail|ferrocarril|bus|autob[uú]s|coach|ferry|barco|mar[ií]timo|avión|aéreo/i.test(stay.connection) ? [stay.connection] : []));
  return rows;
}

export function buildItineraryPdfModel(trip: Trip, timeline: Timeline, overrides: Record<string, DayOverride> = {}, preserveStale: Record<string, boolean> = {}, selectedCover?: DestinationPhoto): ItineraryPdfModel {
  const seenDestinations = new Set<string>();
  const stays = trip.cities.map((city, index): PdfStay => {
    const key = nameKey(city);
    const firstVisit = !seenDestinations.has(key);
    seenDestinations.add(key);
    const stay = timeline.stays[index];
    const nextCity = trip.cities[index + 1];
    const isIncludedTransfer = (part: 'arrival' | 'departure') => part === 'arrival' ? city.arrival.included : city.departure.included;
    const item: PdfStay = {
      name: cleanCityName(city), country: clean(city.country),
      arrival: clean(stay?.arrivalDate) ? formatDate(stay.arrivalDate, { day: 'numeric', month: 'long', year: 'numeric' }) : '',
      departure: clean(stay?.departureDate) ? formatDate(stay.departureDate, { day: 'numeric', month: 'long', year: 'numeric' }) : '',
      nights: Number.isFinite(city.nights) ? Math.max(0, Math.floor(city.nights)) : 0,
      hotel: clean(city.hotel), category: clean(city.category), meal: city.meal,
      introduction: firstVisit ? clean(city.intro) : '',
      excursions: city.excursions.filter(excursion => clean(excursion.name)).map(excursion => `${clean(excursion.name)}${clean(excursion.description) ? ` — ${clean(excursion.description)}` : ''}${clean(excursion.time) ? ` · ${clean(excursion.time)}` : ''}`),
      photos: firstVisit ? (city.destinationPhotos ?? []).slice(0, 3) : [],
    };
    if (isIncludedTransfer('arrival')) item.arrivalTransfer = transfer(city.arrival);
    if (isIncludedTransfer('departure')) item.departureTransfer = transfer(city.departure);
    if (nextCity && city.connection?.mode) {
      if (city.connection.mode === 'Por cuenta del pasajero') {
        item.connection = `Conexión a cargo del pasajero (no incluida) hacia ${cleanCityName(nextCity)}`;
      } else {
        const origin = clean(city.connection.origin);
        const destination = clean(city.connection.destination) || cleanCityName(nextCity);
        const route = origin ? `${origin} – ${destination}` : destination;
        const service = [clean(city.connection.company), clean(city.connection.serviceNumber)].filter(Boolean).join(' ');
        item.connection = [city.connection.mode, service, route].filter(Boolean).join(' · ');
      }
    }
    return item;
  });
  const firstCityIds = new Set<string>();
  const arrivalInfo = new Map<string, { arrivalDate: string; photo?: DestinationPhoto; first: boolean }>();
  trip.cities.forEach((city, index) => {
    const key = nameKey(city); const first = !firstCityIds.has(key); firstCityIds.add(key);
    arrivalInfo.set(city.id, { arrivalDate: timeline.stays[index]?.arrivalDate ?? '', photo: first ? city.destinationPhotos?.[0] : undefined, first });
  });
  const days = timeline.days.map(day => toPdfDay(trip, day, overrides, preserveStale, arrivalInfo));
  const credits = collectCredits(days, trip);
  const allPhotos = trip.cities.flatMap(city => city.destinationPhotos ?? []);
  const coverPhoto = selectedCover?.dataUrl ? selectedCover : allPhotos.find(photo => photo.dataUrl);
  const reducedRoute = buildReducedText(trip, timeline).split('\n').filter(Boolean);
  return {
    title: clean(trip.title) || 'Itinerario de viaje', agency: clean(trip.agency), agent: clean(trip.agent), contact: clean(trip.contact), logo: clean(trip.logo) || undefined,
    startDate: timeline.startDate ? formatDate(timeline.startDate, { day: 'numeric', month: 'long', year: 'numeric' }) : '',
    endDate: timeline.endDate ? formatDate(timeline.endDate, { day: 'numeric', month: 'long', year: 'numeric' }) : '',
    daysCount: timeline.days.length, hotelNights: timeline.hotelNights, transitNights: timeline.transitNights,
    destinationNames: [...new Set(stays.map(stay => stay.name))], stays, days, inclusions: buildInclusions(stays, reducedRoute), coverPhoto,
    reducedRoute,
    price: clean(trip.price), currency: trip.currency, basis: trip.basis, notes: clean(trip.notes), credits,
  };
}

export function makePdfFileName(title: string, style: PdfStyle): string {
  const styleSuffix: Record<PdfStyle, string> = { classic: 'Clasico', catalog: 'Turistico', premium: 'Premium' };
  const safeTitle = title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'Itinerario';
  return `${safeTitle}-${styleSuffix[style]}.pdf`;
}
