import type { City, DestinationPhoto } from '../domain';
import { destinationAliases, destinationNameMatches, findDestinationById } from '../library';
import type { ImageFormat, ProcessedImage } from './imageProcessing';
import { processImageBlob } from './imageProcessing';
import { fetchCommonsBinary, fetchCommonsJson } from './mediawikiRequest';

type ExtValue = { value?: string };
type ImageInfo = { url?: string; thumburl?: string; mime?: string; width?: number; height?: number; size?: number; extmetadata?: Record<string, ExtValue> };
type CommonsPage = { pageid: number; title: string; imageinfo?: ImageInfo[] };
type CommonsSearchResponse = { continue?: { gsroffset?: number }; query?: { pages?: CommonsPage[] } };
export type CommonsPhotoSuggestion = { id: string; pageId: number; fileTitle: string; title: string; thumbnailUrl: string; mime: string; width: number; height: number; author: string; license: string; licenseVersion: string; licenseUrl: string; pageUrl: string; attribution: string; additionalRightsWarning?: string; licenseCompatible: boolean; incompatibilityReason?: string };
export type CommonsSearchResult = { suggestions: CommonsPhotoSuggestion[]; nextOffset?: number };
export type DownloadedCommonsPhoto = { image: ProcessedImage; photo: Omit<DestinationPhoto, 'dataUrl' | 'mime' | 'width' | 'height' | 'modified'> };

export function formatCommonsLicenseLabel(license: string, version: string): string {
  const cleanLicense = license.trim();
  const cleanVersion = version.trim();
  return cleanVersion && !cleanLicense.includes(cleanVersion) ? `${cleanLicense} ${cleanVersion}` : cleanLicense;
}

function plainText(value: string | undefined): string {
  return (value ?? '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&#(\d+);/g, (_match, number: string) => {
    const codePoint = Number(number);
    return Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff && !(codePoint >= 0xd800 && codePoint <= 0xdfff) ? String.fromCodePoint(codePoint) : '�';
  }).replace(/\s+/g, ' ').trim();
}

function extValue(meta: Record<string, ExtValue> | undefined, key: string): string { return plainText(meta?.[key]?.value); }

export function validateCommonsLicense(meta: Record<string, ExtValue> | undefined): { compatible: boolean; license: string; version: string; url: string; reason?: string } {
  const license = extValue(meta, 'LicenseShortName');
  const url = extValue(meta, 'LicenseUrl');
  const search = `${license} ${url}`.toLowerCase();
  const version = url.match(/\/(\d+(?:\.\d+)?)\/?$/)?.[1] ?? license.match(/\b(\d+(?:\.\d+)?)\b/)?.[1] ?? '';
  if (!license || !url) return { compatible: false, license: license || 'Sin licencia identificable', version, url, reason: 'No se identificaron claramente la licencia y su enlace.' };
  if (/\b(nc|nd|noncommercial|non-commercial|no derivatives|sin obras derivadas)\b/.test(search)) return { compatible: false, license, version, url, reason: 'La licencia contiene restricciones no comerciales o prohíbe obras derivadas.' };
  if (/public domain|dominio p[uú]blico|cc0|zero\/1\.0|mark\/1\.0/.test(search)) return { compatible: true, license, version, url };
  if (/creativecommons\.org\/licenses\/(by|by-sa)\//.test(search) && /\b(cc by|cc-by|attribution|by-sa)\b/i.test(license + ' ' + url)) return { compatible: true, license, version, url };
  return { compatible: false, license, version, url, reason: 'Esta licencia no está dentro de las categorías comerciales aprobadas (dominio público, CC0, CC BY o CC BY-SA).' };
}

function excludedFile(title: string, mime: string, width: number, height: number): string | undefined {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime.toLowerCase())) return 'El archivo no es una fotografía JPG, PNG o WebP.';
  if (/\.(svg|pdf|tif|tiff|gif|djvu|xcf)$/i.test(title)) return 'El formato del archivo no es admitido.';
  if (/\b(map|maps|flag|coat of arms|logo|diagram|illustration|poster|screenshot|chart|icon|symbol|location map|locator map)\b/i.test(title)) return 'El título indica un mapa, símbolo, documento o ilustración.';
  if (width < 900 || height < 500 || width / Math.max(1, height) < 1.12) return 'La proporción o resolución no es adecuada para una fotografía panorámica.';
  return undefined;
}

function makeSuggestion(page: CommonsPage): CommonsPhotoSuggestion | undefined {
  const info = page.imageinfo?.[0];
  if (!info?.thumburl) return undefined;
  const meta = info.extmetadata;
  const license = validateCommonsLicense(meta);
  const author = extValue(meta, 'Artist') || extValue(meta, 'Credit') || extValue(meta, 'Attribution');
  const missing: string[] = [];
  if (!author) missing.push('autor no identificado');
  if (!extValue(meta, 'LicenseShortName') || !extValue(meta, 'LicenseUrl')) missing.push('metadatos de licencia incompletos');
  const incompatibleReason = license.reason || (missing.length ? `Metadatos incompletos: ${missing.join(', ')}.` : undefined);
  const fileProblem = excludedFile(page.title, info.mime ?? '', info.width ?? 0, info.height ?? 0);
  if (fileProblem) return undefined;
  const title = extValue(meta, 'ObjectName') || page.title.replace(/^File:/, '').replaceAll('_', ' ');
  const pageUrl = `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title.replaceAll(' ', '_'))}`;
  const licenseLabel = formatCommonsLicenseLabel(license.license, license.version);
  const attribution = [title, `por ${author || 'autor desconocido'}`, licenseLabel].filter(Boolean).join(' · ');
  const restrictions = extValue(meta, 'Restrictions');
  const additionalRightsWarning = restrictions && !/^none|^no known restrictions$/i.test(restrictions) ? `Commons indica posibles derechos adicionales: ${restrictions}` : undefined;
  return {
    id: `commons-${page.pageid}`, pageId: page.pageid, fileTitle: page.title, title, thumbnailUrl: info.thumburl, mime: info.mime ?? '', width: info.width ?? 0,
    height: info.height ?? 0, author, license: license.license, licenseVersion: license.version, licenseUrl: license.url,
    pageUrl, attribution, additionalRightsWarning, licenseCompatible: license.compatible && !missing.length,
    incompatibilityReason: incompatibleReason,
  };
}

