// Prépare une version d'essai à copier sur un PC : ni installée, ni publiée, avec son propre dossier de données.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..'), out = join(root, 'release', 'essai')
const version = `${JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version}-essai`
execFileSync(process.execPath, [join(root, 'node_modules', 'electron-builder', 'cli.js'), '--win', 'dir', '--publish', 'never', `-c.directories.output=${out}`, `-c.extraMetadata.version=${version}`], { cwd: root, stdio: 'inherit' })

// Sans ce fichier, l'application remonterait jusqu'au vrai dossier RETRO HUB et ouvrirait sa base.
const app = join(out, 'win-unpacked'), config = join(app, 'config', 'retrohub.json')
if (existsSync(join(app, 'database'))) console.warn('Données d’un essai précédent dans win-unpacked : elles partiraient dans l’archive.')
mkdirSync(join(app, 'config'), { recursive: true })
writeFileSync(config, JSON.stringify({ updateSource: 'https://github.com/Natohin/retro-hub/releases/latest/download/', checkUpdates: false }, null, 2))
const zip = join(out, `RETRO-HUB-${version}.zip`)
// Chaque élément est nommé : avec « . », l'Explorateur de Windows montre une archive vide.
// Celui de Windows : un autre « tar » du PATH ne sait pas écrire de zip.
execFileSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-a', '-c', '-f', zip, '-C', app, ...readdirSync(app)], { stdio: 'inherit' })
console.log(zip)
