import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { initialTrip, newCity, newConnection } from '../domain';
import { buildTimeline, dayFingerprint } from '../engine/timeline';
import type { DestinationPhoto, Trip } from '../domain';
import { buildItineraryPdfModel, makePdfFileName } from './model';
import { makePdfDocument } from './document';
import { generateItineraryPdf } from './generate';
import type { PdfStyle } from './model';

const localPhoto = (id: string, width = 1600, height = 1000): DestinationPhoto => ({
  id, source: 'local', title: `${id}.jpg`, author: 'Prueba', license: 'Derechos confirmados', licenseVersion: '', licenseUrl: '', pageUrl: '', attribution: id,
  modified: true, rightsConfirmed: true, mime: 'image/png', width, height, dataUrl: `data:image/png;base64,${readFileSync(new URL('../assets/hero.png', import.meta.url)).toString('base64')}`,
});

function tripFixture(): Trip {
  const trip = initialTrip();
  trip.title = 'Italia clásica';
  trip.agency = 'Horizonte Viajes';
  trip.agent = 'Ana Pérez';
  trip.contact = 'ventas@example.test';
  trip.startDate = '2027-05-01';
  trip.price = '1.250,00';
  trip.currency = 'EUR';
  trip.basis = 'Doble';
  const intro = 'Roma combina plazas monumentales, ruinas antiguas y barrios llenos de vida. Sus fuentes, iglesias y cafés forman parte de una experiencia urbana ligada a la historia y a la gastronomía italiana.';
  const roma = { ...newCity(), id: 'roma-1', name: 'Roma', country: 'Italia', destinationId: 'it-roma', nights: 1, intro, introSourceId: 'it-roma', introSourceText: intro, hotel: 'Hotel Roma', meal: 'Desayuno' as const, destinationPhotos: [localPhoto('a')] };
  const florencia = { ...newCity(), id: 'firenze-1', name: 'Florencia', country: 'Italia', destinationId: 'it-florencia', nights: 1, intro: 'Florencia destaca por su arte renacentista.' };
  const romaAgain = { ...roma, id: 'roma-2', nights: 1, destinationPhotos: [localPhoto('b')] };
  trip.cities = [roma, florencia, romaAgain];
  return trip;
}

function flattened(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(flattened).join(' ');
  if (value && typeof value === 'object') return Object.values(value).map(flattened).join(' ');
  return '';
}

