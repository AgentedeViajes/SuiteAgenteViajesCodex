# Generador de Itinerarios

Aplicación web independiente para crear itinerarios y propuestas turísticas. Usa React, TypeScript y Vite; los documentos se generan en el navegador con pdfmake.

## Ejecutar en local

Requiere Node.js y npm.

```sh
npm install
npm run dev
```

Abrí la dirección local que informa Vite, normalmente `http://localhost:5173/`.

## Arquitectura

- `src/domain.ts`: modelos en memoria para agencia, vuelos, ciudades, servicios, textos y fotografías.
- `src/engine/`: fechas de calendario sin conversión de zonas horarias y cálculo del itinerario.
- `src/library/`: biblioteca JSON europea de 146 destinos, reconocimiento de alias y edición de introducciones.
- `src/services/`: clientes de Wikipedia y Wikimedia Commons, caché temporal acotada, validación de licencias, procesamiento y selección de fotografías.
- `src/components/`: formulario, búsquedas de destino y fotografía, y controles de generación PDF.
- `src/pdf/`: modelo común del documento, tres estilos pdfmake y carga diferida del generador.
- `src/App.tsx`: estado temporal de la aplicación y vistas de resumen, día por día y texto.

## Privacidad y recursos

Los itinerarios, datos de pasajeros, precios, logos y fotografías cargadas se mantienen en el estado de la pestaña y en memoria. No se usa base de datos, `localStorage`, `sessionStorage`, IndexedDB, historial ni backend. Al recargar o cerrar la pestaña se pierden los datos.

Las búsquedas explícitas usan Wikipedia en español y Wikimedia Commons. Se envían únicamente términos geográficos, país y términos de búsqueda de fotografías. Al elegir una imagen de Commons se obtiene su binario desde el dominio de archivos de Wikimedia para conservarlo temporalmente en memoria. Las fuentes PDF están incluidas localmente; la primera generación carga pdfmake bajo demanda. Sin red se pueden seguir usando la biblioteca y los recursos que ya estén disponibles en la sesión; nuevas búsquedas requieren conexión. El acceso a fragmentos aún no cargados depende de que el servidor local siga disponible.

## Comprobaciones

```sh
npm test
npm run lint
npm run build
```

## Límites cronológicos

Las fechas se tratan como fechas locales de calendario. Las advertencias horarias comparan horas locales explícitamente informadas en una misma fecha y destino. No se infieren zonas horarias, tiempos de traslado ni márgenes de conexión. Los conflictos aparecen como advertencias internas y no se incluyen en el PDF comercial.

## Preparación para una integración futura

La lógica cronológica, la biblioteca, los clientes externos y la generación PDF están en módulos separados. La hoja de estilos conserva reglas globales dentro del documento del Generador; como se publica en una página estática independiente y no se monta dentro del documento de Suite, esas reglas no alcanzan la portada ni las otras aplicaciones. Si en el futuro se cambia a un montaje dentro de una página compartida, primero habrá que aislarlas. La aplicación no implementa autenticación propia.
