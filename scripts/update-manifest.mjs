// Décrit l'installateur dans release/latest.json. Publiez ces deux fichiers ensemble pour proposer une mise à jour.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const file = `RETRO-HUB-Setup-${version}.exe`
const data = readFileSync(join(root, 'release', file))
const notesFile = join(root, 'documentation', 'notes', `${version}.txt`)
const notes = existsSync(notesFile) ? readFileSync(notesFile, 'utf8').trim() : ''
writeFileSync(join(root, 'release', 'latest.json'), `${JSON.stringify({ version, file, size: data.length, sha256: createHash('sha256').update(data).digest('hex'), notes }, null, 2)}\n`)
console.log(`release/latest.json décrit ${file}`)