describe('Etapa 4: modelo y documentos PDF', () => {
  it('mantiene A4 vertical para los tres diseños', () => {
    const trip = tripFixture(); const timeline = buildTimeline(trip); const model = buildItineraryPdfModel(trip, timeline);
    for (const style of ['classic', 'catalog', 'premium'] as PdfStyle[]) {
      const document = makePdfDocument(model, style);
      expect(document.pageSize).toBe('A4');
      expect(document.pageOrientation).toBe('portrait');
      expect(document.pageMargins).toHaveLength(4);
    }
  });

  it('comparte exactamente el mismo modelo de contenido entre estilos', () => {
    const trip = tripFixture(); const model = buildItineraryPdfModel(trip, buildTimeline(trip));
    expect(model.stays.map(stay => [stay.name, stay.nights, stay.hotel, stay.photos.map(photo => photo.id)])).toEqual([
      ['Roma', 1, 'Hotel Roma', ['a']], ['Florencia', 1, '', []], ['Roma', 1, 'Hotel Roma', []],
    ]);
    const docs = (['classic', 'catalog', 'premium'] as PdfStyle[]).map(style => flattened(makePdfDocument(model, style).content));
    for (const text of docs) {
      expect(text).toContain('Hotel Roma');
      expect(text).toContain('Florencia');
      expect(text).toContain('Italia clásica');
      expect(text).toContain('EUR 1.250,00');
    }
  });

  it('presenta introducciones una sola vez y convierte las fechas ISO a español', () => {
    const trip = tripFixture();
    const model = buildItineraryPdfModel(trip, buildTimeline(trip));
    const intro = trip.cities[0].intro;
    for (const style of ['classic', 'catalog', 'premium'] as PdfStyle[]) {
      const text = flattened(makePdfDocument(model, style));
      expect(text.split(intro).length - 1).toBe(1);
      expect(text).toContain('1 de mayo de 2027');
      expect(text).not.toContain('2027-05-01');
    }
  });

  it('adapta galerías de cero, una, dos o tres imágenes y no repite la ciudad', () => {
    const trip = tripFixture();
    const timeline = buildTimeline(trip);
    const noPhotos = buildItineraryPdfModel(trip, timeline);
    expect(noPhotos.stays[1].photos).toEqual([]);
    expect(noPhotos.stays[2].photos).toEqual([]);
    trip.cities[0].destinationPhotos = [localPhoto('one')];
    expect(buildItineraryPdfModel(trip, timeline).stays[0].photos).toHaveLength(1);
    trip.cities[0].destinationPhotos = [localPhoto('one'), localPhoto('two', 800, 1400)];
    expect(buildItineraryPdfModel(trip, timeline).stays[0].photos).toHaveLength(2);
    trip.cities[0].destinationPhotos.push(localPhoto('three'));
    expect(buildItineraryPdfModel(trip, timeline).stays[0].photos).toHaveLength(3);
    expect(buildItineraryPdfModel(trip, timeline).stays[2].photos).toEqual([]);
  });

  it('usa portada y una sola foto por destino en el primer día', () => {
    const trip = tripFixture();
    trip.cities[0].destinationPhotos = [localPhoto('cover'), localPhoto('detail-a'), localPhoto('detail-b')];
    const model = buildItineraryPdfModel(trip, buildTimeline(trip), {}, {}, trip.cities[0].destinationPhotos[1]);
    expect(model.coverPhoto?.id).toBe('detail-a');
    const countImages = (value: unknown): number => {
      if (Array.isArray(value)) return value.reduce((sum, item) => sum + countImages(item), 0);
      if (!value || typeof value !== 'object') return 0;
      return Object.entries(value).reduce((sum, [key, item]) => sum + (key === 'image' ? 1 : countImages(item)), 0);
    };
    for (const style of ['classic', 'catalog', 'premium'] as PdfStyle[]) {
      expect(countImages(makePdfDocument(model, style).content)).toBe(2);
    }
  });

  it('incluye logo cuando está disponible y omite imágenes vacías si no hay logo', () => {
    const trip = tripFixture(); const timeline = buildTimeline(trip);
    trip.logo = 'data:image/png;base64,iVBORw0KGgo=';
    const withLogo = makePdfDocument(buildItineraryPdfModel(trip, timeline), 'catalog');
    expect(flattened(withLogo.content)).toContain('data:image/png;base64');
    trip.logo = '';
    const withoutLogo = makePdfDocument(buildItineraryPdfModel(trip, timeline), 'catalog');
    expect(flattened(withoutLogo.content)).not.toContain('iVBORw0KGgo=');
  });

  it('muestra solo precio informado y distingue la base existente', () => {
    const trip = tripFixture(); const timeline = buildTimeline(trip);
    const model = buildItineraryPdfModel(trip, timeline);
    expect(flattened(makePdfDocument(model, 'classic').content)).toContain('Doble');
    trip.price = '';
    expect(flattened(makePdfDocument(buildItineraryPdfModel(trip, timeline), 'classic').content)).not.toContain('PRECIO POR PERSONA');
  });

  it('conserva introducciones editadas y atribuciones de Wikipedia', () => {
    const trip = tripFixture();
    const edited = 'Redacción personalizada para este recorrido.';
    trip.cities[0].intro = edited;
    trip.cities[0].introSourceText = 'Descripción turística original de Wikipedia.';
    trip.cities[0].introAttribution = { provider: 'Wikipedia', title: 'Roma', articleUrl: 'https://es.wikipedia.org/wiki/Roma', revisionId: 123, license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/', retrievedAt: '2026-01-01T00:00:00Z' };
    const timeline = buildTimeline(trip);
    const model = buildItineraryPdfModel(trip, timeline);
    expect(model.days[0].introductions[0].text).toBe(edited);
    expect(model.credits.some(credit => credit.kind === 'wikipedia' && credit.sourceUrl === 'https://es.wikipedia.org/wiki/Roma')).toBe(true);
    expect(flattened(makePdfDocument(model, 'catalog'))).toContain('Artículo original');
    expect(flattened(makePdfDocument(model, 'catalog'))).toContain('Créditos y fuentes');
    expect(flattened(makePdfDocument(model, 'catalog'))).not.toContain('CRÉDITOS Y ATRIBUCIONES');
  });

  it('presenta las atribuciones fotográficas obligatorias al final y mantiene los metadatos', () => {
    const trip = tripFixture();
    const commons = (overrides: Partial<DestinationPhoto> = {}): DestinationPhoto => ({
      ...localPhoto('Archivo_tecnico.jpg'), source: 'commons', title: 'Vista_de_Roma.jpg', author: 'Autora',
      license: 'CC BY-SA 4.0', licenseVersion: '4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/', pageUrl: 'https://commons.wikimedia.org/wiki/File:Vista_de_Roma.jpg',
      attribution: 'metadatos internos completos', modified: true, ...overrides,
    });
    trip.cities[0].destinationPhotos = [
      commons(),
      commons({ id: 'cc0', title: 'Libre.jpg', license: 'CC0 1.0', licenseVersion: '1.0', licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/', author: '' }),
      localPhoto('propia'),
    ];
    const model = buildItineraryPdfModel(trip, buildTimeline(trip));
    expect(model.stays[0].photos[0].attribution).toBe('metadatos internos completos');
    expect(model.credits.some(credit => credit.kind === 'photo')).toBe(false);
    for (const style of ['classic', 'catalog', 'premium'] as PdfStyle[]) {
      const doc = makePdfDocument(model, style);
      const content = doc.content as unknown as Array<Record<string, unknown>>;
      const text = flattened(content);
      expect(text).toContain('Vista de Roma');
      expect(text).toContain('CC BY-SA 4.0');
      expect(text).not.toContain('CC BY-SA 4.0 4.0');
      expect(text).not.toContain('Libre');
      expect(text).not.toContain('propia.jpg');
      expect(text).not.toContain('CRÉDITOS Y ATRIBUCIONES');
      expect(text).not.toContain('↗');
      const credits = content.slice(content.findIndex(node => flattened(node).includes('Créditos y fuentes')));
      expect(credits.length).toBeGreaterThan(0);
      expect(JSON.stringify(credits)).toContain('https://commons.wikimedia.org/wiki/File:Vista_de_Roma.jpg');
      expect(JSON.stringify(credits)).toContain('https://creativecommons.org/licenses/by-sa/4.0/');
      expect(flattened(credits)).toContain('Fotografía de portada, Roma · día 1:');
      const imageNodes = content.filter(node => JSON.stringify(node).includes('"image"'));
      expect(imageNodes.every(node => !flattened(node).includes('Vista de Roma'))).toBe(true);
    }
  });

  it('permite que las atribuciones finales fluyan sin empujar un bloque indivisible', () => {
    const trip = tripFixture();
    trip.cities[0].destinationPhotos = [{
      ...localPhoto('commons-photo'), source: 'commons', title: 'Roma.jpg', author: 'Autora', license: 'CC BY 4.0', licenseVersion: '4.0',
      licenseUrl: 'https://creativecommons.org/licenses/by/4.0/', pageUrl: 'https://commons.wikimedia.org/wiki/File:Roma.jpg',
    }];
    const content = makePdfDocument(buildItineraryPdfModel(trip, buildTimeline(trip)), 'catalog').content as unknown as Array<Record<string, unknown>>;
    const creditLines = content.filter(node => flattened(node).includes('Créditos y fuentes') || flattened(node).includes('Fotografía de portada'));
    expect(creditLines.every(node => node.unbreakable !== true)).toBe(true);
  });

  it('incluye vuelos del resumen en los extremos del recorrido', () => {
    const trip = tripFixture();
    trip.outboundIncluded = true;
    trip.outbound = [{ id: 'out', fromCity: 'Buenos Aires', fromAirport: 'EZE', toCity: 'Roma', toAirport: 'FCO', dateOut: '2027-04-30', timeOut: '', dateIn: '2027-05-01', timeIn: '', airline: '', number: '', }];
    trip.returnIncluded = true;
    trip.inbound = [{ id: 'back', fromCity: 'Roma', fromAirport: 'FCO', toCity: 'Buenos Aires', toAirport: 'EZE', dateOut: '2027-05-04', timeOut: '', dateIn: '2027-05-05', timeIn: '', airline: '', number: '', }];
    const model = buildItineraryPdfModel(trip, buildTimeline(trip));
    const text = flattened(makePdfDocument(model, 'classic').content);
    expect(text).toContain('Vuelos internacionales de ida');
    expect(text).toContain('Vuelos internacionales de regreso');
  });

  it('agrupa los servicios contratados una sola vez y omite conexiones no incluidas', () => {
    const trip = tripFixture();
    trip.cities[0].arrival.included = true;
    trip.cities[0].excursions = [{ id: 'prado', name: 'Museo del Prado', description: '', stayDay: 1, time: '' }];
    trip.cities[0].connection = { ...newConnection(), mode: 'Tren', origin: 'Madrid', destination: 'Barcelona' };
    const model = buildItineraryPdfModel(trip, buildTimeline(trip));
    expect(model.inclusions.map(row => row.category)).toEqual(expect.arrayContaining(['ALOJAMIENTO', 'RÉGIMEN DE COMIDAS', 'TRASLADOS', 'EXCURSIONES', 'TRENES']));
    expect(model.inclusions.find(row => row.category === 'ALOJAMIENTO')?.detail).toContain('Roma: 1 noche en Hotel Roma');
    expect(model.inclusions.find(row => row.category === 'TRENES')?.items).toContain('Tren · Madrid – Barcelona');
    const connectionOnly = { ...trip.cities[0], connection: { ...newConnection(), mode: 'Por cuenta del pasajero' as const } };
    const notIncluded = buildItineraryPdfModel({ ...trip, cities: [connectionOnly, trip.cities[1], trip.cities[2]] }, buildTimeline({ ...trip, cities: [connectionOnly, trip.cities[1], trip.cities[2]] }));
    expect(notIncluded.inclusions.some(row => /no incluido/i.test(row.detail))).toBe(false);
  });

  it('mantiene juntos los encabezados diarios y conserva el orden general del PDF', () => {
    const trip = tripFixture();
    const model = buildItineraryPdfModel(trip, buildTimeline(trip));
    for (const style of ['classic', 'catalog', 'premium'] as PdfStyle[]) {
      const content = makePdfDocument(model, style).content as unknown as Array<Record<string, unknown>>;
      const dailyBlocks = content.filter(node => node.headlineLevel === 2);
      expect(dailyBlocks).toHaveLength(model.days.length);
      expect(dailyBlocks.every(node => node.unbreakable === true)).toBe(true);
      const text = content.map(flattened);
      expect(text.indexOf('El viaje incluye')).toBeLessThan(text.findIndex(value => value.includes('Itinerario día por día')));
      expect(text.findIndex(value => value.includes('Precio del viaje'))).toBeGreaterThan(text.findIndex(value => value.includes('DÍA 03')));
    }
  });

  it('muestra la introducción y la foto únicamente en la primera jornada de llegada', () => {
    const trip = tripFixture();
    const model = buildItineraryPdfModel(trip, buildTimeline(trip));
    expect(model.days[0].introductions[0]).toMatchObject({ cityName: 'Roma', text: trip.cities[0].intro, photo: { id: 'a' } });
    expect(model.days.filter(day => day.introductions.some(intro => intro.cityName === 'Roma'))).toHaveLength(1);
    for (const style of ['classic', 'catalog', 'premium'] as PdfStyle[]) {
      const text = flattened(makePdfDocument(model, style));
      expect(text).toContain('El viaje incluye');
      expect(text).toContain('Itinerario día por día');
      expect(text).not.toContain('Siguiente conexión');
    }
  });

  it('mantiene cada servicio cronológico en el día correspondiente', () => {
    const trip = tripFixture();
    trip.cities[0].connection = { mode: 'Tren', company: 'Trenitalia', serviceNumber: 'FR 123', origin: 'Roma Termini', destination: 'Florencia Santa Maria Novella', departureDate: '', departureTime: '', arrivalDate: '', arrivalTime: '', overnight: false, notes: '' };
    const model = buildItineraryPdfModel(trip, buildTimeline(trip));
    const text = flattened(makePdfDocument(model, 'catalog'));
    expect(text).toContain('Salida en tren desde Roma Termini con destino a Florencia Santa Maria Novella');
    expect(text).toContain('FR 123');
  });

  it('respeta redacción diaria personalizada y textos extensos', () => {
    const trip = tripFixture();
    const timeline = buildTimeline(trip);
    const day = timeline.days[0];
    const custom = `${'Descripción propia con información del destino. '.repeat(22)}Fin de la redacción.`;
    const model = buildItineraryPdfModel(trip, timeline, { [day.id]: { text: custom, fingerprint: dayFingerprint(trip, day) } });
    expect(model.days[0].details[0]).toBe(custom);
    const document = makePdfDocument(model, 'premium');
    expect(flattened(document.content)).toContain('Fin de la redacción.');
  });

  it('conserva caracteres europeos y genera nombres de archivo seguros', () => {
    const trip = tripFixture(); trip.title = 'Córdoba · París / 旅';
    const text = flattened(makePdfDocument(buildItineraryPdfModel(trip, buildTimeline(trip)), 'premium'));
    expect(text).toContain('Pérez');
    expect(text).toContain('Córdoba');
    expect(makePdfFileName(trip.title, 'classic')).toBe('Cordoba-Paris-旅-Clasico.pdf');
    expect(makePdfFileName('***', 'premium')).toBe('Itinerario-Premium.pdf');
  });

  it('compone documentos sin realizar consultas externas', () => {
    const trip = tripFixture(); const timeline = buildTimeline(trip); const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    makePdfDocument(buildItineraryPdfModel(trip, timeline), 'catalog');
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('genera PDFs reales de los tres diseños con fuentes e imágenes locales', async () => {
    const model = buildItineraryPdfModel(tripFixture(), buildTimeline(tripFixture()));
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    for (const style of ['classic', 'catalog', 'premium'] as PdfStyle[]) {
      const result = await generateItineraryPdf(model, style);
      expect(result.blob.size).toBeGreaterThan(1_000);
      expect(new Uint8Array(await result.blob.slice(0, 5).arrayBuffer())).toEqual(new TextEncoder().encode('%PDF-'));
      expect(result.fileName.endsWith('.pdf')).toBe(true);
    }
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('genera los tres estilos para 22 días con tres imágenes por destino', async () => {
    const trip = initialTrip();
    trip.title = 'Circuito de 22 días';
    trip.startDate = '2027-05-01';
    trip.cities = Array.from({ length: 22 }, (_, index) => ({
      ...newCity(), id: `stress-${index + 1}`, name: `Destino ${index + 1}`, country: 'País de prueba', nights: 1,
      intro: 'Una presentación turística breve para comprobar el flujo del documento extenso.',
      destinationPhotos: [localPhoto(`stress-${index + 1}-main`), localPhoto(`stress-${index + 1}-detail-a`, 1000, 700), localPhoto(`stress-${index + 1}-detail-b`, 700, 1000)],
    }));
    const model = buildItineraryPdfModel(trip, buildTimeline(trip));
    const results = [];
    for (const style of ['classic', 'catalog', 'premium'] as PdfStyle[]) {
      const started = performance.now();
      const result = await generateItineraryPdf(model, style);
      results.push(result);
      if (process.env.PDF_BENCHMARK === '1') console.info(`PDF_BENCHMARK ${style}: ${Math.round(performance.now() - started)} ms; ${result.size} bytes`);
    }
    expect(results).toHaveLength(3);
    expect(results.every(result => result.blob.size > 10_000)).toBe(true);
  });

  it('incluye el total cronológico del motor y no inventa noches de tránsito como hotel', () => {
    const trip = tripFixture();
    const timeline = buildTimeline(trip);
    timeline.transitNights = 2;
    const model = buildItineraryPdfModel(trip, timeline);
    expect(model.daysCount).toBe(timeline.days.length);
    expect(model.hotelNights).toBe(3);
    expect(model.transitNights).toBe(2);
  });

  it('mantiene las advertencias horarias internas fuera de los tres PDFs comerciales', () => {
    const trip = tripFixture();
    trip.cities[0].nights = 1;
    trip.cities[0].connection = { ...newConnection(), mode: 'Tren', origin: 'Roma Termini', destination: 'Firenze SMN', departureDate: '2027-05-02', departureTime: '10:00', arrivalDate: '2027-05-02', arrivalTime: '11:36' };
    trip.cities[1].excursions = [{ id: 'tour', name: 'Visita guiada', description: '', stayDay: 1, time: '10:00' }];
    const timeline = buildTimeline(trip);
    expect(timeline.issues.some(issue => issue.confidence === 'confirmed')).toBe(true);
    const model = buildItineraryPdfModel(trip, timeline);
    for (const style of ['classic', 'catalog', 'premium'] as PdfStyle[]) {
      expect(flattened(makePdfDocument(model, style).content)).not.toContain('empieza a las 10:00');
    }
  });
});
