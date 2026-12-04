import { useEffect, useRef, useState } from 'react';
import type { City } from '../domain';
import { destinationNameMatches, findDestinationById } from '../library';
import { searchWikipediaDestinations } from '../services/wikipedia';
import type { WikipediaCandidate } from '../services/wikipedia';
import { destinationIdentity } from '../services/destinationIdentity';

export function WikipediaDescription({ city, onApply }: { city: City; onApply: (city: City) => void }) {
  const [candidates, setCandidates] = useState<WikipediaCandidate[]>([]);
  const [selected, setSelected] = useState<WikipediaCandidate>();
  const [status, setStatus] = useState<'idle' | 'loading' | 'results' | 'empty' | 'error'>('idle');
  const [error, setError] = useState('');
  const controller = useRef<AbortController | null>(null);
  const sequence = useRef(0);
  const identity = destinationIdentity(city.destinationId, city.name, city.country);
  const previousIdentity = useRef(identity);
  const linked = findDestinationById(city.destinationId);
  const isLibraryDestination = Boolean(linked && destinationNameMatches(city.name, linked));

  useEffect(() => {
    if (previousIdentity.current === identity) return;
    previousIdentity.current = identity;
    sequence.current += 1;
    controller.current?.abort();
    setCandidates([]);
    setSelected(undefined);
    setStatus('idle');
    setError('');
  }, [identity]);

  useEffect(() => () => controller.current?.abort(), []);

  if (isLibraryDestination) return null;

  const search = async () => {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    const requestSequence = ++sequence.current;
    setStatus('loading');
    setError('');
    setCandidates([]);
    setSelected(undefined);
    try {
      const result = await searchWikipediaDestinations(city, current.signal);
      if (requestSequence !== sequence.current || current.signal.aborted) return;
      setCandidates(result);
      setStatus(result.length ? 'results' : 'empty');
    } catch (requestError) {
      if (current.signal.aborted || requestSequence !== sequence.current) return;
      setError(requestError instanceof Error ? requestError.message : 'No se pudo consultar Wikipedia.');
      setStatus('error');
    }
  };

  const apply = () => {
    if (!selected) return;
    onApply({
      ...city,
      destinationId: undefined,
      intro: selected.introduction || selected.description,
      introAttribution: selected.attribution,
      introSourceId: undefined,
      introSourceText: undefined,
      introDestinationKey: destinationIdentity(city.destinationId, city.name, city.country),
    });
    setSelected(undefined);
  };

  return <div className="wikipedia-lookup">
    <div className="wiki-lookup-head"><span>Destino no asociado a la biblioteca</span><button type="button" className="button button-light button-small" disabled={!city.name.trim() || status === 'loading'} onClick={() => void search()}>{status === 'loading' ? 'Buscando en Wikipedia…' : 'Buscar descripción en Wikipedia'}</button></div>
    <p>La búsqueda usa únicamente el nombre del destino y el país. Puedes continuar con una descripción manual.</p>
    {status === 'empty' && <div className="wiki-status">Wikipedia no encontró un artículo geográfico adecuado. Escribe una descripción manual o revisa el nombre y el país.</div>}
    {status === 'error' && <div className="wiki-status error" role="alert">{error}<button type="button" className="text-button" onClick={() => void search()}>Reintentar</button></div>}
    {status === 'results' && <div className="wiki-results" aria-label="Posibles artículos de Wikipedia">{candidates.map(candidate => <button type="button" key={candidate.pageId} className={`wiki-result ${selected?.pageId === candidate.pageId ? 'selected' : ''}`} onClick={() => setSelected(candidate)}><strong>{candidate.title}</strong><span>{candidate.description.slice(0, 180)}{candidate.description.length > 180 ? '…' : ''}</span></button>)}</div>}
    {selected && <div className="wiki-selected"><div><b>Descripción seleccionada</b><a href={selected.articleUrl} target="_blank" rel="noreferrer">Abrir artículo original ↗</a></div><p>{selected.introduction || selected.description}</p><small>Texto de Wikipedia · {selected.attribution.license}</small><button type="button" className="button button-small button-primary" onClick={apply}>Usar esta descripción y atribución</button></div>}
  </div>;
}
