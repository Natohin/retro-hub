import { execFile } from 'node:child_process'
import type { Worker } from 'node:worker_threads'
import createWalker from './walk.worker?nodeWorker'
import type { WalkRequest, WalkResult } from './walk'

/** Disques internes et clés USB ; les lecteurs réseau, lents, sont laissés de côté. */
export function listDisks(): Promise<string[]> {
  if (process.env.RETROHUB_DISKS) return Promise.resolve(process.env.RETROHUB_DISKS.split(';'))
  // Dossier RETRO HUB de test : on ne lit pas le vrai ordinateur.
  if (process.env.RETROHUB_HOME) return Promise.resolve([])
  const script = "[IO.DriveInfo]::GetDrives() | Where-Object { $_.IsReady -and $_.DriveType -in 'Fixed','Removable' } | ForEach-Object { $_.Name }"
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 30_000 }, (error, out) => {
      const found = error ? [] : out.split(/\r?\n/).filter((line) => /^[A-Z]:\\$/i.test(line))
      resolve(found.length ? found : [`${process.env.SystemDrive ?? 'C:'}\\`])
    })
  })
}

const walk = (request: WalkRequest): Promise<WalkResult> => new Promise((resolve, reject) => {
  const worker: Worker = createWalker({ workerData: request })
  worker.once('message', resolve)
  worker.once('error', reject)
  worker.once('exit', () => reject(new Error('La recherche s’est arrêtée.')))
})

/** Un disque par fil d'exécution : un disque lent ne retarde pas les autres. */
export async function searchDisks(request: WalkRequest): Promise<WalkResult> {
  const results = await Promise.all(request.roots.map((root) => walk({ ...request, roots: [root] })))
  return { games: results.flatMap((r) => r.games), programs: results.flatMap((r) => r.programs) }
}
