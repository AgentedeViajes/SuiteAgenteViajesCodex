import type { DestinationPhoto } from '../domain';

export const MAX_LOCAL_PHOTO_BYTES = 15 * 1024 * 1024;
export const MAX_STORED_PHOTO_BYTES = 8 * 1024 * 1024;
export const MAX_STORED_PHOTO_DIMENSION = 1800;

export type ImageFormat = 'image/jpeg' | 'image/png' | 'image/webp';
export type ProcessedImage = { dataUrl: string; mime: ImageFormat; width: number; height: number; bytes: number; modified: boolean };

export function detectImageFormat(bytes: Uint8Array): ImageFormat | undefined {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'image/png';
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') return 'image/webp';
  return undefined;
}

export async function validateImageBlob(blob: Blob): Promise<ImageFormat> {
  if (!blob.size || blob.size > MAX_LOCAL_PHOTO_BYTES) throw new Error('El archivo debe pesar menos de 15 MB.');
  const header = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const actualType = detectImageFormat(header);
  if (!actualType) throw new Error('El contenido no corresponde a una fotografía JPG, PNG o WebP válida.');
  const declared = blob.type.toLowerCase();
  if (declared && declared !== actualType && !(declared === 'image/jpg' && actualType === 'image/jpeg')) throw new Error('El tipo declarado no coincide con el formato real de la fotografía.');
  return actualType;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la fotografía procesada.'));
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('La fotografía procesada no se pudo conservar en memoria.'));
    reader.readAsDataURL(blob);
  });
}

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('El navegador no pudo optimizar la fotografía.')), type, quality));
}

export async function processImageBlob(source: Blob): Promise<ProcessedImage> {
  await validateImageBlob(source);
  let bitmap: ImageBitmap | undefined;
  let canvas: HTMLCanvasElement | undefined;
  try {
    bitmap = await createImageBitmap(source);
    if (!bitmap.width || !bitmap.height) throw new Error('La fotografía no tiene dimensiones válidas.');
    const scale = Math.min(1, MAX_STORED_PHOTO_DIMENSION / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('El navegador no pudo preparar la fotografía.');
    context.drawImage(bitmap, 0, 0, width, height);
    const pixels = context.getImageData(0, 0, width, height).data;
    let hasTransparency = false;
    for (let index = 3; index < pixels.length; index += 4) if (pixels[index] < 255) { hasTransparency = true; break; }
    const outputType: ImageFormat = hasTransparency ? 'image/png' : 'image/jpeg';
    let optimized = await canvasBlob(canvas, outputType, outputType === 'image/jpeg' ? 0.86 : undefined);
    if (optimized.size > MAX_STORED_PHOTO_BYTES && outputType === 'image/jpeg') optimized = await canvasBlob(canvas, outputType, 0.72);
    if (optimized.size > MAX_STORED_PHOTO_BYTES) throw new Error('La fotografía optimizada todavía supera el límite de 8 MB.');
    return { dataUrl: await blobToDataUrl(optimized), mime: outputType, width, height, bytes: optimized.size, modified: true };
  } finally {
    bitmap?.close();
    if (canvas) { canvas.width = 0; canvas.height = 0; }
  }
}

export async function processLocalImage(file: File): Promise<ProcessedImage> {
  return processImageBlob(file);
}

export function processedImageAsPhoto(image: ProcessedImage, photo: Omit<DestinationPhoto, 'dataUrl' | 'mime' | 'width' | 'height' | 'modified'>): DestinationPhoto {
  return { ...photo, dataUrl: image.dataUrl, mime: image.mime, width: image.width, height: image.height, modified: image.modified };
}
