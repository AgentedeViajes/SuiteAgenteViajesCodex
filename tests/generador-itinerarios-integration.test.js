const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const appNames = (html) => [...html.matchAll(/class="tool-card[^\"]*"[^>]*data-app="([^\"]+)"/g)].map((match) => match[1]);

test('la portada ofrece 16 aplicaciones y conserva el orden de las 15 originales', () => {
  const html = read('index.html');
  const builtHtml = read('dist/index.html');
  const names = appNames(html);
  assert.equal(names.length, 16);
  assert.deepEqual(appNames(builtHtml), names);
  assert.deepEqual(names.slice(0, 15), [
    'Simplificador de Rutas Aéreas', 'Flyers y Promociones', 'Cotizador de Viajes Simples',
    'Cotizador de Viajes Múltiples', 'Cotizador con Markup', 'Rentabilidad', 'Text Fix',
    'Conversor de Monedas', 'Agenda', 'Resumen de Itinerario', 'Ventas de Free Lance',
    'Codificador/Decodificador IATA', 'Calculadora de Servicios Turísticos',
    'Editor PDF y Firmas', 'Documentacion y Agenda de Pasajeros'
  ]);
  assert.equal(names[15], 'Generador de Itinerarios');
  assert.match(html, /data-href="apps\/generador-itinerarios\/"/);
  assert.match(html, /Creá itinerarios personalizados, organizá servicios día por día y generá propuestas de viaje en PDF\./);
  assert.match(html, /data-app="Resumen de Itinerario"/);
});

test('la subaplicación se compila con base propia y no incluye integraciones de Suite', () => {
  const config = read('modules/generador-itinerarios/vite.config.ts');
  const html = read('modules/generador-itinerarios/index.html');
  const sources = fs.readdirSync(path.join(root, 'modules/generador-itinerarios/src'), { recursive: true })
    .filter((file) => typeof file === 'string' && /\.(ts|tsx)$/.test(file))
    .map((file) => read(path.join('modules/generador-itinerarios/src', file)));
  assert.match(config, /base: '\/apps\/generador-itinerarios\/'/);
  assert.match(html, /src="src\/main\.tsx"/);
  assert.doesNotMatch(sources.join('\n'), /supabase|localStorage|sessionStorage|indexedDB/i);
  assert.doesNotMatch(sources.join('\n'), /open-ai-settings|ai-client\.js/);
});

test('la salida y el cierre de la subaplicación protegen el itinerario temporal', () => {
  const app = read('modules/generador-itinerarios/src/App.tsx');
  const previewLifecycle = read('modules/generador-itinerarios/src/pdf/previewWindow.ts');
  assert.match(app, /Tenés un itinerario en curso\. Si salís de esta aplicación, perderás la información ingresada\. ¿Querés continuar\?/);
  assert.match(app, /addEventListener\('beforeunload'/);
  assert.match(app, /window\.location\.assign\('\/'\)/);
  assert.match(app, /exitConfirmedRef\.current = true/);
  assert.match(app, /if \(exitConfirmedRef\.current\) return/);
  assert.match(app, /pdfSessionRef\.current \+= 1; closePdfPreviewTabs\(\)/);
  assert.match(previewLifecycle, /URL\.revokeObjectURL/);
});
