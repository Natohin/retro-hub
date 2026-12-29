import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { coverKey, strip } from '@shared/library'
import type { Game } from '@shared/types'
import { parseTitle } from './title'

/** Noms des consoles dans la base publique libretro-thumbnails. */
const SYSTEMS: Record<string, string[]> = {
  nes: ['Nintendo - Nintendo Entertainment System', 'Nintendo - Family Computer Disk System'], snes: ['Nintendo - Super Nintendo Entertainment System'],
  gb: ['Nintendo - Game Boy'], gbc: ['Nintendo - Game Boy Color'], gba: ['Nintendo - Game Boy Advance'], nds: ['Nintendo - Nintendo DS'],
  '3ds': ['Nintendo - Nintendo 3DS'], n64: ['Nintendo - Nintendo 64'], gamecube: ['Nintendo - GameCube'], wii: ['Nintendo - Wii'],
  mastersystem: ['Sega - Master System - Mark III'], megadrive: ['Sega - Mega Drive - Genesis'], dreamcast: ['Sega - Dreamcast'],
  ps1: ['Sony - PlayStation'], ps2: ['Sony - PlayStation 2'], psp: ['Sony - PlayStation Portable'],
  atari2600: ['Atari - 2600'], atari7800: ['Atari - 7800'], lynx: ['Atari - Lynx']
}
const SERVER = 'https://thumbnails.libretro.com/'
const MIRROR = 'https://raw.githubusercontent.com/libretro-thumbnails/'
const INDEX_DAYS = 30
const MAX_INDEX = 40 * 1024 * 1024
const MAX_IMAGE = 8 * 1024 * 1024
const PNG = Buffer.from('\x89PNG\r\n\x1a\n', 'latin1')

/** Même chose sans le numéro de version des jeux modifiés : « …Alpha7v0 », « … V1.3 ». */
const looseKey = (name: string): string =>
  coverKey(strip(name).replace(/(?:\benglish\s*)?(?:alpha|beta)\s*\d+(?:[v.]\d+)*\s*$/i, ' ').replace(/\s+v\d+(?:\.\d+)*\s*$/i, ' ').trim())

