import { cp, mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const moduleDirectory = path.dirname(fileURLToPath(import.meta.url))
const repositoryDirectory = path.resolve(moduleDirectory, '../../..')
const source = path.join(repositoryDirectory, 'apps/generador-itinerarios')
const destination = path.join(repositoryDirectory, 'dist/apps/generador-itinerarios')

await rm(destination, { recursive: true, force: true })
await mkdir(path.dirname(destination), { recursive: true })
await cp(source, destination, { recursive: true })
console.log(`Generador estático sincronizado en ${path.relative(repositoryDirectory, destination)}`)
