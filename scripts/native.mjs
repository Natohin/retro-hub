// Compile le compagnon de partie avec le compilateur C# livré avec Windows.
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const out = join(root, 'out', 'native')
mkdirSync(out, { recursive: true })
execFileSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
  ['/nologo', '/target:winexe', '/platform:x64', '/optimize+', `/out:${join(out, 'partie.exe')}`, join(root, 'src', 'native', 'partie.cs')], { stdio: 'inherit' })
