export interface PdfPreviewTab {
  closed: boolean;
  opener: Window | null;
  document: Document;
  location: Pick<Location, 'replace'>;
  close(): void;
}

const openPdfPreviews = new Map<PdfPreviewTab, string | undefined>();
let cleanupTimer: number | undefined;

export function trackPdfPreviewTab(tab: PdfPreviewTab, url?: string): void {
  openPdfPreviews.set(tab, url);
  if (cleanupTimer === undefined && typeof window !== 'undefined') {
    cleanupTimer = window.setInterval(() => {
      releaseClosedPdfPreviews(openPdfPreviews, URL.revokeObjectURL);
      if (openPdfPreviews.size === 0 && cleanupTimer !== undefined) {
        window.clearInterval(cleanupTimer);
        cleanupTimer = undefined;
      }
    }, 1500);
  }
}

export function closePdfPreviewTabs(): number {
  const count = disposePdfPreviews(openPdfPreviews, URL.revokeObjectURL, true);
  if (cleanupTimer !== undefined) {
    window.clearInterval(cleanupTimer);
    cleanupTimer = undefined;
  }
  return count;
}

export function reservePdfPreviewTab(openWindow: () => PdfPreviewTab | null): PdfPreviewTab | null {
  let tab: PdfPreviewTab | null = null;
  try {
    tab = openWindow();
    if (!tab) return null;
    tab.opener = null;
    tab.document.title = 'Generando vista previa';
    tab.document.body.textContent = 'Generando vista previa del PDF…';
    tab.document.body.style.cssText = 'font: 16px system-ui,sans-serif;color:#334155;padding:2rem';
    return tab;
  } catch {
    try { tab?.close(); } catch { /* Ignore a tab that the browser already closed. */ }
    return null;
  }
}

export function navigatePdfPreviewTab(tab: PdfPreviewTab, url: string): boolean {
  try {
    if (tab.closed) return false;
    tab.location.replace(url);
    return true;
  } catch {
    return false;
  }
}

export function releaseClosedPdfPreviews(previews: Map<PdfPreviewTab, string | undefined>, revoke: (url: string) => void): number {
  let released = 0;
  for (const [tab, url] of previews) {
    let isClosed = true;
    try { isClosed = tab.closed; } catch { /* A window that cannot be inspected is treated as closed. */ }
    if (isClosed) {
      if (url) revoke(url);
      previews.delete(tab);
      released += 1;
    }
  }
  return released;
}

export function disposePdfPreviews(previews: Map<PdfPreviewTab, string | undefined>, revoke: (url: string) => void, closeTabs: boolean): number {
  let disposed = 0;
  for (const [tab, url] of previews) {
    if (closeTabs) {
      try { tab.close(); } catch { /* Ignore tabs already closed by the browser. */ }
    }
    if (url) revoke(url);
    previews.delete(tab);
    disposed += 1;
  }
  return disposed;
}
