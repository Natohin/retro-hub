import { createHash } from 'node:crypto'
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import type { UpdateInfo } from '@shared/types'
import { UserError } from './errors'
import { compareVersions } from './mods'

export const UPDATE_FILE = 'latest.json'
const MAX_INSTALLER = 1024 ** 3
const fail = (message: string): never => { throw new UserError('UPDATE_FAILED', message) }

/** Une adresse HTTPS ou un dossier local. Le HTTP simple est refusé : le contenu pourrait être changé en route. */
export function checkSource(source: string): string {
  const value = source.trim()
  if (value === '' || /^[a-z]:\\|^\\\\/i.test(value) && isAbsolute(value)) return value
  try { if (new URL(value).protocol === 'https:') return value.endsWith('/') ? value : `${value}/` } catch { /* message commun ci-dessous */ }
  return fail('Indiquez une adresse commençant par https:// ou un dossier de votre ordinateur.')
}

async function openRemote(source: string, name: string, fetcher: typeof fetch): Promise<Readable> {
  if (!source.startsWith('https://')) return createReadStream(resolve(source, name))
  const response = await fetcher(new URL(name, source), { cache: 'no-store', signal: AbortSignal.timeout(name === UPDATE_FILE ? 15_000 : 1_800_000) })
  if (response.url && !response.url.startsWith('https://')) fail('Le serveur renvoie vers une adresse non sécurisée.')
  if (!response.ok || !response.body) fail(`Le serveur a répondu ${response.status}.`)
  return Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0])
}

/** Renvoie la version proposée si elle est plus récente, sinon null. Ne télécharge que la description. */
export async function findUpdate(source: string, current: string, fetcher: typeof fetch = fetch): Promise<UpdateInfo | null> {
  if (!source) fail('Indiquez d’abord où chercher les mises à jour.')
  let raw: Record<string, unknown> = {}
  try {
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of await openRemote(source, UPDATE_FILE, fetcher)) { chunks.push(chunk as Buffer); if ((size += (chunk as Buffer).length) > 100_000) fail('Description trop volumineuse.') }
    raw = JSON.parse(Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, '')) as Record<string, unknown>
  } catch (error) {
    throw error instanceof UserError ? error : new UserError('UPDATE_FAILED', `Impossible de lire ${UPDATE_FILE} : ${(error as Error).message}`)
  }
  const { version, file, sha256, size, notes } = raw ?? {}
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version) || typeof file !== 'string' || !/^[\w .-]+\.exe$/.test(file) || typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(sha256)
    || !Number.isSafeInteger(size) || (size as number) <= 0 || (size as number) > MAX_INSTALLER) return fail(`Le fichier ${UPDATE_FILE} est incomplet ou incorrect.`)
  return compareVersions(version, current) > 0 ? { version, file, sha256: sha256.toLowerCase(), size: size as number, notes: typeof notes === 'string' ? notes.slice(0, 5000) : '' } : null
}

/** Télécharge l'installateur et vérifie son empreinte. Ne le lance pas. */
export async function downloadUpdate(source: string, info: UpdateInfo, folder: string, fetcher: typeof fetch = fetch, progress: (done: number) => void = () => {}): Promise<string> {
  await mkdir(folder, { recursive: true })
  const target = join(folder, info.file)
  const partial = `${target}.partiel`
  const output = await open(partial, 'w')
  try {
    const hash = createHash('sha256')
    let size = 0
    for await (const chunk of await openRemote(source, info.file, fetcher)) {
      if ((size += (chunk as Buffer).length) > info.size) fail('Le fichier est plus gros qu’annoncé.')
      hash.update(chunk as Buffer)
      await output.write(chunk as Buffer)
      progress(size / info.size)
    }
    await output.close()
    if (size !== info.size || hash.digest('hex') !== info.sha256) fail('Le fichier téléchargé ne correspond pas à l’empreinte annoncée. Il a été effacé.')
    await rename(partial, target)
    return target
  } catch (error) {
    await output.close().catch(() => {})
    await rm(partial, { force: true })
    throw error instanceof UserError ? error : new UserError('UPDATE_FAILED', `Téléchargement impossible : ${(error as Error).message}`)
  }
}

/** À refaire juste avant de lancer : le fichier a pu changer sur le disque. */
export async function isIntact(path: string, sha256: string): Promise<boolean> {
  return createHash('sha256').update(await readFile(path)).digest('hex') === sha256
}
