import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newCity } from '../domain';
import { clearMediaWikiCache, fetchCommonsJson, fetchWikipediaJson, MediaWikiRequestError, parseRetryAfter } from './mediawikiRequest';
import { searchWikipediaDestinations, fitWikipediaIntroduction } from './wikipedia';
import { buildCommonsSearchQuery, formatCommonsLicenseLabel, searchCommonsPhotos, validateCommonsLicense } from './commons';
import { addDestinationPhoto, removeDestinationPhoto, reorderDestinationPhoto, setPrimaryDestinationPhoto } from './photoSelection';
import { detectImageFormat, validateImageBlob, MAX_LOCAL_PHOTO_BYTES } from './imageProcessing';
import { duplicateCity } from '../itinerary-utils';
import { editIntroduction, introductionNeedsReview, restoreLibraryIntroduction } from '../library/editing';

function response(payload: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' }, ...init });
}
const geoExtract = 'Roma è una ciudad y capital de Italia, situada en la región del Lacio. Su centro histórico reúne monumentos, plazas y fuentes de distintas épocas. El Coliseo, el Foro Romano y el Panteón forman parte de un paisaje urbano excepcional. La vida cotidiana se disfruta en barrios como Trastevere, entre mercados, cafés y trattorias. La gastronomía local incluye pasta, alcachofas y recetas tradicionales. Sus museos, iglesias y jardines ofrecen múltiples perspectivas para conocer la historia y cultura de la ciudad.';

