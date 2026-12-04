# Generador de Itinerarios en Suite del Agente

El código fuente independiente está en `modules/generador-itinerarios`. La aplicación se compila como sitio estático bajo `/apps/generador-itinerarios/`; no comparte runtime, dependencias ni mecanismos de autenticación, IA o almacenamiento con Suite.

## Desarrollo y mantenimiento

Desde la raíz del repositorio:

```sh
cd modules/generador-itinerarios
npm ci
npm test
npm run lint
npm run build
```

`npm run build` ejecuta TypeScript, compila Vite con la base `/apps/generador-itinerarios/` y actualiza únicamente `apps/generador-itinerarios/` y `dist/apps/generador-itinerarios/`. La portada desplegable se mantiene en `index.html` y su copia en `dist/index.html`.

Para desarrollo aislado, `npm run dev` inicia Vite. Para revisar exactamente la ruta integrada, iniciar el servidor estático de Suite desde la raíz del repositorio y abrir `/apps/generador-itinerarios/`.

El mantenimiento de otras aplicaciones sigue el procedimiento existente. Este módulo tiene su propio `package.json`, lockfile, TypeScript, Vite y pruebas.
