import type { Content, TDocumentDefinitions, StyleDictionary } from 'pdfmake/interfaces';
import type { ItineraryPdfModel, PdfDay, PdfStyle } from './model';
import { formatDate } from '../engine/date-only';

type PdfTheme = { accent: string; ink: string; muted: string; line: string; soft: string; pale: string; titleFont: string; catalog: boolean; premium: boolean };
const themes: Record<PdfStyle, PdfTheme> = {
  classic: { accent: '#172554', ink: '#1E293B', muted: '#64748B', line: '#E2E8F0', soft: '#F5F7FA', pale: '#FFFFFF', titleFont: 'Roboto', catalog: false, premium: false },
  catalog: { accent: '#BE123C', ink: '#111827', muted: '#475569', line: '#E2E8F0', soft: '#FFF1F2', pale: '#FFFFFF', titleFont: 'Roboto', catalog: true, premium: false },
  premium: { accent: '#8A6F3E', ink: '#263238', muted: '#647078', line: '#DED8CB', soft: '#FCFAF5', pale: '#FFFFFF', titleFont: 'NotoSerif', catalog: false, premium: true },
};
const points = (mm: number) => mm * 2.834645669;
const styles = (theme: PdfTheme): StyleDictionary => ({
  eyebrow: { fontSize: 8, bold: true, characterSpacing: 1.2 },
  heroTitle: { fontSize: theme.catalog ? 30 : 27, bold: true, font: theme.titleFont, lineHeight: 1.08 },
  subtitle: { fontSize: 13, bold: true },
  sectionHeading: { fontSize: 15, bold: true, font: theme.titleFont },
  cityTitle: { fontSize: theme.catalog ? 23 : 20, bold: true, font: theme.titleFont },
  body: { fontSize: 9.5, lineHeight: 1.3 },
  intro: { fontSize: 10, lineHeight: 1.4 },
  serviceLabel: { fontSize: 7.5, bold: true, characterSpacing: 0.7 },
  dayTitle: { fontSize: 11, bold: true },
  small: { fontSize: 8 },
  credit: { fontSize: 7.5, lineHeight: 1.1 },
  price: { fontSize: 21, bold: true },
});

