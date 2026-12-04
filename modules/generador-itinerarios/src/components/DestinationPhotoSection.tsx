import { useEffect, useRef, useState } from 'react';
import type { City, DestinationPhoto } from '../domain';
import { destinationPhotoKey, addDestinationPhoto, removeDestinationPhoto, reorderDestinationPhoto, setPrimaryDestinationPhoto } from '../services/photoSelection';
import { downloadCommonsPhoto, formatCommonsLicenseLabel, searchCommonsPhotos } from '../services/commons';
import type { CommonsPhotoSuggestion } from '../services/commons';
import { processLocalImage, processedImageAsPhoto } from '../services/imageProcessing';
import { destinationIdentity } from '../services/destinationIdentity';

function errorMessage(error: unknown): string { return error instanceof Error ? error.message : 'No se pudo completar la operación.'; }

export function DestinationPhotoSection({ city, update }: { city: City; update: (city: City) => void }) {
  const [extraTerms, setExtraTerms] = useState('');
  const [suggestions, setSuggestions] = useState<CommonsPhotoSuggestion[]>([]);
  const [nextOffset, setNextOffset] = useState<number>();
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'empty' | 'error'>('idle');
  const [error, setError] = useState('');
  const [operationMessage, setOperationMessage] = useState('');
  const [activePhoto, setActivePhoto] = useState<CommonsPhotoSuggestion>();
  const [expandedPhoto, setExpandedPhoto] = useState<DestinationPhoto>();
  const [unavailableIds, setUnavailableIds] = useState<string[]>([]);
  const [loadingPhotoId, setLoadingPhotoId] = useState('');
  const [uploadRightsConfirmed, setUploadRightsConfirmed] = useState(false);
  const [uploadAuthor, setUploadAuthor] = useState('');
  const [open, setOpen] = useState(false);
  const searchController = useRef<AbortController | null>(null);
  const downloadController = useRef<AbortController | null>(null);
  const sequence = useRef(0);
  const identity = destinationIdentity(city.destinationId, city.name, city.country);
  const identityRef = useRef(identity);
  const cityRef = useRef(city);
  const previousIdentity = useRef(identity);
  const photos = city.destinationPhotos ?? [];
  const currentPhotoKey = destinationPhotoKey(city.destinationId, city.name, city.country);
  const needsReview = photos.length > 0 && Boolean(city.photoDestinationKey) && city.photoDestinationKey !== currentPhotoKey;

  useEffect(() => {
    identityRef.current = identity;
    cityRef.current = city;
  });

  useEffect(() => {
    if (previousIdentity.current === identity) return;
    previousIdentity.current = identity;
    searchController.current?.abort();
    setSuggestions([]);
    setNextOffset(undefined);
    setStatus('idle');
    setError('');
    setExtraTerms('');
    setUnavailableIds([]);
  }, [identity]);

  useEffect(() => () => {
    searchController.current?.abort();
    downloadController.current?.abort();
  }, []);

  const commitPhotos = (next: DestinationPhoto[], photoKey?: string) => {
    const latest = cityRef.current;
    update({ ...latest, destinationPhotos: next, photoDestinationKey: next.length ? (photoKey ?? latest.photoDestinationKey ?? currentPhotoKey) : undefined });
  };

  const search = async (offset = 0, append = false) => {
    searchController.current?.abort();
    const controller = new AbortController();
    searchController.current = controller;
    const requestSequence = ++sequence.current;
    const requestIdentity = identityRef.current;
    setStatus('loading');
    setError('');
    if (!append) { setSuggestions([]); setNextOffset(undefined); }
    try {
      const result = await searchCommonsPhotos(cityRef.current, extraTerms, offset, controller.signal);
      if (controller.signal.aborted || requestSequence !== sequence.current || requestIdentity !== identityRef.current) return;
      setSuggestions(result.suggestions);
      setNextOffset(result.nextOffset);
      setStatus(result.suggestions.length ? 'ready' : 'empty');
    } catch (requestError) {
      if (controller.signal.aborted || requestSequence !== sequence.current) return;
      setError(errorMessage(requestError));
      setStatus('error');
    }
  };

  const selectCommonsPhoto = async (suggestion: CommonsPhotoSuggestion) => {
    if (!suggestion.licenseCompatible) { setOperationMessage('La licencia o sus metadatos no permiten seleccionar esta fotografía.'); return; }
    const latest = cityRef.current;
    const existing = latest.destinationPhotos ?? [];
    if (existing.some(photo => photo.id === suggestion.id)) { commitPhotos(removeDestinationPhoto(existing, suggestion.id)); setOperationMessage('Fotografía quitada de la selección.'); return; }
    if (existing.length >= 3) { setOperationMessage('Puedes seleccionar hasta tres fotografías por destino.'); return; }
    if (loadingPhotoId) return;
    const startIdentity = identityRef.current;
    const controller = new AbortController();
    downloadController.current?.abort();
    downloadController.current = controller;
    setLoadingPhotoId(suggestion.id);
    setOperationMessage('Cargando y optimizando la fotografía seleccionada…');
    try {
      const downloaded = await downloadCommonsPhoto(suggestion, controller.signal);
      if (controller.signal.aborted || identityRef.current !== startIdentity) return;
      const photo = processedImageAsPhoto(downloaded.image, downloaded.photo);
      const current = cityRef.current.destinationPhotos ?? [];
      const updated = addDestinationPhoto(current, photo);
      if (updated === current) { setOperationMessage('La selección alcanzó el máximo de tres fotografías.'); return; }
      commitPhotos(updated);
      setOperationMessage('Fotografía seleccionada y disponible temporalmente sin conexión.');
    } catch (requestError) {
      if (!controller.signal.aborted) setOperationMessage(`No se pudo cargar la fotografía: ${errorMessage(requestError)}`);
    } finally {
      if (downloadController.current === controller) downloadController.current = null;
      setLoadingPhotoId('');
    }
  };

  const uploadOwnPhoto = async (file?: File) => {
    if (!file) return;
    if (!uploadRightsConfirmed) { setOperationMessage('Confirma primero que tienes los derechos necesarios para utilizar esta fotografía.'); return; }
    if ((cityRef.current.destinationPhotos ?? []).length >= 3) { setOperationMessage('Puedes seleccionar hasta tres fotografías por destino.'); return; }
    setOperationMessage('Validando y optimizando la fotografía propia…');
    try {
      const image = await processLocalImage(file);
      const latest = cityRef.current;
      const photo = processedImageAsPhoto(image, {
        id: `local-${crypto.randomUUID()}`, source: 'local', title: file.name, author: uploadAuthor.trim() || 'Autoría declarada por la agencia',
        license: 'Derechos de uso confirmados por el usuario', licenseVersion: '', licenseUrl: '', pageUrl: '', attribution: `${file.name} · ${uploadAuthor.trim() || 'Fotografía propia'} · derechos de uso confirmados por el usuario`, rightsConfirmed: true,
      });
      const updated = addDestinationPhoto(latest.destinationPhotos ?? [], photo);
      if (updated === (latest.destinationPhotos ?? [])) { setOperationMessage('Puedes seleccionar hasta tres fotografías por destino.'); return; }
      commitPhotos(updated);
      setOperationMessage('Fotografía propia optimizada y guardada solo en memoria.');
    } catch (uploadError) {
      setOperationMessage(errorMessage(uploadError));
    }
  };

  const handleNameReview = (action: 'keep' | 'replace' | 'clear') => {
    const latest = cityRef.current;
    if (action === 'clear') commitPhotos([]);
    else if (action === 'keep') commitPhotos(latest.destinationPhotos ?? [], destinationPhotoKey(latest.destinationId, latest.name, latest.country));
    else {
      commitPhotos([]);
      setExtraTerms('');
      setSuggestions([]);
      setStatus('idle');
      setOperationMessage('Fotografías anteriores eliminadas. Busca nuevas imágenes para este destino.');
    }
  };

  const toggleSelection = (suggestion: CommonsPhotoSuggestion) => {
    if ((cityRef.current.destinationPhotos ?? []).some(photo => photo.id === suggestion.id)) {
      commitPhotos(removeDestinationPhoto(cityRef.current.destinationPhotos ?? [], suggestion.id));
      setOperationMessage('Fotografía quitada de la selección.');
    } else void selectCommonsPhoto(suggestion);
  };

  return <details className="photo-section" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary><span><b>Fotografías del destino</b><small>{photos.length} de 3 fotografías seleccionadas</small></span><span className="chevron">⌄</span></summary>
    <div className="photo-section-body">
      {needsReview && <div className="photo-review" role="status"><b>Las fotografías seleccionadas podrían no corresponder con “{city.name}”.</b><span>Al cambiar el destino, revisa si quieres mantener las fotografías anteriores.</span><div><button type="button" className="button button-light button-small" onClick={() => handleNameReview('keep')}>Conservar fotografías</button><button type="button" className="button button-light button-small" onClick={() => handleNameReview('clear')}>Eliminar fotografías</button><button type="button" className="button button-small button-primary" onClick={() => handleNameReview('replace')}>Eliminar y buscar reemplazos</button></div></div>}
      {photos.length > 0 && <div className="selected-photo-grid">{photos.map((photo, index) => <article className="selected-photo" key={photo.id}><button type="button" className="photo-preview-button" aria-label={`Ampliar ${photo.title}`} onClick={() => setExpandedPhoto(photo)}><img src={photo.dataUrl} alt={photo.title} /></button><span className="selected-photo-role">{index === 0 ? 'Principal' : `Complementaria ${index + 1}`}</span><b>{photo.title}</b><small>{photo.author || 'Autoría no indicada'} · {photo.license}</small>{photo.modified && <small>Redimensionada y optimizada, sin recorte.</small>}{photo.source === 'commons' && /by-sa/i.test(photo.license) && photo.modified && <small className="photo-rights-warning">Esta adaptación requiere conservar una licencia CC BY-SA compatible y señalar los cambios al redistribuirla.</small>}{photo.additionalRightsWarning && <small className="photo-rights-warning">{photo.additionalRightsWarning}</small>}<div className="selected-photo-actions"><button type="button" className="card-action" aria-label={`Mover ${photo.title} arriba`} disabled={index === 0} onClick={() => commitPhotos(reorderDestinationPhoto(cityRef.current.destinationPhotos ?? [], photo.id, -1))}>↑</button><button type="button" className="card-action" aria-label={`Mover ${photo.title} abajo`} disabled={index === photos.length - 1} onClick={() => commitPhotos(reorderDestinationPhoto(cityRef.current.destinationPhotos ?? [], photo.id, 1))}>↓</button>{index > 0 && <button type="button" className="text-button" onClick={() => commitPhotos(setPrimaryDestinationPhoto(cityRef.current.destinationPhotos ?? [], photo.id))}>Hacer principal</button>}<button type="button" className="text-button danger" onClick={() => commitPhotos(removeDestinationPhoto(cityRef.current.destinationPhotos ?? [], photo.id))}>Eliminar</button>{photo.pageUrl && <a href={photo.pageUrl} target="_blank" rel="noreferrer">Original ↗</a>}{photo.licenseUrl && <a href={photo.licenseUrl} target="_blank" rel="noreferrer">Licencia ↗</a>}</div></article>)}</div>}
      <div className="photo-search-controls"><label className="field"><span>Términos adicionales para la búsqueda</span><input value={extraTerms} onChange={event => setExtraTerms(event.target.value.slice(0, 120))} maxLength={120} placeholder="Ej. atardecer, fachada, costa" /></label><div className="photo-search-buttons"><button type="button" className="button button-primary button-small" disabled={!city.name.trim() || status === 'loading'} onClick={() => void search()}>{status === 'loading' ? 'Buscando fotografías…' : 'Buscar fotografías'}</button>{nextOffset !== undefined && <button type="button" className="button button-light button-small" disabled={status === 'loading'} onClick={() => void search(nextOffset)}>Nuevas sugerencias</button>}</div><small>Se buscan solo el destino, el país, sus alias y palabras clave. No se envían pasajeros, hoteles, precios ni fechas.</small></div>
      {status === 'loading' && <div className="photo-status" role="status">Buscando fotografías en Wikimedia Commons…</div>}
      {status === 'empty' && <div className="photo-status">No se encontraron fotografías adecuadas con esos términos. Prueba otras palabras.</div>}
      {status === 'error' && <div className="photo-status error" role="alert">Error de conexión: {error}<button type="button" className="text-button" onClick={() => void search()}>Reintentar</button></div>}
      {status === 'ready' && <div className="photo-results" aria-label="Fotografías sugeridas">{suggestions.map(suggestion => {
        const isSelected = photos.some(photo => photo.id === suggestion.id);
        const unavailable = unavailableIds.includes(suggestion.id);
        return <article className={`photo-result ${suggestion.licenseCompatible ? '' : 'incompatible'}`} key={suggestion.id}>
          {unavailable ? <div className="photo-unavailable">Fotografía no disponible</div> : <button type="button" className="photo-preview-button" aria-label={`Ampliar ${suggestion.title}`} onClick={() => setActivePhoto(suggestion)}><img loading="lazy" src={suggestion.thumbnailUrl} alt={suggestion.title} onError={() => setUnavailableIds(current => current.includes(suggestion.id) ? current : [...current, suggestion.id])} /></button>}
          <b>{suggestion.title}</b><small>{suggestion.author || 'Autor no identificado'}</small><small>{formatCommonsLicenseLabel(suggestion.license, suggestion.licenseVersion)}</small>
          {suggestion.additionalRightsWarning && <small className="photo-rights-warning">{suggestion.additionalRightsWarning}</small>}
          {!suggestion.licenseCompatible && <small className="license-incompatible">Licencia incompatible: {suggestion.incompatibilityReason}</small>}
          <div className="photo-result-links"><a href={suggestion.pageUrl} target="_blank" rel="noreferrer">Wikimedia Commons ↗</a>{suggestion.licenseUrl && <a href={suggestion.licenseUrl} target="_blank" rel="noreferrer">Licencia ↗</a>}</div>
          <button type="button" className={`button button-small ${isSelected ? 'button-light' : 'button-primary'}`} disabled={!suggestion.licenseCompatible || Boolean(loadingPhotoId) || unavailable} onClick={() => toggleSelection(suggestion)}>{loadingPhotoId === suggestion.id ? 'Cargando…' : isSelected ? 'Quitar selección' : suggestion.licenseCompatible ? 'Seleccionar fotografía' : 'Licencia incompatible'}</button>
        </article>;
      })}</div>}
      {suggestions.length > 0 && status === 'ready' && !suggestions.some(item => item.licenseCompatible) && <div className="photo-status">Las sugerencias disponibles tienen licencias incompatibles o metadatos incompletos. Solicita otras sugerencias.</div>}
      {operationMessage && <div className="photo-operation" role="status">{operationMessage}</div>}
      <div className="own-photo-controls"><div><b>Fotografía propia</b><small>JPG, JPEG, PNG o WebP · máximo 15 MB por archivo; optimización hasta 8 MB.</small></div><label className="check-row"><input type="checkbox" checked={uploadRightsConfirmed} onChange={event => setUploadRightsConfirmed(event.target.checked)} /><span>Confirmo que dispongo de los derechos necesarios para utilizar esta fotografía.</span></label><label className="field"><span>Autoría (opcional)</span><input value={uploadAuthor} onChange={event => setUploadAuthor(event.target.value.slice(0, 100))} placeholder="Nombre del autor" /></label><label className={`button button-light button-small own-photo-picker ${!uploadRightsConfirmed || photos.length >= 3 ? 'disabled' : ''}`}><input type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" disabled={!uploadRightsConfirmed || photos.length >= 3} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; void uploadOwnPhoto(file); }} />＋ Seleccionar fotografía propia</label></div>
      {photos.length > 0 && <button type="button" className="text-button danger clear-photos" onClick={() => commitPhotos([])}>Eliminar todas las fotografías del destino</button>}
    </div>
    {(activePhoto || expandedPhoto) && <div className="photo-lightbox" role="dialog" aria-modal="true" aria-label="Vista ampliada de fotografía" onClick={() => { setActivePhoto(undefined); setExpandedPhoto(undefined); }}><div className="photo-lightbox-content" onClick={event => event.stopPropagation()}><button type="button" className="photo-lightbox-close" aria-label="Cerrar fotografía" onClick={() => { setActivePhoto(undefined); setExpandedPhoto(undefined); }}>×</button><img src={activePhoto?.thumbnailUrl ?? expandedPhoto?.dataUrl} alt={activePhoto?.title ?? expandedPhoto?.title} /><b>{activePhoto?.title ?? expandedPhoto?.title}</b><span>{activePhoto?.author ?? expandedPhoto?.author} · {activePhoto?.license ?? expandedPhoto?.license}</span>{(activePhoto?.additionalRightsWarning ?? expandedPhoto?.additionalRightsWarning) && <span className="photo-rights-warning">{activePhoto?.additionalRightsWarning ?? expandedPhoto?.additionalRightsWarning}</span>}<div>{activePhoto?.pageUrl || expandedPhoto?.pageUrl ? <a href={activePhoto?.pageUrl ?? expandedPhoto?.pageUrl} target="_blank" rel="noreferrer">Página original en Wikimedia Commons ↗</a> : null}{activePhoto?.licenseUrl || expandedPhoto?.licenseUrl ? <a href={activePhoto?.licenseUrl ?? expandedPhoto?.licenseUrl} target="_blank" rel="noreferrer">Texto de la licencia ↗</a> : null}</div>{activePhoto && <button type="button" className="button button-primary button-small" disabled={!activePhoto.licenseCompatible || Boolean(loadingPhotoId)} onClick={() => { const selected = activePhoto; setActivePhoto(undefined); void toggleSelection(selected); }}>{activePhoto.licenseCompatible ? 'Seleccionar fotografía' : 'Licencia incompatible'}</button>}</div></div>}
  </details>;
}
