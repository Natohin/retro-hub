// Envoie la version actuelle sur GitHub : le code, puis l'installateur dans une « release ».
// À lancer après « npm run installer » et les tests. Une version déjà publiée n'est jamais remplacée.
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const run = (tool, ...args) => execFileSync(tool, args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim()
const stop = (message) => { console.error(message); process.exit(1) }

const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const tag = `v${version}`
const setup = join(root, 'release', `RETRO-HUB-Setup-${version}.exe`)
const manifest = join(root, 'release', 'latest.json')
const notes = join(root, 'documentation', 'notes', `${version}.txt`)
if (!existsSync(setup)) stop(`Installateur ${version} absent : lancez d’abord « npm run installer ».`)
if (!existsSync(notes)) stop(`Décrivez la version dans documentation/notes/${version}.txt.`)
const described = JSON.parse(readFileSync(manifest, 'utf8'))
if (described.version !== version || described.sha256 !== createHash('sha256').update(readFileSync(setup)).digest('hex')) stop('release/latest.json ne décrit pas cet installateur : relancez « npm run installer ».')
if (spawnSync('gh', ['release', 'view', tag], { cwd: root }).status === 0) stop(`La version ${version} est déjà publiée. Augmentez le numéro dans package.json.`)

// Second filet après .gitignore : rien d'autre que du code ne doit partir.
run('git', 'add', '--all')
const allowed = /^(src|tests|scripts|assets|documentation)\/|^(\.gitignore|\.gitattributes|LICENSE|README\.md|Lancer RETRO HUB\.cmd|electron-builder\.yml|electron\.vite\.config\.ts|package(-lock)?\.json|tsconfig\.json|vitest\.config\.ts)$/
const personal = /\.(nds|gba|gbc?|nes|sfc|smc|3ds|cia|cci|nsp|xci|iso|chd|rvz|sav|srm|db|exe|dll|zip|7z|rhcarte)$/i
// Seul programme joint au code : la version officielle de SDL, qui lit les manettes.
const joined = 'src/native/sdl/SDL3.dll'
const refused = run('git', 'ls-files', '-z').split('\0').filter(Boolean).filter((file) => file !== joined && (!allowed.test(file) || personal.test(file) || statSync(join(root, file)).size > 5 * 1024 * 1024))
if (refused.length) { run('git', 'reset'); stop(`Envoi arrêté, fichiers inattendus :\n${refused.join('\n')}`) }

if (run('git', 'status', '--porcelain')) run('git', 'commit', '-m', `Version ${version}\n\n${readFileSync(notes, 'utf8').trim()}\n\nCo-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`)
run('git', 'push', '-u', 'origin', 'HEAD')
console.log(run('gh', 'release', 'create', tag, setup, manifest, '--target', run('git', 'rev-parse', 'HEAD'), '--title', `RETRO HUB ${version}`, '--notes-file', notes))
