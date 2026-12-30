// Compile les programmes d'appoint avec le compilateur C# livré avec Windows, et place SDL3 à côté du lecteur de manettes.
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const out = join(root, 'out', 'native')
mkdirSync(out, { recursive: true })
for (const name of ['partie', 'manettes'])
  execFileSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
    ['/nologo', '/target:winexe', '/platform:x64', '/optimize+', `/out:${join(out, `${name}.exe`)}`, join(root, 'src', 'native', `${name}.cs`)], { stdio: 'inherit' })
// SDL 3.4.22, version officielle (licence zlib, jointe).
for (const name of ['SDL3.dll', 'LICENSE-SDL.txt']) copyFileSync(join(root, 'src', 'native', 'sdl', name), join(out, name))
