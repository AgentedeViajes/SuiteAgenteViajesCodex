import type { TDocumentDefinitions } from 'pdfmake/interfaces';
import { makePdfFileName } from './model';
import type { ItineraryPdfModel, PdfStyle } from './model';
import { makePdfDocument } from './document';

export type GeneratedPdf = { blob: Blob; fileName: string; size: number };
type PdfMakeApi = typeof import('pdfmake/build/pdfmake');
let enginePromise: Promise<PdfMakeApi> | undefined;
let serifFontsPromise: Promise<void> | undefined;

function loadPdfMake(): Promise<PdfMakeApi> {
  enginePromise ??= Promise.all([
    import('pdfmake/build/pdfmake'),
    import('pdfmake/build/vfs_fonts'),
  ]).then(([pdfMakeModule, fontModule]) => {
    const pdfMake = (pdfMakeModule as unknown as { default: PdfMakeApi }).default;
    pdfMake.addVirtualFileSystem(fontModule.default);
    pdfMake.addFonts({
      Roboto: { normal: 'Roboto-Regular.ttf', bold: 'Roboto-Medium.ttf', italics: 'Roboto-Italic.ttf', bolditalics: 'Roboto-MediumItalic.ttf' },
    });
    return pdfMake;
  }).catch(error => {
    enginePromise = undefined;
    throw error;
  });
  return enginePromise;
}

async function loadSerifFonts(pdfMake: PdfMakeApi): Promise<void> {
  serifFontsPromise ??= Promise.all([
    import('../assets/fonts/NotoSerif-Regular.ttf?inline'),
    import('../assets/fonts/NotoSerif-Bold.ttf?inline'),
  ]).then(([regular, bold]) => {
    const base64 = (dataUrl: string) => {
      const comma = dataUrl.indexOf(',');
      if (comma < 0) throw new Error('No se pudo cargar la tipografía local del documento.');
      return dataUrl.slice(comma + 1);
    };
    pdfMake.addVirtualFileSystem({
      'NotoSerif-Regular.ttf': base64(regular.default),
      'NotoSerif-Bold.ttf': base64(bold.default),
    });
    pdfMake.addFonts({
      NotoSerif: { normal: 'NotoSerif-Regular.ttf', bold: 'NotoSerif-Bold.ttf', italics: 'NotoSerif-Regular.ttf', bolditalics: 'NotoSerif-Bold.ttf' },
    });
  }).catch(error => {
    serifFontsPromise = undefined;
    throw error;
  });
  await serifFontsPromise;
}

export async function generateItineraryPdf(model: ItineraryPdfModel, style: PdfStyle): Promise<GeneratedPdf> {
  const pdfMake = await loadPdfMake();
  if (style === 'premium') await loadSerifFonts(pdfMake);
  const definition: TDocumentDefinitions = makePdfDocument(model, style);
  const blob = await pdfMake.createPdf(definition).getBlob();
  return { blob, fileName: makePdfFileName(model.title, style), size: blob.size };
}
