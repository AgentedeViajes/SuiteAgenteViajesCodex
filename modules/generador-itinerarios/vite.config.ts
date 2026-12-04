import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const moduleDirectory = path.dirname(fileURLToPath(import.meta.url))
const staticOutput = path.resolve(moduleDirectory, '../../apps/generador-itinerarios')

// https://vite.dev/config/
export default defineConfig({
  base: '/apps/generador-itinerarios/',
  plugins: [react()],
  build: {
    outDir: staticOutput,
    emptyOutDir: true,
  },
})
