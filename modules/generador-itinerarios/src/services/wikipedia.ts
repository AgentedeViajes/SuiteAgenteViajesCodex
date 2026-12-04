import type { IntroAttribution } from '../domain';
import type { City } from '../domain';
import { fetchWikipediaJson } from './mediawikiRequest';

type WikipediaPage = { pageid: number; title: string; fullurl?: string; extract?: string; pageprops?: Record<string, string>; revisions?: Array<{ revid: number }> };
type WikipediaSearchResponse = { query?: { pages?: WikipediaPage[] } };
export type WikipediaCandidate = { pageId: number; title: string; articleUrl: string; introduction: string; description: string; attribution: IntroAttribution };

const geoTerms = /\b(ciudad|capital|municipio|comuna|localidad|pueblo|aldea|isla|archipi[eé]lago|regi[oó]n|provincia|pa[ií]s|valle|monta[nñ]a|volc[aá]n|parque nacional|bah[ií]a|pen[ií]nsula|r[ií]o|lago|costa|resort|town|city|village|island|mountain|region|province|valley|coastal|settlement)\b/i;

function normalize(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function isDisambiguation(page: WikipediaPage): boolean {
  const text = `${page.title} ${page.extract ?? ''}`.toLocaleLowerCase('es');
  return page.pageprops?.disambiguation !== undefined || /\(desambiguaci[oó]n\)|\(disambiguation\)|puede referirse a|puede hacer referencia a/.test(text);
}

function isGeographicMatch(page: WikipediaPage, city: City): boolean {
  const title = normalize(page.title);
  const wanted = normalize(city.name);
  if (title !== wanted) return false;
  const context = `${page.extract ?? ''} ${city.country}`;
  return geoTerms.test(context);
}

function completeSentences(text: string): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  if ('Segmenter' in Intl) {
    const segmenter = new Intl.Segmenter('es', { granularity: 'sentence' });
    return [...segmenter.segment(normalized)].map(part => part.segment.trim()).filter(Boolean);
  }
  return normalized.match(/[^.!?]+(?:[.!?]+(?:[”"')\]]+)?|$)/g)?.map(value => value.trim()).filter(Boolean) ?? [normalized];
}

export function fitWikipediaIntroduction(extract: string, minWords = 50, maxWords = 80): string {
  const sentences = completeSentences(extract);
  let selected: string[] = [];
  let count = 0;
  for (const sentence of sentences) {
    const sentenceWords = sentence.split(/\s+/).filter(Boolean).length;
    if (selected.length && count + sentenceWords > maxWords) break;
    selected.push(sentence);
    count += sentenceWords;
    if (count >= minWords) break;
  }
  if (!selected.length) return '';
  if (count > maxWords && selected.length > 1) selected = selected.slice(0, -1);
  return selected.join(' ').trim();
}

function articleUrlFor(page: WikipediaPage): string {
  const fallback = `https://es.wikipedia.org/wiki/${encodeURIComponent(page.title.replaceAll(' ', '_'))}`;
  if (!page.fullurl) return fallback;
  try {
    const parsed = new URL(page.fullurl);
    return parsed.protocol === 'https:' && parsed.hostname === 'es.wikipedia.org' ? parsed.href : fallback;
  } catch {
    return fallback;
  }
}

export async function searchWikipediaDestinations(city: City, signal?: AbortSignal): Promise<WikipediaCandidate[]> {
  const name = city.name.trim();
  if (!name) return [];
  const queryPages = async (query: string) => fetchWikipediaJson<WikipediaSearchResponse>({
    action: 'query', generator: 'search', gsrsearch: query, gsrnamespace: '0', gsrlimit: '8',
    prop: 'extracts|pageprops|info|revisions', inprop: 'url', rvprop: 'ids', exintro: '1', explaintext: '1', exchars: '4000',
  }, signal);
  const country = city.country.trim();
  const primary = await queryPages(country ? `${name} ${country}` : name);
  const pages = primary.query?.pages ?? [];
  const uniquePages = [...new Map(pages.map(page => [page.pageid, page])).values()];
  return uniquePages.filter(page => !isDisambiguation(page) && isGeographicMatch(page, city) && page.extract?.trim())
    .sort((a, b) => {
      const wanted = normalize(city.name);
      const countryWanted = normalize(city.country);
      const score = (page: WikipediaPage) => (normalize(page.title) === wanted ? 0 : 1) + (countryWanted && normalize(page.extract ?? '').includes(countryWanted) ? 0 : 2);
      return score(a) - score(b);
    })
    .map(page => {
      const introduction = fitWikipediaIntroduction(page.extract ?? '');
      const articleUrl = articleUrlFor(page);
      return {
        pageId: page.pageid,
        title: page.title,
        articleUrl,
        introduction,
        description: introduction || (page.extract ?? '').trim(),
        attribution: { provider: 'Wikipedia' as const, title: page.title, articleUrl, revisionId: page.revisions?.[0]?.revid, license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/', retrievedAt: new Date().toISOString() },
      };
    })
    .filter(candidate => candidate.description.length > 0)
    .slice(0, 8);
}
