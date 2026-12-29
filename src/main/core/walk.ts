import { readdirSync } from 'node:fs'

/** Dossiers de Windows et caches : ni jeux ni émulateurs à y chercher. */
const SKIPPED = new Set(['windows', 'windows.old', '$recycle.bin', '$windows.~bt', '$windows.~ws', 'system volume information', 'recovery', 'programdata', 'windowsapps',
  'node_modules', '.git', 'cache', 'temp', 'tmp', '__macosx', 'bios'])
/** Émulateurs possibles, mais les fichiers y appartiennent à d'autres programmes. */
const PROGRAMS_ONLY = new Set(['program files', 'program files (x86)', 'steamapps', 'xboxgames'])

export interface WalkRequest { roots: string[]; excluded: string[]; extensions: string[]; programs: string[] }
export interface WalkResult { games: string[]; programs: string[] }

/** Parcourt des disques entiers en ne lisant que des noms. Bloquant : à exécuter hors du processus principal. */
export function walkDisks({ roots, excluded, extensions, programs }: WalkRequest): WalkResult {
  const wanted = new Set(extensions)
  const known = programs.map((p) => new RegExp(p, 'i'))
  const out = new Set(excluded.map((path) => path.toLowerCase().replace(/\\+$/, '')))
  const result: WalkResult = { games: [], programs: [] }
  const waiting = roots.map((path) => ({ path: path.replace(/\\+$/, ''), games: true }))
  for (let next = waiting.pop(); next; next = waiting.pop()) {
    let entries
    try { entries = readdirSync(`${next.path}\\`, { withFileTypes: true }) } catch { continue }
    for (const entry of entries) {
      const name = entry.name.toLowerCase()
      const path = `${next.path}\\${entry.name}`
      // Les raccourcis de dossiers (liens, jonctions) ne sont pas suivis : ils peuvent former des boucles.
      if (entry.isDirectory()) {
        if (SKIPPED.has(name) || out.has(path.toLowerCase())) continue
        if (name === 'appdata') waiting.push({ path: `${path}\\Local\\Programs`, games: false })
        else waiting.push({ path, games: next.games && !PROGRAMS_ONLY.has(name) })
      } else if (entry.isFile()) {
        const ext = name.slice(name.lastIndexOf('.') + 1)
        if (ext === 'exe') { if (known.some((p) => p.test(entry.name))) result.programs.push(path) } else if (next.games && wanted.has(ext)) result.games.push(path)
      }
    }
  }
  return result
}