function rule(theme: PdfTheme, margin: [number, number, number, number] = [0, 8, 0, 8]): Content {
  return { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 511, y2: 0, lineWidth: theme.premium ? 0.7 : 0.55, lineColor: theme.line }], margin };
}
function dateLabel(value: string, year = true): string {
  if (!value) return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  return formatDate(value, year ? { day: 'numeric', month: 'long', year: 'numeric' } : { day: 'numeric', month: 'long' });
}
function dateParts(value: string): { day: string; month: string; year: string } | undefined {
  const match = dateLabel(value).match(/^(\d{1,2}) de ([\p{L}.]+) de (\d{4})$/u);
  return match ? { day: match[1], month: match[2], year: match[3] } : undefined;
}
function dateSpan(start: string, end: string): string {
  if (!start) return '';
  if (!end || start === end) return dateLabel(start);
  const from = dateParts(start); const to = dateParts(end);
  if (!from || !to) return `Del ${dateLabel(start)} al ${dateLabel(end)}`;
  if (from.year === to.year && from.month === to.month) return `Del ${from.day} al ${to.day} de ${to.month} de ${to.year}`;
  if (from.year === to.year) return `Del ${from.day} de ${from.month} al ${to.day} de ${to.month} de ${to.year}`;
  return `Del ${from.day} de ${from.month} de ${from.year} al ${to.day} de ${to.month} de ${to.year}`;
}
function headerIdentity(model: ItineraryPdfModel, theme: PdfTheme): Content {
  const left: Content[] = [];
  if (model.logo) left.push({ image: model.logo, fit: [120, 42], alignment: 'left' });
  else if (model.agency) left.push({ text: model.agency, fontSize: 10, bold: true, color: theme.ink });
  const right = [
    { text: 'PROPUESTA DE VIAJE', style: 'eyebrow', color: theme.accent, alignment: 'right' },
    ...(model.agent ? [{ text: `Preparado por ${model.agent}`, fontSize: 8.5, color: theme.muted, alignment: 'right' as const, margin: [0, 4, 0, 0] }] : []),
  ];
  return { columns: [{ width: '*', stack: left }, { width: 'auto', stack: right }], columnGap: 12, margin: [0, 0, 0, 11] } as Content;
}
function photoNode(photo: NonNullable<ItineraryPdfModel['coverPhoto']>, fit: [number, number]): Content {
  return { image: photo.dataUrl, fit, alignment: 'center' } as Content;
}
function metricRow(model: ItineraryPdfModel, theme: PdfTheme): Content {
  const metrics = [
    [String(model.daysCount), 'DÍAS'],
    [String(model.hotelNights), 'NOCHES DE HOTEL'],
    [String(model.destinationNames.length), 'DESTINOS'],
    ...(model.transitNights ? [[String(model.transitNights), 'NOCHES DE TRÁNSITO']] : []),
  ];
  const items = metrics.map(([value, label]) => ({ width: '*', stack: [
    { text: value, fontSize: 16, bold: true, ...(theme.premium ? { font: 'NotoSerif' } : {}), color: theme.accent, alignment: 'center' },
    { text: label, fontSize: 6.8, bold: true, color: theme.muted, alignment: 'center', margin: [0, 2, 0, 0] },
  ], margin: [4, 6, 4, 6] }));
  if (theme.catalog) return { table: { widths: ['*'], body: [[{ columns: items, columnGap: 4, fillColor: '#FFF1F2', margin: [8, 6, 8, 6] }]] }, layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 0, paddingBottom: () => 0 }, margin: [0, 7, 0, 8] } as unknown as Content;
  if (!theme.premium) return { table: { widths: ['*'], body: [[{ columns: items, margin: [0, 3, 0, 3], fillColor: '#F8FAFC' }]] }, layout: { hLineWidth: (index: number) => index === 0 || index === 1 ? 0.55 : 0, hLineColor: () => theme.line, vLineWidth: (index: number) => index > 0 && index < items.length ? 0.4 : 0, vLineColor: () => theme.line, paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 0, paddingBottom: () => 0 }, margin: [0, 7, 0, 8] } as unknown as Content;
  return { columns: items, columnGap: 4, margin: [0, 7, 0, 8] } as unknown as Content;
}
function opening(model: ItineraryPdfModel, theme: PdfTheme): Content[] {
  const content: Content[] = [headerIdentity(model, theme)];
  const titleContent: Content[] = [
    { text: theme.premium ? 'ITINERARIO PERSONALIZADO' : 'TU PRÓXIMO VIAJE', style: 'eyebrow', color: theme.accent, margin: [0, 0, 0, 5] },
    { text: model.title, style: 'heroTitle', color: theme.ink },
  ];
  const destinationsSubtitle = model.destinationNames.join(' · ');
  const normalizedTitle = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es').replace(/\b(?:y|e)\b/g, ' ').replace(/[·,|/—–-]/g, ' ').replace(/\s+/g, ' ').trim();
  if (destinationsSubtitle && normalizedTitle(destinationsSubtitle) !== normalizedTitle(model.title)) titleContent.splice(2, 0, { text: destinationsSubtitle, style: 'subtitle', color: theme.muted, margin: [0, 5, 0, 0] });
  content.push({ stack: titleContent, margin: [0, 0, 0, 5] } as Content);
  if (model.coverPhoto?.dataUrl) {
    const photo = model.coverPhoto;
    const ratio = photo.width > 0 && photo.height > 0 ? photo.width / photo.height : 1.7;
    const width = 511;
    const height = Math.min(theme.catalog ? 178 : theme.premium ? 168 : 128, width / ratio);
    content.push({ stack: [photoNode(photo, [width, Math.max(55, height)])], margin: [0, 4, 0, 5] } as Content);
  }
  content.push(metricRow(model, theme));
  content.push({ text: dateSpan(model.startDate, model.endDate), style: 'body', color: theme.muted, alignment: 'center', margin: [0, 0, 0, 6] } as Content);
  content.push(rule(theme, [0, 2, 0, 7]));
  return content;
}
function serviceIcon(kind: string, color: string): string {
  const common = `fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"`;
  const paths: Record<string, string> = {
    bed: '<path d="M3 18V7m0 7h18v4M3 11h7a3 3 0 0 1 3 3H3m10 0h8a2 2 0 0 1 2 2"/><path d="M6 8h2"/>',
    meal: '<path d="M5 3v7m4-7v7M7 10v11M17 3v18m0-18c-2 2-3 5-3 8h3"/>',
    car: '<path d="m4 11 2-5h12l2 5m2 0v7H2v-7l2-1h16l2 1Z"/><circle cx="6" cy="17" r="1.5"/><circle cx="18" cy="17" r="1.5"/>',
    trip: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2.2 4.8-4.8 2.2 2.2-4.8 4.8-2.2Z"/>',
    rail: '<rect x="5" y="3" width="14" height="15" rx="4"/><path d="M8 7h8M8 12h.01M16 12h.01M8 21l4-3 4 3M3 18h18"/>',
    pin: '<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
    plane: '<path d="m3 11 18-6-6 18-3.5-8.5L3 11Z"/><path d="m11.5 14.5 5-5"/>',
    bus: '<rect x="4" y="3" width="16" height="16" rx="3"/><path d="M7 7h10M7 12h.01M17 12h.01M7 22l3-3m7 3-3-3M3 16h18"/>',
    ferry: '<path d="M3 14h18l-2 5H6l-3-5Z"/><path d="m5 14 2-9h10l2 9M9 5V3m6 2V3M2 21c2 1 3 1 5 0s3-1 5 0 3 1 5 0 3-1 5 0"/>',
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24"><g ${common}>${paths[kind] ?? paths.trip}</g></svg>`;
}
function inclusionTable(model: ItineraryPdfModel, theme: PdfTheme): Content[] {
  if (!model.inclusions.length) return [];
  const body = model.inclusions.map(item => [
    { svg: serviceIcon(item.icon, theme.accent), width: 18, height: 18, margin: [7, 2, 0, 0] },
    { text: item.category, fontSize: 8, bold: true, characterSpacing: 0.45, color: theme.accent, margin: [7, 5, 3, 4] },
    { stack: item.items.map(value => ({ text: value, style: 'body', color: theme.ink, margin: [0, 0, 8, 2] })), margin: [0, 5, 0, 2] },
  ]);
  return [
    rule(theme, [0, 5, 0, 7]),
    { text: 'El viaje incluye', style: 'sectionHeading', color: theme.ink, margin: [0, 0, 0, 5] } as Content,
    { table: { widths: [25, 116, '*'], body }, layout: {
      hLineWidth: (index: number) => index === 0 || index === body.length ? 0.7 : 0.45,
      hLineColor: () => theme.soft === '#FFF1F2' ? '#FBCFE8' : theme.line,
      vLineWidth: (index: number) => theme.catalog || theme.premium ? 0 : index > 0 && index < 3 ? 0.35 : 0,
      vLineColor: () => theme.line,
      paddingLeft: () => 7, paddingRight: () => 5, paddingTop: () => 0, paddingBottom: () => 0,
    }, margin: [0, 0, 0, 7] } as unknown as Content,
  ];
}

function firstArrivalIntro(day: PdfDay, theme: PdfTheme): Content[] {
  return day.introductions.map(intro => {
    const copy: Content[] = [];
    if (intro.text) copy.push({ text: intro.text, style: 'intro', color: theme.muted, margin: [0, 3, 0, 3] } as Content);
    if (intro.photo?.dataUrl) {
      const photo = intro.photo;
      const ratio = photo.width > 0 && photo.height > 0 ? photo.width / photo.height : 1.5;
      const height = Math.min(86, 100 / ratio);
      const image: Content = { stack: [photoNode(photo, [100, Math.max(42, height)])], alignment: 'right', margin: [7, 2, 0, 3] } as Content;
      const description: Content = copy.length ? { stack: copy, width: '*' } as Content : { text: '', width: '*' } as Content;
      return { table: { widths: ['*', 120], body: [[description, image]] }, layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 0, paddingBottom: () => 0 }, margin: [0, 2, 0, 3] } as unknown as Content;
    }
    return copy.length ? { stack: copy } as Content : { text: '' } as Content;
  }).filter((node): node is Content => Boolean(node));
}

