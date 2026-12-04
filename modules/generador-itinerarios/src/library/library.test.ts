import { describe, expect, it } from 'vitest';
import { destinationCountries, destinations, matchDestination, normalizeDestinationText, searchDestinations } from './index';
import { keepCurrentIntroduction, introductionNeedsReview, removeIntroduction, restoreLibraryIntroduction, selectLibraryDestination } from './editing';
import { newCity } from '../domain';

const expectedCounts: Record<string, number> = {
  Italia: 35, España: 28, Francia: 14, Alemania: 10, Suiza: 9, 'Reino Unido': 9,
  Irlanda: 1, Portugal: 7, Grecia: 7, Austria: 4, 'Países Bajos': 2, Bélgica: 3,
  Luxemburgo: 0, Noruega: 2, Suecia: 2, Dinamarca: 1, Finlandia: 1,
  'República Checa': 1, Hungría: 1, Polonia: 2, Eslovaquia: 1, Rumania: 1,
  Croacia: 3, Eslovenia: 1, Serbia: 1,
};

describe('biblioteca europea local', () => {
  it('incluye los 146 destinos autorizados en 25 países con la distribución indicada', () => {
    expect(destinations).toHaveLength(146);
    expect(destinationCountries).toHaveLength(25);
    expect(Object.fromEntries(destinationCountries.map(country => [country.country, country.destinations.length]))).toEqual(expectedCounts);
    const authorizedNames = `Roma|Florencia|Venecia|Milán|Nápoles|Sorrento|Amalfi|Positano|Ravello|Capri|Pompeya|Salerno|Bari|Alberobello|Polignano a Mare|Lecce|Matera|Palermo|Catania|Taormina|Siracusa|Cefalú|Agrigento|Verona|Bolonia|Pisa|Siena|San Gimignano|Lucca|Génova|Cinque Terre|Portofino|Como|Tirano|Turín|Madrid|Barcelona|Sevilla|Granada|Córdoba|Málaga|Marbella|Ronda|Valencia|Alicante|Toledo|Segovia|Ávila|Salamanca|Bilbao|San Sebastián|Santander|Oviedo|Gijón|Santiago de Compostela|A Coruña|Vigo|Zaragoza|Girona|Figueres|Palma de Mallorca|Ibiza|Menorca|París|Versalles|Niza|Cannes|Saint-Tropez|Marsella|Aix-en-Provence|Aviñón|Lyon|Burdeos|Toulouse|Estrasburgo|Dijon|Beaune|Berlín|Múnich|Fráncfort|Hamburgo|Colonia|Düsseldorf|Dresde|Leipzig|Núremberg|Stuttgart|Zúrich|Ginebra|Lucerna|Interlaken|St. Moritz|Chur|Lugano|Berna|Basilea|Londres|Oxford|Cambridge|York|Liverpool|Mánchester|Edimburgo|Glasgow|Cardiff|Dublín|Lisboa|Oporto|Sintra|Cascais|Coímbra|Aveiro|Fátima|Atenas|Santorini|Mykonos|Rodas|Paros|Delfos|Meteora|Viena|Salzburgo|Innsbruck|Hallstatt|Ámsterdam|Róterdam|Bruselas|Brujas|Amberes|Oslo|Bergen|Estocolmo|Gotemburgo|Copenhague|Helsinki|Praga|Budapest|Varsovia|Cracovia|Bratislava|Bucarest|Dubrovnik|Split|Zagreb|Liubliana|Belgrado`.split('|').sort((a, b) => a.localeCompare(b, 'es'));
    expect(destinations.map(item => item.name).sort((a, b) => a.localeCompare(b, 'es'))).toEqual(authorizedNames);
  });

  it('mantiene identificadores únicos y campos completos', () => {
    expect(new Set(destinations.map(item => item.id)).size).toBe(destinations.length);
    for (const item of destinations) {
      expect(item.id).toMatch(/^[a-z]{2}-[a-z0-9-]+$/);
      expect(item.name.trim()).not.toBe('');
      expect(item.country.trim()).not.toBe('');
      expect(item.countryCode).toMatch(/^[A-Z]{2}$/);
      expect(['ciudad', 'localidad', 'isla', 'región', 'otro']).toContain(item.type);
      expect(item.aliases.es.length + item.aliases.en.length + item.aliases.local.length).toBeGreaterThan(0);
      expect(item.keywords.length).toBeGreaterThan(0);
      expect(item.keywords.join(' ')).not.toMatch(/https?:\/\//i);
      const words = item.introduction.trim().split(/\s+/).length;
      expect(words, `${item.name}: ${words} palabras`).toBeGreaterThanOrEqual(50);
      expect(words, `${item.name}: ${words} palabras`).toBeLessThanOrEqual(80);
    }
  });

  it('reconoce variantes lingüísticas, mayúsculas y nombres con o sin tildes', () => {
    for (const [query, id] of [
      ['Rome', 'it-roma'], ['ROMA', 'it-roma'], ['Firenze', 'it-florencia'], ['Florence', 'it-florencia'],
      ['Venezia', 'it-venecia'], ['Venice', 'it-venecia'], ['Milano', 'it-milan'], ['Milan', 'it-milan'],
      ['London', 'gb-londres'], ['München', 'de-munich'], ['Munich', 'de-munich'], ['Wien', 'at-viena'],
      ['Vienna', 'at-viena'], ['Luzern', 'ch-lucerna'], ['Lucerne', 'ch-lucerna'],
      ['Saint Moritz', 'ch-st-moritz'], ['Sankt Moritz', 'ch-st-moritz'], ['Brugge', 'be-brujas'],
      ['Bruges', 'be-brujas'], ['Praha', 'cz-praga'], ['Prague', 'cz-praga'],
    ]) expect(matchDestination(query)?.id).toBe(id);
    expect(normalizeDestinationText('ÁVILA')).toBe('avila');
    expect(matchDestination('Avila')?.id).toBe('es-avila');
  });

  it('filtra por país, ofrece prefijos prudentes y rechaza similitud parcial insegura', () => {
    expect(matchDestination('Roma', 'IT')?.id).toBe('it-roma');
    expect(matchDestination('Roma', 'ES')).toBeUndefined();
    expect(searchDestinations('rom').map(item => item.id)).toContain('it-roma');
    expect(searchDestinations('romana')).toEqual([]);
    expect(matchDestination('Interlaken, Suiza')).toBeUndefined();
  });

  it('mantiene destinos manuales desconocidos fuera de la biblioteca', () => {
    expect(searchDestinations('Ushuaia')).toEqual([]);
    expect(matchDestination('Ushuaia')).toBeUndefined();
  });
});

describe('edición de introducciones', () => {
  it('asocia la introducción original, permite editar, restaurar y eliminar', () => {
    const roma = destinations.find(item => item.id === 'it-roma')!;
    const selected = selectLibraryDestination(newCity(), roma);
    expect(selected.destinationId).toBe(roma.id);
    expect(selected.intro).toBe(roma.introduction);
    expect(restoreLibraryIntroduction({ ...selected, intro: 'Mi edición' }).intro).toBe(roma.introduction);
    expect(removeIntroduction(selected).intro).toBe('');
  });

  it('preserva una introducción editada al seleccionar otro destino y ofrece resolver el desajuste', () => {
    const roma = destinations.find(item => item.id === 'it-roma')!;
    const florencia = destinations.find(item => item.id === 'it-florencia')!;
    const manual = { ...selectLibraryDestination(newCity(), roma), intro: 'Texto propio de la agencia.', introSourceText: roma.introduction };
    const changed = selectLibraryDestination(manual, florencia);
    expect(changed.intro).toBe('Texto propio de la agencia.');
    expect(introductionNeedsReview(changed)).toBe(true);
    expect(keepCurrentIntroduction(changed).intro).toBe('Texto propio de la agencia.');
    expect(keepCurrentIntroduction(changed).introSourceId).toBe(florencia.id);
  });
});
