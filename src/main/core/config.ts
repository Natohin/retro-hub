import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { cleanPadPrefs, DEFAULT_PAD_PREFS } from '@shared/pads'
import { cleanLaunch, DEFAULT_LAUNCH } from '@shared/tuning'
import { isColor } from '@shared/themes'
import type { EmulatorPreset, Platform, Settings, Theme, ThemeColors } from '@shared/types'

export const MARKER = join('config', 'retrohub.json')
const FOLDERS = ['config/themes', 'config/backgrounds', 'config/platforms', 'config/emulators', 'database/covers', 'emulators', 'games', 'saves', 'mods', 'plugins', 'logs']

/** Remonte l'arborescence jusqu'au dossier RETRO HUB, reconnu à son fichier config/retrohub.json. */
export function findHome(start: string): string | null {
  for (let dir = resolve(start); ; dir = dirname(dir)) {
    if (existsSync(join(dir, MARKER))) return dir
    if (dir === dirname(dir)) return null
  }
}

export function prepareHome(home: string): void {
  for (const folder of FOLDERS) mkdirSync(join(home, folder), { recursive: true })
}

/** Dernière version publiée du projet. */
export const OFFICIAL_UPDATES = 'https://github.com/Natohin/retro-hub/releases/latest/download/'

const DEFAULTS: Settings = {
  gamesDir: 'games', savesDir: 'saves', activeProfile: 1, autoBackup: true, keepBackups: 10, scanOnStart: false, minimizeOnLaunch: false,
  updateSource: OFFICIAL_UPDATES, checkUpdates: true, autoAdd: true, autoCovers: true, searchPc: true, emulatorDirs: [], ignoredEmulators: [], shares: {}, launch: DEFAULT_LAUNCH, pads: DEFAULT_PAD_PREFS
}

export class Config {
  private data: Settings
  /** Renseigné si le fichier de configuration était illisible (il est alors conservé à part). */
  problem: string | null = null
  /** Réglages de la version 1, transférés une seule fois dans le premier profil. */
  readonly legacy: { displayName?: string; coverSize?: number } = {}