function dayContent(day: PdfDay, theme: PdfTheme): Content[] {
  const dayDate = dateLabel(day.date);
  const header: Content = { stack: [
    { text: `DÍA ${String(day.number).padStart(2, '0')}  ·  ${dayDate}`, fontSize: 10, bold: true, characterSpacing: theme.premium ? 0.2 : 0.35, color: theme.accent },
    { text: day.label, fontSize: 14, bold: true, font: theme.titleFont, color: theme.ink, margin: theme.premium ? [0, 1, 0, 1] : [0, 2, 0, 3] },
  ], margin: [0, 0, 0, 2] } as Content;
  const copy: Content[] = day.number === 1
    ? [rule(theme, [0, 1, 0, 4]), { text: 'Itinerario día por día', style: 'sectionHeading', color: theme.ink, margin: [0, 0, 0, 4] } as Content, header]
    : [header];
  for (const detail of day.details) if (detail.trim()) copy.push({ text: detail.replaceAll('→', 'hasta').replaceAll('↗', ''), style: 'body', color: theme.ink, margin: theme.premium ? [0, 1, 0, 2] : [0, 1, 0, 3] } as Content);
  copy.push(...firstArrivalIntro(day, theme));
  if (theme.premium) copy.push(rule(theme, [0, 2, 0, 3]));
  else copy.push({ canvas: [{ type: 'line', x1: 0, y1: 0, x2: 500, y2: 0, lineWidth: 0.4, lineColor: theme.line }], margin: [0, 2, 0, 2] } as Content);
  return [{ table: { widths: [3, '*'], body: [[
    { text: '', fillColor: theme.soft === '#FFF1F2' ? '#FDA4AF' : theme.accent, margin: [0, 0, 0, 0] },
    { stack: copy, margin: [9, 4, 0, 0] },
  ]] }, headlineLevel: 2, unbreakable: true, layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 0, paddingBottom: () => 0 }, margin: [0, 0, 0, 5] } as unknown as Content];
}
function priceBlock(model: ItineraryPdfModel, theme: PdfTheme): Content | undefined {
  if (!model.price) return undefined;
  return { table: { widths: ['*'], dontBreakRows: true, body: [[{ columns: [
    { width: '*', stack: [{ text: 'PRECIO POR PERSONA', style: 'eyebrow', color: theme.muted }, { text: `${model.currency} ${model.price}`, style: 'price', color: theme.ink }] },
    { width: 'auto', stack: [{ text: 'BASE', style: 'eyebrow', color: theme.muted, alignment: 'right' }, { text: model.basis, fontSize: 12, bold: true, color: theme.accent, alignment: 'right' }] },
  ], columnGap: 12, fillColor: theme.soft, margin: theme.premium ? [12, 6, 12, 6] : [12, 9, 12, 9] }]] }, layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 0, paddingBottom: () => 0 }, margin: theme.premium ? [0, 4, 0, 4] : [0, 8, 0, 8] } as Content;
}
function attributionContent(model: ItineraryPdfModel, theme: PdfTheme): Content[] {
  const usedPhotos = [
    ...(model.coverPhoto ? [{ photo: model.coverPhoto, label: 'Fotografía de portada' }] : []),
    ...model.days.flatMap(day => day.introductions.flatMap(intro => intro.photo ? [{ photo: intro.photo, label: `${intro.cityName} · día ${day.number}` }] : [])),
  ];
  const seen = new Set<string>();
  const photoCredits = usedPhotos.flatMap(({ photo }) => {
    const key = photo.id || `${photo.pageUrl}:${photo.title}`;
    if (seen.has(key)) return [];
    seen.add(key);
    if (photo.source !== 'commons' || !/\bcc\s*by(?:-sa)?\b|\battribution\b/i.test(photo.license)) return [];
    const title = photo.title.replace(/^File:/i, '').replace(/\.(jpe?g|png|webp)$/i, '').replace(/\s*\([^)]*(?:19|20)\d{2}[^)]*\)/g, '').replace(/\b\d{4}[-_]\d{2}[-_]\d{2}\b/g, '').replace(/\s*\(\d{6,}\)/g, '').replace(/\b\d{6,}\b/g, '').replace(/[()[\],]+/g, ' ').replaceAll('_', ' ').replace(/\s+/g, ' ').trim();
    const baseLicense = photo.license.replace(/\s+\d+(?:\.\d+)?\s*$/i, '').trim();
    const version = photo.licenseVersion.trim();
    const license = version && !new RegExp(`\\b${version.replace('.', '\\.')}\\b`).test(baseLicense) ? `${baseLicense} ${version}` : photo.license.trim();
    const label = usedPhotos.filter(entry => (entry.photo.id || `${entry.photo.pageUrl}:${entry.photo.title}`) === key).map(entry => entry.label).join(', ');
    const runs: Content[] = [{ text: `${label}: `, bold: true }];
    runs.push({ text: title ? `“${title}”` : 'Fotografía', ...(photo.pageUrl ? { link: photo.pageUrl } : {}) });
    if (photo.author) runs.push({ text: ` · ${photo.author}` });
    if (license) runs.push({ text: ` · ${license}`, ...(photo.licenseUrl ? { link: photo.licenseUrl } : {}) });
    if (photo.modified) runs.push({ text: ' · Imagen modificada (redimensionada)' });
    if (photo.additionalRightsWarning) runs.push({ text: ` · ${photo.additionalRightsWarning}` });
    return [{ text: runs, style: 'credit', color: theme.muted, margin: [0, 1, 0, 2] } as Content];
  });
  const wikiCredits = model.credits.filter(credit => credit.kind === 'wikipedia').map(credit => ({ text: [
    { text: `${credit.title}: ${credit.attribution} · ${credit.license} · `, color: theme.muted },
    { text: 'Artículo original', link: credit.sourceUrl, color: theme.muted, decoration: 'underline' },
    { text: ' · ' },
    { text: 'Licencia', link: credit.licenseUrl, color: theme.muted, decoration: 'underline' },
  ], style: 'credit', margin: [0, 1, 0, 2] } as Content));
  if (!photoCredits.length && !wikiCredits.length) return [];
  return [
    { text: 'Créditos y fuentes', style: 'small', bold: true, color: theme.muted, margin: [0, 7, 0, 2] } as Content,
    ...photoCredits,
    ...wikiCredits,
  ];
}
export function makePdfDocument(model: ItineraryPdfModel, style: PdfStyle): TDocumentDefinitions {
  const theme = themes[style];
  const content: Content[] = opening(model, theme);
  content.push(...inclusionTable(model, theme));
  if (model.days.length) {
    for (const day of model.days) content.push(...dayContent(day, theme));
  }
  if (model.notes) content.push({ stack: [{ text: 'OBSERVACIONES', style: 'eyebrow', color: theme.muted }, { text: model.notes, style: 'body', color: theme.ink, margin: [0, 3, 0, 0] }], margin: [0, 4, 0, 6] } as Content);
  if (model.price) content.push({ stack: [
    { text: 'Precio del viaje', style: 'sectionHeading', color: theme.ink, margin: [0, theme.premium ? 2 : 6, 0, 0] },
    priceBlock(model, theme)!,
  ] } as Content);
  content.push(...attributionContent(model, theme));
  const header = (_page: number, _total: number, pageSize: { width: number }): Content => ({
    stack: [{ canvas: [{ type: 'line', x1: 0, y1: 0, x2: pageSize.width - points(30), y2: 0, lineWidth: 0.4, lineColor: theme.line }] }],
    margin: [points(15), points(9), points(15), 0],
  } as Content);
  const footer = (page: number, total: number): Content => ({
    columns: [
      { text: model.agent ? `Preparado por ${model.agent}` : model.agency || 'Propuesta de viaje', fontSize: 7.5, color: theme.muted },
      { text: `${page} / ${total}`, fontSize: 8, bold: true, color: theme.accent, alignment: 'right' },
    ],
    margin: [points(15), 0, points(15), points(8)],
  } as Content);
  return {
    pageSize: 'A4', pageOrientation: 'portrait', pageMargins: [points(15), points(15), points(15), points(16)],
    defaultStyle: { font: 'Roboto', fontSize: 9.5, color: theme.ink }, styles: styles(theme), content,
    ...(theme.premium ? { background: { canvas: [{ type: 'rect', x: 0, y: 0, w: points(210), h: points(297), color: '#FCFAF5' }] } } : {}),
    header, footer,
    // Daily blocks already keep their heading and body together; natural flow
    // avoids unnecessary page breaks before short late itinerary days.
    info: { title: model.title, author: model.agency || 'Generador de Itinerarios', subject: 'Itinerario de viaje', keywords: 'itinerario, viaje, propuesta' },
  };
}
export function getPdfTheme(style: PdfStyle): PdfTheme { return themes[style]; }
