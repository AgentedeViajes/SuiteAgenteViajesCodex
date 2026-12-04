import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { DestinationPhoto, Trip } from '../domain';
import type { DayOverride, Timeline } from '../engine/timeline';
import { buildItineraryPdfModel } from '../pdf/model';
import type { PdfStyle } from '../pdf/model';
import { generateItineraryPdf } from '../pdf/generate';
import { navigatePdfPreviewTab, reservePdfPreviewTab, trackPdfPreviewTab } from '../pdf/previewWindow';
import type { PdfPreviewTab } from '../pdf/previewWindow';
import { processLocalImage, processedImageAsPhoto } from '../services/imageProcessing';

const options: Array<{ id: PdfStyle; title: string; description: string }> = [
  { id: 'classic', title: 'Clásico profesional', description: 'Sobrio, claro y de bajo consumo de tinta.' },
  { id: 'catalog', title: 'Catálogo turístico', description: 'Fotografías protagonistas y acento bordó.' },
  { id: 'premium', title: 'Premium editorial', description: 'Serif elegante, marino y detalles dorados.' },
];

function formatBytes(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function PdfGeneratorPanel({ trip, timeline, overrides, preserveStale }: { trip: Trip; timeline: Timeline; overrides: Record<string, DayOverride>; preserveStale: Record<string, boolean> }) {
  const [style, setStyle] = useState<PdfStyle>('catalog');
  const [busyAction, setBusyAction] = useState<'preview' | 'download' | null>(null);
  const [error, setError] = useState('');
  const [warningOpen, setWarningOpen] = useState(false);
  const [fileName, setFileName] = useState('');
  const [fileSize, setFileSize] = useState(0);
  const [selectedCover, setSelectedCover] = useState<DestinationPhoto>();
  const [coverError, setCoverError] = useState('');
  const [coverRightsConfirmed, setCoverRightsConfirmed] = useState(false);
  const busyRef = useRef(false);
  const inputRef = useRef({ trip, timeline, overrides, preserveStale, style, selectedCover });
  const [outputSource, setOutputSource] = useState<typeof inputRef.current | null>(null);
  useLayoutEffect(() => { inputRef.current = { trip, timeline, overrides, preserveStale, style, selectedCover }; }, [trip, timeline, overrides, preserveStale, style, selectedCover]);
  const outputIsCurrent = outputSource?.trip === trip && outputSource.timeline === timeline && outputSource.overrides === overrides && outputSource.preserveStale === preserveStale && outputSource.style === style && outputSource.selectedCover === selectedCover;
  const shownFileName = outputIsCurrent ? fileName : '';
  const shownFileSize = outputIsCurrent ? fileSize : 0;
  const errors = useMemo(() => timeline.issues.filter(issue => issue.severity === 'error'), [timeline.issues]);
  const warnings = useMemo(() => timeline.issues.filter(issue => issue.severity === 'warning'), [timeline.issues]);

  const clearPreview = () => {
    setOutputSource(null);
    setFileName('');
    setFileSize(0);
  };

  const chooseStyle = (next: PdfStyle) => {
    if (next === style) return;
    setStyle(next);
    setError('');
    clearPreview();
  };

  const chooseCover = (id: string) => {
    const photos = trip.cities.flatMap(city => city.destinationPhotos ?? []);
    setSelectedCover(id ? photos.find(photo => photo.id === id) : undefined);
    setCoverError('');
    clearPreview();
  };

  const uploadCover = async (file?: File) => {
    if (!file) return;
    if (!coverRightsConfirmed) { setCoverError('Confirma que tienes los derechos necesarios para utilizar esta fotografía.'); return; }
    try {
      const image = await processLocalImage(file);
      const photo = processedImageAsPhoto(image, { id: `cover-${crypto.randomUUID()}`, source: 'local', title: file.name, author: '', license: 'Derechos de uso confirmados por el usuario', licenseVersion: '', licenseUrl: '', pageUrl: '', attribution: '', rightsConfirmed: true });
      setSelectedCover(photo);
      setCoverError('');
      clearPreview();
    } catch (uploadError) {
      setCoverError(uploadError instanceof Error ? uploadError.message : 'No se pudo procesar la fotografía.');
    }
  };

  const generate = async (action: 'preview' | 'download') => {
    if (busyRef.current) return;
    if (errors.length) { setError('Corregí los errores cronológicos marcados antes de generar el PDF.'); return; }
    // Reserve the tab while Safari/Chrome can still associate it with this click.
    const previewTab = action === 'preview'
      ? reservePdfPreviewTab(() => window.open('about:blank', '_blank') as PdfPreviewTab | null)
      : null;
    if (action === 'preview' && !previewTab) {
      setError('El navegador bloqueó la nueva pestaña. Permití ventanas emergentes para este sitio o usá Descargar PDF.');
      return;
    }
    if (previewTab) trackPdfPreviewTab(previewTab);
    const source = inputRef.current;
    busyRef.current = true;
    setBusyAction(action);
    setError('');
    try {
      const model = buildItineraryPdfModel(source.trip, source.timeline, source.overrides, source.preserveStale, source.selectedCover);
      const generated = await generateItineraryPdf(model, source.style);
      const latest = inputRef.current;
      if (latest.trip !== source.trip || latest.timeline !== source.timeline || latest.overrides !== source.overrides || latest.preserveStale !== source.preserveStale || latest.style !== source.style || latest.selectedCover !== source.selectedCover) {
        previewTab?.close();
        return;
      }
      setOutputSource(source);
      const url = URL.createObjectURL(generated.blob);
      setFileName(generated.fileName);
      setFileSize(generated.size);
      if (action === 'preview') {
        if (!previewTab || !navigatePdfPreviewTab(previewTab, url)) {
          URL.revokeObjectURL(url);
          previewTab?.close();
          setError('No se pudo abrir la vista previa. Volvé a intentarlo o descargá el PDF.');
          return;
        }
        trackPdfPreviewTab(previewTab, url);
      } else {
        const link = document.createElement('a');
        link.href = url;
        link.download = generated.fileName;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (generationError) {
      previewTab?.close();
      setError(generationError instanceof Error ? generationError.message : 'No se pudo generar el PDF. El itinerario sigue disponible en pantalla.');
    } finally {
      busyRef.current = false;
      setBusyAction(null);
    }
  };

  return <section className="pdf-generator" aria-labelledby="pdf-generator-title">
    <div className="pdf-generator-heading"><div><h3 id="pdf-generator-title">Generación del PDF</h3><p>Elegí un diseño para esta propuesta. Los tres usan los mismos datos.</p></div>{shownFileSize > 0 && <span className="pdf-file-size">{formatBytes(shownFileSize)}</span>}</div>
    {warnings.length > 0 && <div className="pdf-warning"><button type="button" className="pdf-warning-toggle" onClick={() => setWarningOpen(value => !value)} aria-expanded={warningOpen}>Hay {warnings.length} {warnings.length === 1 ? 'aviso cronológico' : 'avisos cronológicos'} · se puede continuar <span>{warningOpen ? '−' : '+'}</span></button>{warningOpen && <ul>{warnings.map(issue => <li key={`${issue.code}-${issue.entityId ?? ''}`}>{issue.message}</li>)}</ul>}</div>}
    {errors.length > 0 && <div className="pdf-errors" role="alert"><b>No se puede generar hasta corregir estos datos:</b><ul>{errors.map(issue => <li key={`${issue.code}-${issue.entityId ?? ''}`}>{issue.message}</li>)}</ul></div>}
    <div className="pdf-style-options" role="radiogroup" aria-label="Diseño del PDF">{options.map(option => <button type="button" role="radio" aria-checked={style === option.id} disabled={busyAction !== null} key={option.id} className={`pdf-style-option ${style === option.id ? 'selected' : ''}`} onClick={() => chooseStyle(option.id)}><span className={`pdf-style-thumb ${option.id}`} aria-hidden="true"><i /><i /><i /><b /></span><span className="pdf-style-copy"><b>{option.title}</b><small>{option.description}</small></span>{style === option.id && <span className="pdf-style-check" aria-hidden="true">✓</span>}</button>)}</div>
    <div className="pdf-cover-selector"><label htmlFor="pdf-cover-photo">Fotografía de portada</label><select id="pdf-cover-photo" value={selectedCover?.id ?? ''} onChange={event => chooseCover(event.target.value)}><option value="">Automática · primera foto seleccionada</option>{trip.cities.flatMap(city => (city.destinationPhotos ?? []).map(photo => <option key={photo.id} value={photo.id}>{city.name || 'Destino'} · {photo.title.replace(/^File:/i, '')}</option>))}{selectedCover?.source === 'local' && selectedCover.id.startsWith('cover-') && <option value={selectedCover.id}>Fotografía propia · {selectedCover.title}</option>}</select><label className="pdf-cover-upload">Cargar fotografía propia (JPG, PNG o WebP; máximo 15 MB)<input type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" disabled={busyAction !== null} onChange={event => { void uploadCover(event.target.files?.[0]); event.currentTarget.value = ''; }} /></label><label className="pdf-cover-rights"><input type="checkbox" checked={coverRightsConfirmed} onChange={event => setCoverRightsConfirmed(event.target.checked)} /> Confirmo que tengo derechos para utilizar la fotografía propia.</label>{coverError && <span className="pdf-generation-error" role="alert">{coverError}</span>}</div>
    <div className="pdf-generator-actions"><button type="button" className="button button-light" disabled={busyAction !== null || errors.length > 0} onClick={() => void generate('preview')}>{busyAction === 'preview' ? 'Generando vista previa…' : 'Vista previa del PDF'}</button><button type="button" className="button button-primary" disabled={busyAction !== null || errors.length > 0} onClick={() => void generate('download')}>{busyAction === 'download' ? 'Generando…' : 'Descargar PDF'}</button></div>
    {error && <div className="pdf-generation-error" role="alert">{error}</div>}
    {shownFileName && <div className="pdf-ready" role="status">Documento listo: <b>{shownFileName}</b> · {formatBytes(shownFileSize)}</div>}
  </section>;
}