export function buildCommonsSearchQuery(city: City, extraTerms = ''): string {
  const terms = [city.name.trim(), city.country.trim(), extraTerms.trim()]
    .filter(Boolean).join(' ').replace(/[^\p{L}\p{N}\s'’-]/gu, ' ').replace(/\s+/g, ' ').trim();
  return terms.split(' ').slice(0, 28).join(' ').slice(0, 240);
}

function searchQueryVariants(city: City, extraTerms: string): string[] {
  const destination = findDestinationById(city.destinationId);
  const matchesDestination = Boolean(destination && destinationNameMatches(city.name, destination));
  const aliases = matchesDestination && destination ? destinationAliases(destination).slice(1) : [];
  const keywords = matchesDestination && destination ? destination.keywords : [];
  const base = buildCommonsSearchQuery(city);
  const make = (terms: string[]) => terms.filter(Boolean).join(' ').replace(/[^\p{L}\p{N}\s'’-]/gu, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 28).join(' ').slice(0, 240);
  return [...new Set([
    buildCommonsSearchQuery(city, extraTerms),
    base,
    ...aliases.slice(0, 3).map(alias => make([alias, city.country.trim(), extraTerms.trim()])),
    ...keywords.slice(0, 3).map(keyword => make([city.name.trim(), keyword, extraTerms.trim()])),
  ].filter(Boolean))].slice(0, 8);
}

export async function searchCommonsPhotos(city: City, extraTerms = '', offset = 0, signal?: AbortSignal): Promise<CommonsSearchResult> {
  const queries = searchQueryVariants(city, extraTerms);
  if (!queries.length) return { suggestions: [] };
  for (const query of queries) {
    const response = await fetchCommonsJson<CommonsSearchResponse>({
      action: 'query', generator: 'search', gsrsearch: query, gsrnamespace: '6', gsrlimit: '10',
      ...(offset ? { gsroffset: String(offset) } : {}), prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: '440', iiextmetadatalanguage: 'en',
    }, signal);
    const suggestions = (response.query?.pages ?? []).map(makeSuggestion).filter((item): item is CommonsPhotoSuggestion => Boolean(item));
    if (suggestions.length) {
      const licensePriority = (item: CommonsPhotoSuggestion) => /\bcc0\b|zero\/1\.0/i.test(`${item.license} ${item.licenseUrl}`) ? 0 : /public domain|dominio p[uú]blico|mark\/1\.0/i.test(`${item.license} ${item.licenseUrl}`) ? 1 : /\bcc\s*by-sa\b/i.test(item.license) ? 3 : /\bcc\s*by\b|attribution/i.test(item.license) ? 4 : 2;
      const ranked = suggestions.map((item, index) => ({ item, index })).sort((a, b) => licensePriority(a.item) - licensePriority(b.item) || a.index - b.index).map(({ item }) => item);
      return { suggestions: ranked.slice(0, 10), nextOffset: response.continue?.gsroffset };
    }
  }
  return { suggestions: [] };
}

export async function downloadCommonsPhoto(suggestion: CommonsPhotoSuggestion, signal?: AbortSignal): Promise<DownloadedCommonsPhoto> {
  if (!suggestion.licenseCompatible) throw new Error('No se puede seleccionar una fotografía con licencia incompatible o metadatos incompletos.');
  const response = await fetchCommonsJson<{ query?: { pages?: CommonsPage[] } }>({
    action: 'query', prop: 'imageinfo', titles: suggestion.fileTitle,
    iiprop: 'url|size|mime', iiurlwidth: '1800',
  }, signal);
  const page = response.query?.pages?.[0];
  const info = page?.imageinfo?.[0];
  if (!info?.thumburl) throw new Error('La fotografía ya no está disponible en Wikimedia Commons.');
  const blob = await fetchCommonsBinary(info.thumburl, signal);
  const image = await processImageBlob(blob);
  const photo = {
    id: suggestion.id, source: 'commons' as const, title: suggestion.title, author: suggestion.author,
    license: suggestion.license, licenseVersion: suggestion.licenseVersion, licenseUrl: suggestion.licenseUrl,
    pageUrl: suggestion.pageUrl, fileId: suggestion.pageId, attribution: suggestion.attribution, additionalRightsWarning: suggestion.additionalRightsWarning,
  };
  return { image, photo };
}

export function isSupportedCommonsMime(value: string): value is ImageFormat { return ['image/jpeg', 'image/png', 'image/webp'].includes(value); }
