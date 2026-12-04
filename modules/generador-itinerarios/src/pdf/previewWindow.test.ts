import { describe, expect, it, vi } from 'vitest';
import { disposePdfPreviews, navigatePdfPreviewTab, releaseClosedPdfPreviews, reservePdfPreviewTab } from './previewWindow';
import type { PdfPreviewTab } from './previewWindow';

function fakePreviewTab(): PdfPreviewTab {
  return {
    closed: false,
    opener: null,
    document: { title: '', body: { textContent: '', style: { cssText: '' } } } as unknown as Document,
    location: { replace: vi.fn() },
    close: vi.fn(),
  };
}

describe('reserva de vista previa PDF', () => {
  it('abre y prepara una pestaña antes de que empiece el trabajo asíncrono', async () => {
    const tab = fakePreviewTab();
    const events: string[] = [];
    const reserved = reservePdfPreviewTab(() => { events.push('open'); return tab; });
    await Promise.resolve().then(() => events.push('pdf listo'));
    expect(reserved).toBe(tab);
    expect(events).toEqual(['open', 'pdf listo']);
    expect(tab.opener).toBeNull();
    expect(tab.document.title).toBe('Generando vista previa');
    expect(tab.document.body.textContent).toContain('Generando vista previa');
  });

  it('identifica una pestaña emergente bloqueada', () => {
    expect(reservePdfPreviewTab(() => null)).toBeNull();
  });

  it('navega a la URL del PDF y detecta una pestaña cerrada', () => {
    const tab = fakePreviewTab();
    expect(navigatePdfPreviewTab(tab, 'blob:http://localhost/pdf')).toBe(true);
    expect(tab.location.replace).toHaveBeenCalledWith('blob:http://localhost/pdf');
    tab.closed = true;
    expect(navigatePdfPreviewTab(tab, 'blob:http://localhost/otro')).toBe(false);
  });

  it('libera URLs Blob al cerrar las pestañas de vista previa', () => {
    const tab = fakePreviewTab();
    const previews = new Map<PdfPreviewTab, string | undefined>([[tab, 'blob:pdf']]);
    const revoke = vi.fn();
    tab.closed = true;
    expect(releaseClosedPdfPreviews(previews, revoke)).toBe(1);
    expect(revoke).toHaveBeenCalledWith('blob:pdf');
    expect(previews.size).toBe(0);
  });

  it('mantiene vistas previas consecutivas independientes', () => {
    const first = fakePreviewTab(); const second = fakePreviewTab();
    const firstTab = reservePdfPreviewTab(() => first);
    const secondTab = reservePdfPreviewTab(() => second);
    expect(navigatePdfPreviewTab(firstTab!, 'blob:first')).toBe(true);
    expect(navigatePdfPreviewTab(secondTab!, 'blob:second')).toBe(true);
    expect(first.location.replace).toHaveBeenCalledWith('blob:first');
    expect(second.location.replace).toHaveBeenCalledWith('blob:second');
  });

  it('cierra pestañas y libera sus URLs al reiniciar el itinerario', () => {
    const tab = fakePreviewTab();
    const previews = new Map<PdfPreviewTab, string | undefined>([[tab, 'blob:previous-trip']]);
    const revoke = vi.fn();
    expect(disposePdfPreviews(previews, revoke, true)).toBe(1);
    expect(tab.close).toHaveBeenCalledOnce();
    expect(revoke).toHaveBeenCalledWith('blob:previous-trip');
    expect(previews.size).toBe(0);
  });

  it('cierra una pestaña reservada si se reinicia antes de terminar la generación', () => {
    const tab = fakePreviewTab();
    const previews = new Map<PdfPreviewTab, string | undefined>([[tab, undefined]]);
    const revoke = vi.fn();
    expect(disposePdfPreviews(previews, revoke, true)).toBe(1);
    expect(tab.close).toHaveBeenCalledOnce();
    expect(revoke).not.toHaveBeenCalled();
    expect(previews.size).toBe(0);
  });
});