  constructor(private readonly home: string) {
    const file = join(home, MARKER)
    let stored: Partial<Settings> & { displayName?: unknown; coverSize?: unknown } = {}
    if (existsSync(file)) {
      try {
        stored = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as typeof stored
      } catch {
        const kept = `${file}.invalide-${Date.now()}`
        renameSync(file, kept)
        this.problem = `Configuration illisible, réglages par défaut rétablis. L’ancien fichier est conservé : ${kept}`
      }
    }
    const text = (value: unknown, fallback: string): string => (typeof value === 'string' && value.trim() ? value : fallback)
    const flag = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback)
    this.data = {
      gamesDir: text(stored?.gamesDir, DEFAULTS.gamesDir),
      savesDir: text(stored?.savesDir, DEFAULTS.savesDir),
      activeProfile: Number.isSafeInteger(stored?.activeProfile) ? stored.activeProfile! : DEFAULTS.activeProfile,
      autoBackup: flag(stored?.autoBackup, DEFAULTS.autoBackup),
      keepBackups: Number.isSafeInteger(stored?.keepBackups) ? Math.min(100, Math.max(1, stored.keepBackups!)) : DEFAULTS.keepBackups,
      scanOnStart: flag(stored?.scanOnStart, DEFAULTS.scanOnStart),
      minimizeOnLaunch: flag(stored?.minimizeOnLaunch, DEFAULTS.minimizeOnLaunch),
      updateSource: text(stored?.updateSource, DEFAULTS.updateSource),
      // Avant la version 4.6, sans source, ce réglage ne servait à rien : sa valeur n'exprime pas un choix.
      checkUpdates: isText(stored?.updateSource) ? flag(stored.checkUpdates, DEFAULTS.checkUpdates) : DEFAULTS.checkUpdates,
      autoAdd: flag(stored?.autoAdd, DEFAULTS.autoAdd),
      autoCovers: flag(stored?.autoCovers, DEFAULTS.autoCovers),
      searchPc: flag(stored?.searchPc, DEFAULTS.searchPc),
      emulatorDirs: texts(stored?.emulatorDirs),
      ignoredEmulators: texts(stored?.ignoredEmulators),
      shares: Object.fromEntries(Object.entries(stored?.shares ?? {}).filter(([, s]) => /^[a-z0-9-]+$/.test(s?.slug) && /^https:\/\//.test(s.url) && typeof s.hash === 'string').map(([uid, s]) => [uid, { slug: s.slug, url: s.url, hash: s.hash, hideStats: s.hideStats === true }])),
      launch: cleanLaunch(stored?.launch), pads: cleanPadPrefs(stored?.pads)
    }
    if (typeof stored?.displayName === 'string' && stored.displayName.trim()) this.legacy.displayName = stored.displayName.trim().slice(0, 40)
    if (typeof stored?.coverSize === 'number') this.legacy.coverSize = stored.coverSize
    this.save()
  }

  /** Réglages avec des chemins complets. */
  get(): Settings {
    return { ...this.data, gamesDir: resolve(this.home, this.data.gamesDir), savesDir: resolve(this.home, this.data.savesDir) }
  }

  update(patch: Partial<Settings>): void {
    this.data = { ...this.data, ...patch }
    for (const key of ['gamesDir', 'savesDir'] as const) {
      // Un dossier situé dans RETRO HUB reste relatif : l'ensemble peut être déplacé d'un bloc.
      const inside = relative(this.home, resolve(this.home, this.data[key]))
      this.data[key] = inside && !inside.startsWith('..') && !isAbsolute(inside) ? inside : resolve(this.home, this.data[key])
    }
    this.save()
  }

  private save(): void {
    const file = join(this.home, MARKER)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(`${file}.tmp`, `${JSON.stringify(this.data, null, 2)}\n`)
    renameSync(`${file}.tmp`, file)
  }
}

const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''
const texts = (value: unknown): string[] => (Array.isArray(value) ? value.filter(isText) : [])

function readDefinitions<T>(folder: string, parse: (raw: Record<string, unknown>) => T, problems: string[]): T[] {
  if (!existsSync(folder)) return []
  return readdirSync(folder).filter((name) => name.toLowerCase().endsWith('.json')).flatMap((name) => {
    try {
      const raw: unknown = JSON.parse(readFileSync(join(folder, name), 'utf8').replace(/^\uFEFF/, ''))
      return (Array.isArray(raw) ? raw : [raw]).map((item) => parse(item as Record<string, unknown>))
    } catch (error) {
      problems.push(`${name} ignoré : ${(error as Error).message}`)
      return []
    }
  })
}

/** Une définition utilisateur remplace celle du même identifiant ou s'ajoute à la liste. */
const merge = <T extends { id: string }>(base: T[], extra: T[]): T[] => [...new Map([...base, ...extra].map((item) => [item.id, item])).values()]

export function loadPlatforms(home: string, builtin: Platform[], problems: string[]): Platform[] {
  const lower = (value: unknown): string[] => texts(value).map((ext) => ext.toLowerCase().replace(/^\./, ''))
  return merge(builtin, readDefinitions(join(home, 'config', 'platforms'), (raw) => {
    if (!isText(raw.id) || !/^[a-z0-9-]+$/.test(raw.id)) throw new Error('« id » doit contenir des minuscules, chiffres ou tirets')
    if (!isText(raw.name)) throw new Error('« name » est obligatoire')
    return {
      id: raw.id, name: raw.name, short: isText(raw.short) ? raw.short : raw.name, maker: isText(raw.maker) ? raw.maker : 'Autre',
      color: isText(raw.color) && /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : '#7f8ba0',
      extensions: lower(raw.extensions), sharedExtensions: lower(raw.sharedExtensions), folders: [raw.id, ...texts(raw.folders)],
      archives: raw.archives === true
    }
  }, problems))
}

export function loadPresets(home: string, builtin: EmulatorPreset[], problems: string[]): EmulatorPreset[] {
  return merge(builtin, readDefinitions(join(home, 'config', 'emulators'), (raw) => {
    if (!isText(raw.id) || !isText(raw.name)) throw new Error('« id » et « name » sont obligatoires')
    const executables = texts(raw.executables)
    executables.forEach((pattern) => new RegExp(pattern))
    return { id: raw.id, name: raw.name, executables, args: isText(raw.args) ? raw.args : '{rom}', platforms: texts(raw.platforms) }
  }, problems))
}

export function loadThemes(home: string, builtin: Theme[], problems: string[]): Theme[] {
  return merge(builtin, readDefinitions(join(home, 'config', 'themes'), (raw) => {
    if (!isText(raw.id) || !/^[a-z0-9-]+$/.test(raw.id) || !isText(raw.name)) throw new Error('« id » (minuscules, chiffres, tirets) et « name » sont obligatoires')
    if (builtin.some((theme) => theme.id === raw.id)) throw new Error(`« ${raw.id} » est réservé à un thème intégré`)
    const given = (raw.colors ?? {}) as Record<string, unknown>
    const colors = { ...builtin[0]!.colors }
    for (const key of Object.keys(colors) as (keyof ThemeColors)[]) {
      if (given[key] === undefined) continue
      if (!isColor(given[key])) throw new Error(`couleur « ${key} » invalide, format attendu #rrggbb`)
      colors[key] = given[key]
    }
    return { id: raw.id, name: raw.name, builtin: false, colors }
  }, problems))
}