const REGION_WORDS: Record<string, RegExp> = {
  FR: /france|\bfr\b/i, EU: /europe/i, US: /usa/i, JP: /japan/i, DE: /germany/i, ES: /spain/i, IT: /italy/i, Monde: /world/i
}
function score(candidate: string, regions: string[]): number {
  const tags = candidate.slice(strip(candidate).trimEnd().length)
  const wanted = [...regions, 'FR', 'EU', 'US', 'Monde']
  const rank = wanted.findIndex((region) => REGION_WORDS[region]?.test(tags))
  const oddities = (tags.match(/alternate|hack|demo|beta|proto|kiosk|promo|switch|pirate|unl|virtual console/gi) ?? []).length
  return (rank < 0 ? wanted.length : rank) + oddities * 20 + (tags.match(/\(/g)?.length ?? 0) * 0.1
}

type Keys = Map<string, string[]>
export interface CoverIndex { strict: Keys; loose: Keys }
export function buildIndex(names: string[]): CoverIndex {
  return { strict: Map.groupBy(names, coverKey), loose: Map.groupBy(names, looseKey) }
}

/** Images possibles pour un jeu, la plus proche d'abord. Vide si aucun nom ne correspond vraiment. */
export function matchCovers(index: CoverIndex, fileName: string, title: string, region: string): string[] {
  // Certaines collections numérotent leurs fichiers : « 4998 - Pokemon… ». Le nom complet est essayé d'abord (« 1942 »).
  const labels = [fileName, title].flatMap((name) => [name, name.replace(/^\d{4}\s*-\s*/, '')])
  for (const [toKey, names] of [[coverKey, index.strict], [looseKey, index.loose]] as const) {
    for (const label of labels) {
      const key = toKey(label)
      if (key.length < 2) continue
      const found = names.get(key)
      if (found) return [...found].sort((a, b) => score(a, region.split(' ')) - score(b, region.split(' ')) || a.length - b.length)
    }
  }
  return []
}

export function parseIndex(html: string): string[] {
  return [...html.matchAll(/href="([^"/?]+)\.png"/gi)].flatMap((m) => { try { return [decodeURIComponent(m[1]!)] } catch { return [] } })
}

async function readAll(response: Response, max: number): Promise<Buffer> {
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    if ((size += chunk.length) > max) throw new Error('Réponse trop volumineuse.')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

export class CoverFinder {
  private readonly indexes = new Map<string, Promise<CoverIndex>>()

  constructor(private readonly cache: string, private readonly fetcher: typeof fetch = fetch) {}

  supports(platformId: string | null): boolean { return platformId !== null && platformId in SYSTEMS }

  private async get(url: string, max: number): Promise<Buffer | null> {
    const response = await this.fetcher(url, { signal: AbortSignal.timeout(30_000) })
    if (response.status === 404) { await response.body?.cancel(); return null }
    if (!response.ok || !response.body || (response.url && !response.url.startsWith('https://'))) throw new Error(`Le serveur de jaquettes a répondu ${response.status}.`)
    return readAll(response, max)
  }

  /** Liste des images d'une console, gardée 30 jours sur le disque. */
  private index(system: string): Promise<CoverIndex> {
    let index = this.indexes.get(system)
    if (!index) {
      index = this.loadIndex(system).then(buildIndex)
      this.indexes.set(system, index)
      index.catch(() => this.indexes.delete(system))
    }
    return index
  }
  private async loadIndex(system: string): Promise<string[]> {
    const file = join(this.cache, `${system}.txt`)
    const saved = async (): Promise<string[]> => (await readFile(file, 'utf8')).split('\n').filter(Boolean)
    try { if (Date.now() - (await stat(file)).mtimeMs < INDEX_DAYS * 86_400_000) return await saved() } catch { /* pas encore de liste */ }
    try {
      const names = parseIndex((await this.get(`${SERVER}${encodeURIComponent(system)}/Named_Boxarts/`, MAX_INDEX))?.toString('utf8') ?? '')
      if (names.length === 0) throw new Error('Liste de jaquettes vide.')
      await mkdir(this.cache, { recursive: true })
      await writeFile(file, names.join('\n'))
      return names
    } catch (error) {
      // Sans connexion, une liste ancienne reste utile.
      try { return await saved() } catch { throw error }
    }
  }

  private async image(system: string, name: string): Promise<Buffer | null> {
    const folder = `${MIRROR}${system.replaceAll(' ', '_')}/master/Named_Boxarts/`
    let data = await this.get(`${SERVER}${encodeURIComponent(system)}/Named_Boxarts/${encodeURIComponent(name)}.png`, MAX_IMAGE)
    data ??= await this.get(`${folder}${encodeURIComponent(name)}.png`, MAX_IMAGE)
    // Un raccourci du dépôt contient seulement le nom de la vraie image.
    if (data && data.length < 300 && !data.subarray(0, 8).equals(PNG)) {
      const target = data.toString('utf8').trim()
      data = /^[^/\\\n]+\.png$/i.test(target) ? await this.get(`${folder}${encodeURIComponent(target)}`, MAX_IMAGE) : null
    }
    return data?.subarray(0, 8).equals(PNG) ? data : null
  }

  /** L'image de la boîte, ou null si la base n'a pas ce jeu. Seul le nom de l'image demandée est transmis au serveur. */
  async find(game: Pick<Game, 'path' | 'title' | 'region' | 'platformId'>): Promise<Buffer | null> {
    const file = basename(game.path, extname(game.path))
    const region = game.region || parseTitle(file).region
    for (const system of SYSTEMS[game.platformId ?? ''] ?? []) {
      for (const name of matchCovers(await this.index(system), file, game.title, region).slice(0, 4)) {
        const data = await this.image(system, name)
        if (data) return data
      }
    }
    return null
  }
}
