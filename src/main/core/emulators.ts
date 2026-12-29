import { existsSync } from 'node:fs'
import { open, readdir } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import type { Check, EmulatorCandidate, EmulatorInput, EmulatorPreset, Platform } from '@shared/types'
import { checkTemplate, needsCore } from './args'

/** Noms habituels des dossiers de sauvegardes, à côté de l'exécutable. */
const SAVE_FOLDERS = ['saves', 'save', 'states', 'savestates', 'statesaves', 'sstates', 'sram', 'battery', 'batteries', 'memcards', 'memory cards']

/** Émulateurs 3DS : leur carte SD virtuelle est dans « user » à côté du programme (mode portable), sinon dans le profil Windows. */
const N3DS_PROFILES: Record<string, string> = { azahar: 'Azahar', lime3ds: 'Lime3DS', citra: 'Citra' }

export function suggestSaveDirs(exePath: string, presetId: string | null = null, appData = process.env.APPDATA ?? ''): string[] {
  const profile = N3DS_PROFILES[presetId ?? '']
  if (profile) {
    const portable = join(dirname(exePath), 'user')
    const sdmc = join(existsSync(portable) ? portable : join(appData, profile), 'sdmc')
    return existsSync(sdmc) ? [sdmc] : []
  }
  if (presetId === 'eden') {
    const portable = join(dirname(exePath), 'user')
    const saves = join(existsSync(portable) ? portable : join(appData, 'eden'), 'nand', 'user', 'save')
    return existsSync(saves) ? [saves] : []
  }
  return SAVE_FOLDERS.map((name) => join(dirname(exePath), name)).filter((path) => existsSync(path))
}

export function matchPreset(exePath: string, presets: EmulatorPreset[]): EmulatorCandidate {
  const file = basename(exePath)
  const preset = presets.find((p) => p.executables.some((pattern) => new RegExp(pattern, 'i').test(file)))
  return {
    exePath, presetId: preset?.id ?? null, name: preset?.name ?? basename(file, extname(file)),
    args: preset?.args ?? '{rom}', platforms: preset?.platforms ?? [], savesDirs: suggestSaveDirs(exePath, preset?.id)
  }
}

/** Cherche les émulateurs connus dans un dossier, sur quelques niveaux seulement. */
export async function findEmulators(folder: string, presets: EmulatorPreset[], depth = 4): Promise<EmulatorCandidate[]> {
  let entries
  try { entries = await readdir(folder, { withFileTypes: true }) } catch { return [] }
  const found: EmulatorCandidate[] = []
  for (const entry of entries) {
    const path = join(folder, entry.name)
    if (entry.isFile() && extname(entry.name).toLowerCase() === '.exe') {
      const candidate = matchPreset(path, presets)
      if (candidate.presetId) found.push(candidate)
    } else if (entry.isDirectory() && depth > 1) found.push(...await findEmulators(path, presets, depth - 1))
  }
  return found
}

async function isWindowsProgram(path: string): Promise<boolean> {
  try {
    const file = await open(path, 'r')
    try {
      const { buffer, bytesRead } = await file.read(Buffer.alloc(2), 0, 2, 0)
      return bytesRead === 2 && buffer.toString('latin1') === 'MZ'
    } finally { await file.close() }
  } catch { return false }
}

export async function checkEmulator(input: EmulatorInput, platforms: Platform[]): Promise<Check[]> {
  const exists = existsSync(input.exePath)
  const checks: Check[] = [{ label: 'Exécutable présent', ok: exists, detail: input.exePath }]
  if (exists) {
    const valid = await isWindowsProgram(input.exePath)
    checks.push({ label: 'Programme Windows valide', ok: valid, detail: valid ? 'Signature reconnue' : 'Ce fichier n’est pas un programme .exe' })
  }
  const problem = checkTemplate(input.args)
  checks.push({ label: 'Arguments de lancement', ok: !problem, detail: problem ?? input.args })
  checks.push({
    label: 'Consoles associées', ok: input.platforms.length > 0,
    detail: input.platforms.length ? `${input.platforms.length} console(s)` : 'Choisissez au moins une console'
  })
  for (const folder of input.savesDirs) {
    const present = existsSync(folder)
    checks.push({ label: 'Dossier de sauvegardes', ok: present, detail: present ? folder : `Introuvable : ${folder}` })
  }
  if (needsCore(input.args)) {
    for (const { platformId, core } of input.platforms) {
      const name = platforms.find((p) => p.id === platformId)?.name ?? platformId
      checks.push({ label: `Cœur pour ${name}`, ok: core !== '' && existsSync(core), detail: core || 'Aucun cœur choisi' })
    }
  }
  return checks
}