describe('Etapa 3C: servicios y gestión de fotografías', () => {
  beforeEach(() => { clearMediaWikiCache(); vi.stubGlobal('fetch', vi.fn()); });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('parsea Retry-After en segundos o fecha HTTP', () => {
    expect(parseRetryAfter('3', 0)).toBe(3000);
    expect(parseRetryAfter(new Date(5000).toUTCString(), 0)).toBe(5000);
    expect(parseRetryAfter('no valido', 0)).toBeUndefined();
  });

  it('serializa consultas JSON, añade CORS y reusa caché temporal', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async () => response({ query: { ok: true } }));
    const one = await fetchWikipediaJson<{ query: { ok: boolean } }>({ action: 'query', titles: 'Roma' });
    const two = await fetchWikipediaJson<{ query: { ok: boolean } }>({ action: 'query', titles: 'Roma' });
    expect(one).toEqual(two);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain('origin=*');
    expect(url).toContain('maxlag=5');
    expect(fetchMock.mock.calls[0][1]?.headers).toHaveProperty('Api-User-Agent');
  });

  it('acota la caché temporal y expulsa primero la entrada más antigua', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async () => response({ query: { ok: true } }));
    for (let index = 0; index < 101; index += 1) await fetchWikipediaJson({ action: 'query', titles: `Cache ${index}` });
    await fetchWikipediaJson({ action: 'query', titles: 'Cache 0' });
    expect(fetchMock).toHaveBeenCalledTimes(102);
  });

  it('propaga errores HTTP de Wikimedia', async () => {
    vi.mocked(fetch).mockResolvedValue(response({}, { status: 503, statusText: 'Unavailable' }));
    await expect(fetchCommonsJson({ action: 'query', titles: 'File:x' })).rejects.toBeInstanceOf(MediaWikiRequestError);
  });

  it('no inicia una petición ya cancelada', async () => {
    const controller = new AbortController(); controller.abort();
    await expect(fetchWikipediaJson({ action: 'query' }, controller.signal)).rejects.toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('recupera candidatos geográficos y rechaza desambiguación y coincidencias irrelevantes', async () => {
    const pages = [
      { pageid: 1, title: 'Roma', fullurl: 'https://es.wikipedia.org/wiki/Roma', extract: geoExtract, revisions: [{ revid: 22 }] },
      { pageid: 2, title: 'Roma (desambiguación)', extract: 'Roma puede referirse a varias cosas.' },
      { pageid: 3, title: 'Economía de Roma', extract: 'La ciudad de Roma tiene una gran economía.' },
    ];
    vi.mocked(fetch).mockImplementation(async () => response({ query: { pages } }));
    const result = await searchWikipediaDestinations({ ...newCity(), name: 'Roma', country: 'Italia' });
    expect(result).toHaveLength(1);
    expect(result[0].attribution.revisionId).toBe(22);
    expect(result[0].attribution.license).toBe('CC BY-SA 4.0');
    expect(result[0].description.split(/\s+/).length).toBeGreaterThanOrEqual(50);
  });

  it('no usa una URL ajena a Wikipedia devuelta en los metadatos del artículo', async () => {
    vi.mocked(fetch).mockImplementation(async () => response({ query: { pages: [{ pageid: 1, title: 'Roma', fullurl: 'javascript:alert(1)', extract: geoExtract, revisions: [] }] } }));
    const result = await searchWikipediaDestinations({ ...newCity(), name: 'Roma', country: 'Italia' });
    expect(result[0].articleUrl).toBe('https://es.wikipedia.org/wiki/Roma');
  });

  it('mantiene frases completas al ajustar la longitud de Wikipedia', () => {
    const text = `${'Roma es una ciudad italiana de gran atractivo cultural. '.repeat(8)}Una última frase que debe quedar completa.`;
    const fitted = fitWikipediaIntroduction(text);
    expect(fitted.endsWith('.')).toBe(true);
    expect(fitted.split(/\s+/).length).toBeLessThanOrEqual(80);
  });

  it('devuelve lista vacía para Wikipedia sin resultados', async () => {
    vi.mocked(fetch).mockImplementation(async () => response({ query: { pages: [] } }));
    expect(await searchWikipediaDestinations({ ...newCity(), name: 'Lugar remoto', country: 'País' })).toEqual([]);
  });

  it.each([
    ['CC0', 'https://creativecommons.org/publicdomain/zero/1.0/', true],
    ['CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/', true],
    ['CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/', true],
    ['CC BY-NC 4.0', 'https://creativecommons.org/licenses/by-nc/4.0/', false],
    ['CC BY-ND 4.0', 'https://creativecommons.org/licenses/by-nd/4.0/', false],
    ['Licencia desconocida', 'https://example.org/license', false],
  ])('valida criterio de licencia %s', (license, url, compatible) => {
    expect(validateCommonsLicense({ LicenseShortName: { value: license }, LicenseUrl: { value: url } }).compatible).toBe(compatible);
  });

  it('muestra la versión de licencia una sola vez en las sugerencias y la atribución', () => {
    expect(formatCommonsLicenseLabel('CC BY-SA 4.0', '4.0')).toBe('CC BY-SA 4.0');
    expect(formatCommonsLicenseLabel('CC BY-SA', '4.0')).toBe('CC BY-SA 4.0');
    expect(formatCommonsLicenseLabel('Dominio público', '1.0')).toBe('Dominio público 1.0');
  });

  it('marca incompatibles los metadatos Commons incompletos', () => {
    expect(validateCommonsLicense({ LicenseShortName: { value: 'CC BY 4.0' } }).compatible).toBe(false);
  });

  it('tolera entidades numéricas fuera del rango Unicode en metadatos Commons', async () => {
    const page = { pageid: 88, title: 'File:City panorama.jpg', imageinfo: [{ thumburl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a1/test.jpg/440px-test.jpg', mime: 'image/jpeg', width: 1600, height: 900, extmetadata: { LicenseShortName: { value: 'CC BY 4.0' }, LicenseUrl: { value: 'https://creativecommons.org/licenses/by/4.0/' }, Artist: { value: 'Autora &#999999999;' } } }] };
    vi.mocked(fetch).mockResolvedValue(response({ query: { pages: [page] } }));
    await expect(searchCommonsPhotos({ ...newCity(), name: 'Roma', country: 'Italia' })).resolves.toMatchObject({ suggestions: [expect.objectContaining({ author: 'Autora �', licenseCompatible: true })] });
  });

  it('busca Commons con destino, país y término elegido, sin enviar datos del pasajero', () => {
    const city = { ...newCity(), name: 'Tokio', country: 'Japón' };
    const query = buildCommonsSearchQuery(city, 'panorama');
    expect(query).toContain('Tokio'); expect(query).toContain('Japón'); expect(query).toContain('panorama');
    expect(query).not.toContain(city.id);
    expect(query).not.toContain('Hotel ejemplo');
  });

  it('muestra hasta diez sugerencias y señala licencia sin atribución compatible', async () => {
    const pages = Array.from({ length: 12 }, (_, index) => ({ pageid: index + 1, title: `File:City view ${index}.jpg`, imageinfo: [{ thumburl: `https://upload.wikimedia.org/wikipedia/commons/thumb/a/a1/test.jpg/440px-test.jpg`, mime: 'image/jpeg', width: 1600, height: 900, extmetadata: { LicenseShortName: { value: 'CC BY 4.0' }, LicenseUrl: { value: 'https://creativecommons.org/licenses/by/4.0/' }, Artist: { value: index ? 'Autora' : '' } } }] }));
    vi.mocked(fetch).mockResolvedValue(response({ query: { pages } }));
    const result = await searchCommonsPhotos({ ...newCity(), name: 'Tokio', country: 'Japón' });
    expect(result.suggestions).toHaveLength(10);
    expect(result.suggestions[0].licenseCompatible).toBe(false);
    expect(result.suggestions[1].licenseCompatible).toBe(true);
  });

  it('usa variantes de alias y palabras clave si la consulta principal no da resultados', async () => {
    const page = { pageid: 55, title: 'File:Paris Eiffel Tower panorama.jpg', imageinfo: [{ thumburl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a1/test.jpg/440px-test.jpg', mime: 'image/jpeg', width: 1600, height: 900, extmetadata: { LicenseShortName: { value: 'CC BY 4.0' }, LicenseUrl: { value: 'https://creativecommons.org/licenses/by/4.0/' }, Artist: { value: 'Autora' } } }] };
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementationOnce(async () => response({ query: { pages: [] } }))
      .mockImplementationOnce(async () => response({ query: { pages: [] } }))
      .mockImplementation(async () => response({ query: { pages: [page] } }));
    const result = await searchCommonsPhotos({ ...newCity(), name: 'París', country: 'Francia', destinationId: 'fr-paris' });
    expect(result.suggestions[0]?.title).toContain('Paris Eiffel Tower');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('cancela solicitudes de Commons antes de iniciarlas si el destino cambió', async () => {
    const controller = new AbortController(); controller.abort();
    await expect(searchCommonsPhotos({ ...newCity(), name: 'Lucerna', country: 'Suiza' }, '', 0, controller.signal)).rejects.toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('valida firma real y MIME de archivos propios y aplica límite de tamaño', async () => {
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
    expect(detectImageFormat(png)).toBe('image/png');
    await expect(validateImageBlob(new Blob([png], { type: 'image/png' }))).resolves.toBe('image/png');
    await expect(validateImageBlob(new Blob([png], { type: 'image/jpeg' }))).rejects.toThrow(/no coincide/);
    await expect(validateImageBlob(new Blob([new Uint8Array(MAX_LOCAL_PHOTO_BYTES + 1)], { type: 'image/png' }))).rejects.toThrow(/15 MB/);
  });

  it('limita selección a tres y permite principal, reordenar y eliminar', () => {
    const photo = (id: string) => ({ id, source: 'local' as const, title: id, author: '', license: 'Uso autorizado', licenseVersion: '', licenseUrl: '', pageUrl: '', attribution: id, mime: 'image/jpeg', width: 1000, height: 700, modified: true, rightsConfirmed: true, dataUrl: 'data:image/jpeg;base64,AA==' });
    const three = [photo('a'), photo('b'), photo('c')];
    expect(addDestinationPhoto(three, photo('d'))).toBe(three);
    expect(setPrimaryDestinationPhoto(three, 'c').map(item => item.id)).toEqual(['c', 'a', 'b']);
    expect(reorderDestinationPhoto(three, 'a', 1).map(item => item.id)).toEqual(['b', 'a', 'c']);
    expect(removeDestinationPhoto(three, 'b').map(item => item.id)).toEqual(['a', 'c']);
  });

  it('no duplica la galería cuando se duplica una estancia', () => {
    const city = { ...newCity(), name: 'Roma', destinationPhotos: [{ id: 'x', source: 'local' as const, title: '', author: '', license: '', licenseVersion: '', licenseUrl: '', pageUrl: '', attribution: '', mime: '', width: 0, height: 0, modified: false, dataUrl: 'data:,' }] };
    expect(duplicateCity(city).destinationPhotos).toEqual([]);
  });

  it('conserva una introducción editada al cambiar campos de servicios y fechas', () => {
    const base = { ...newCity(), name: 'Roma', country: 'Italia', destinationId: 'it-roma', intro: 'Texto original.', introSourceId: 'it-roma', introSourceText: 'Texto original.' };
    const custom = editIntroduction(base, 'Mi redacción personalizada.');
    const changedServices = { ...custom, hotel: 'Hotel nuevo', nights: 4, arrival: { ...custom.arrival, included: true } };
    expect(changedServices.intro).toBe('Mi redacción personalizada.');
    expect(introductionNeedsReview(changedServices)).toBe(false);
    expect(restoreLibraryIntroduction(changedServices).intro).not.toBe('Mi redacción personalizada.');
  });

  it('marca para revisión una introducción cuando cambia el destino asociado', () => {
    const city = { ...newCity(), name: 'Roma', country: 'Italia', destinationId: 'it-roma', intro: 'Descripción personalizada.', introDestinationKey: 'id:it-roma' };
    expect(introductionNeedsReview({ ...city, name: 'Tokio', country: 'Japón', destinationId: undefined })).toBe(true);
  });
});
