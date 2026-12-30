import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join, resolve } from 'node:path'
import {
  cleanValue, fromLevel, PRESETS, sameValue, toLevel, VOLUME,
  type EmulatorTuning, type GameProfile, type GameTuning, type LaunchPrefs, type LiveAction, type PresetId, type RawLine, type Resolved, type TuningOption, type Values
} from '@shared/tuning'
import { driverFor, type TuningDriver } from '@shared/tuning-drivers'
import { qtName } from '@shared/keys'
import type { Emulator, EmulatorPreset, Game } from '@shared/types'
import type { Library } from './database'
import { matchPreset } from './emulators'
import { UserError } from './errors'
import { settingsFile, type SettingsFile, keepOriginal } from './ini'
import { read3dsHeader } from './n3ds'
import { switchTitleId } from './switch'

/** Une ligne changée pour la durée d'une partie. */
interface Change { moved?: { path: string; style: TuningDriver['style']; section: string; key: string; value: string | null }; path: string; style: TuningDriver['style']; section: string; key: string; before: string | null; written: string; /** Rendue même si l'émulateur l'a changée. */ force?: boolean; qtBefore?: string | null; /** Fichier créé pour cette partie. */ created?: boolean; /** Section absente avant cette partie. */ added?: boolean }
interface Applied { gameId: number; changes: Change[]; values: Values; level: number; /** Volume jamais choisi : la part de celui de Windows. */ relative: boolean; /** Volume que Windows gardait avant la partie. */ windows?: number }

const volumeOf = (value: string | undefined): number | null => (value !== undefined && /^\d{1,3}$/.test(value) ? Math.min(100, Number(value)) : null)

/** Lignes à écrire pour une partie, en plus des réglages : la manette et le pointeur de la Wii. */
export interface ExtraLine { file: string; section: string; key: string; value: string; wins?: boolean }
export type ExtraLines = (get: (file: string, section: string, key: string) => string | null) => Promise<ExtraLine[]>

/**
 * Réglages des émulateurs. Du plus général au plus précis : fichier de l'émulateur, réglages globaux de RETRO HUB,
 * réglages changés pour cet émulateur, réglages du jeu, profil choisi.
 * Ceux d'un jeu sont écrits dans le fichier de l'émulateur au lancement, puis l'ancien contenu est rendu à la fin.
 */
export class TuningManager {
  private applied: Applied[] = []

  constructor(
    private readonly library: Library,
    private readonly presets: EmulatorPreset[],
    private readonly launch: () => LaunchPrefs,
    private readonly folders: { exe?: string; appdata: string; localappdata: string; documents: string },
    /** Journal des changements en cours, pour les annuler même après une coupure. */
    private readonly journal: string,
    /** Copies des fichiers d'origine. */
    private readonly originals: string,
    private readonly isOpen: (exe: string) => Promise<boolean> = async () => false
  ) {
    try { const noted = JSON.parse(readFileSync(journal, 'utf8')) as Applied[]; if (Array.isArray(noted)) this.applied = noted } catch { /* aucune partie en cours */ }
  }

  // ─── Fichiers ────────────────────────────────────────────
  presetId(emulator: Emulator): string { return matchPreset(emulator.exePath, this.presets).presetId ?? '' }
  driver(emulator: Emulator): TuningDriver | null {
    const driver = driverFor(matchPreset(emulator.exePath, this.presets).presetId)
    if (!driver?.newer || !this.contains(emulator.exePath, driver.newer.marker)) return driver
    // À son premier démarrage, la nouvelle version reprend les réglages de l'ancienne : ils sont encore dans l'ancien fichier.
    return !existsSync(this.paths(driver.newer.driver, emulator.exePath).main!) && existsSync(this.paths(driver, emulator.exePath).main!) ? driver : driver.newer.driver
  }
  private readonly read = new Map<string, boolean>()
  /** Le programme contient-il ce texte ? Relu seulement si le programme a changé. */
  private contains(exe: string, text: string): boolean {
    try {
      const { size, mtimeMs } = statSync(exe), id = `${exe}|${size}|${mtimeMs}|${text}`
      if (!this.read.has(id)) this.read.set(id, readFileSync(exe).includes(text))
      return this.read.get(id)!
    } catch { return false }
  }
  /** Pourquoi rien ne peut être écrit pour cet émulateur ; null si tout va bien. */
  blocked(emulator: Emulator): string | null {
    const driver = this.driver(emulator)
    return driver?.firstRun && !existsSync(this.paths(driver, emulator.exePath).main!) ? `Ouvrez ${emulator.name} une première fois : il créera son fichier de réglages, sans lequel la manette ne peut pas être réglée.` : null
  }

  private expand(text: string, exe: string): string { return text.replace(/\{(exe|appdata|localappdata|documents)\}/g, (_, name: 'exe' | 'appdata' | 'localappdata' | 'documents') => (name === 'exe' ? dirname(exe) : this.folders[name])) }
  private locate(places: { path: string; when: string }[], exe: string): string {
    return resolve(this.expand(places.find((p) => !p.when || existsSync(this.expand(p.when, exe)))!.path, exe))
  }
  private paths(driver: TuningDriver, exe: string): Record<string, string> { return Object.fromEntries(Object.entries(driver.files).map(([name, places]) => [name, this.locate(places, exe)])) }

  private open(driver: TuningDriver, emulator: Emulator): Files {
    const paths = this.paths(driver, emulator.exePath)
    if (!existsSync(paths.main!)) throw new UserError('NOT_READY', `Ouvrez ${emulator.name} une première fois : il créera son fichier de réglages.`)
    return new Files(driver, paths)
  }
  private busy(files: Files): boolean { const used = new Set(this.applied.flatMap((a) => a.changes.map((c) => c.path.toLowerCase()))); return Object.values(files.paths).some((p) => used.has(p.toLowerCase())) }

  /** Écrire pendant que l'émulateur tourne ne servirait à rien : il réécrit son fichier en se fermant. */
  private async requireFree(emulator: Emulator, files: Files): Promise<void> {
    if (this.busy(files) || await this.isOpen(emulator.exePath)) throw new UserError('EMULATOR_OPEN', `Fermez ${emulator.name} avant de changer ses réglages : il les remplacerait en se fermant.`)
  }
  /** Fichier principal d'un émulateur ; null s'il ne l'a pas encore créé. */
  mainFile(emulator: Emulator): SettingsFile | null { const driver = this.driver(emulator); try { return driver ? this.open(driver, emulator).file('main') : null } catch { return null } }
  async requireClosed(emulator: Emulator): Promise<void> { await this.requireFree(emulator, this.open(this.driver(emulator)!, emulator)) }
  secure(path: string): void {
    mkdirSync(this.originals, { recursive: true })
    const mark = createHash('sha1').update(path.toLowerCase()).digest('hex').slice(0, 8)
    keepOriginal(path, join(this.originals, `${basename(path, extname(path))}-${mark}${extname(path)}`))
  }

  // ─── Réglages d'un émulateur ─────────────────────────────
  async emulatorView(id: number, checkOpen = true): Promise<EmulatorTuning> {
    const emulator = this.library.emulator(id)
    const driver = this.driver(emulator)
    const stored = this.library.emulatorValues(id)
    const view: EmulatorTuning = {
      emulatorId: id, name: emulator.name, problem: null, notes: driver?.notes ?? [], options: [], keyStyle: driver?.keyStyle ?? 'qt', values: {}, changed: [], volume: volumeOf(stored[VOLUME]), nativeVolume: null, files: [], busy: false
    }
    if (!driver) return { ...view, problem: `RETRO HUB ne connaît pas les fichiers de réglages de ${emulator.name}. Le volume, la pause et la fermeture restent disponibles ; le reste se règle dans l’émulateur.` }
    let files: Files
    try { files = this.open(driver, emulator) } catch (error) { return { ...view, problem: (error as Error).message } }
    view.files = Object.values(files.paths).filter((p) => existsSync(p))
    view.busy = this.busy(files) || (checkOpen && await this.isOpen(emulator.exePath))
    for (const option of files.options()) {
      const known = option.file === null ? stored[option.id] !== undefined : this.isChanged(files, option)
      if (known) view.changed.push(option.id)
      view.options.push(option)
      view.values[option.id] = option.file === null ? stored[option.id] ?? option.fallback : files.read(option)
    }
    // Pendant une partie, le fichier contient les valeurs du jeu : on montre celles qui reviendront ensuite.
    for (const change of this.applied.flatMap((a) => a.changes)) {
      const option = view.options.find((o) => o.file && files.paths[o.file]!.toLowerCase() === change.path.toLowerCase() && o.section === change.section && files.key(o) === change.key)
      if (option) view.values[option.id] = change.before ?? option.fallback
    }
    view.nativeVolume = driver.volume ? fromLevel(driver.volume.level(this.settledVolume(files))) : null
    return view
  }

  private settledVolume(files: Files): string {
    const v = files.driver.volume!
    const change = this.applied.flatMap((a) => a.changes).find((c) => c.path.toLowerCase() === files.paths[v.file]!.toLowerCase() && c.section === v.section && c.key === v.key)
    return change ? change.before ?? v.fallback : files.file(v.file)?.get(v.section, v.key) ?? v.fallback
  }
  private isChanged(files: Files, option: TuningOption): boolean {
    return option.file !== null && this.library.originals(files.paths[option.file]!).some((o) => o.section === option.section && o.key === files.key(option))
  }

  /** null rend la valeur d'avant le premier changement. */
  async setEmulator(id: number, optionId: string, raw: string | null): Promise<void> {
    const emulator = this.library.emulator(id)
    const stored = this.library.emulatorValues(id)
    const store = (value: string | null): void => { const { [optionId]: _, ...others } = stored; this.library.setEmulatorValues(id, value === null ? others : { ...others, [optionId]: value }) }
    if (optionId === VOLUME) return store(raw === null ? null : String(volumeOf(raw) ?? invalid()))
    const driver = this.driver(emulator) ?? invalid()
    const files = this.open(driver, emulator)
    const option = files.options().find((o) => o.id === optionId) ?? invalid()
    const value = raw === null ? null : cleanValue(option, raw) ?? invalid()
    if (option.file === null) return store(value)
    await this.requireFree(emulator, files)
    this.writeKept(files, option.file, option.section, files.key(option), value)
  }

  private writeKept(files: Files, name: string, section: string, key: string, value: string | null): void {
    const path = files.paths[name]!
    const file = files.file(name)
    if (!file) throw new UserError('NOT_READY', `Ce fichier de réglages n’existe pas encore : ${path}`)
    this.secure(path)
    if (value === null) {
      const original = this.library.originals(path).find((o) => o.section === section && o.key === key)
      if (!original) return
      files.write(file, section, key, original.value)
    } else {
      this.library.keepOriginalValue(path, section, key, file.get(section, key))
      files.write(file, section, key, value)
    }
    file.save()
    if (value === null) this.library.forgetOriginal(path, section, key)
  }

  async resetEmulator(id: number): Promise<void> {
    const emulator = this.library.emulator(id)
    const driver = this.driver(emulator)
    if (driver) {
      const files = this.open(driver, emulator)
      const kept = Object.entries(files.paths).flatMap(([name, path]) => this.library.originals(path).map((o) => ({ name, ...o })))
      if (kept.length) await this.requireFree(emulator, files)
      for (const { name, section, key } of kept) this.writeKept(files, name, section, key, null)
    }
    this.library.setEmulatorValues(id, {})
  }

  /** Toutes les lignes des fichiers, sauf les identifiants personnels et l'état des fenêtres. */
  rawLines(id: number): RawLine[] {
    const emulator = this.library.emulator(id)
    const driver = this.driver(emulator) ?? invalid()
    const files = this.open(driver, emulator)
    const changed = new Set(Object.entries(files.paths).flatMap(([name, path]) => this.library.originals(path).map((o) => `${name}/${o.section}/${o.key}`)))
    return Object.keys(files.paths).flatMap((name) => (files.file(name)?.entries() ?? [])
      .filter(({ section, key }) => !HIDDEN.test(`${section}/${key}`))
      .map((line) => ({ file: name, section: line.section, key: line.key, value: Buffer.from(line.value, 'latin1').toString('utf8'), changed: changed.has(`${name}/${line.section}/${line.key}`) })))
  }
  async setRaw(id: number, name: string, section: string, key: string, value: string | null): Promise<void> {
    const emulator = this.library.emulator(id)
    const files = this.open(this.driver(emulator) ?? invalid(), emulator)
    // Seules les lignes existantes peuvent changer : aucun réglage inventé.
    if (!Object.hasOwn(files.paths, name) || files.file(name)?.get(section, key) == null || HIDDEN.test(`${section}/${key}`)) invalid()
    if (value !== null && (value.length > 1000 || /[\r\n\0]/.test(value))) invalid()
    await this.requireFree(emulator, files)
    this.writeKept(files, name, section, key, value === null ? null : Buffer.from(value, 'utf8').toString('latin1'))
  }

  // ─── Réglages d'un jeu ───────────────────────────────────
  private profiles(gameId: number, emulatorId: number, driver: TuningDriver | null): GameProfile[] {
    const existing = this.library.gameProfiles(gameId, emulatorId)
    if (existing.length) return existing
    this.library.transaction(() => {
      for (const preset of Object.keys(PRESETS) as PresetId[]) {
        const values = this.presetValues(driver, preset)
        if (preset === 'none' || Object.keys(values).length) this.library.addGameProfile(gameId, emulatorId, PRESETS[preset].name, preset, values)
      }
    })
    return this.library.gameProfiles(gameId, emulatorId)
  }
  private presetValues(driver: TuningDriver | null, preset: PresetId): Values { return preset === 'none' || !driver ? {} : driver.presets[preset] }

  async titleId(game: Game): Promise<string | null> { return game.platformId === '3ds' ? (await read3dsHeader(game.path))?.titleId.toUpperCase() ?? null : game.platformId === 'switch' ? switchTitleId(game.path) : null }

  async gameView(game: Game, emulator: Emulator, running: boolean): Promise<GameTuning> {
    const driver = this.driver(emulator)
    const profiles = this.profiles(game.id, emulator.id, driver)
    const stored = this.library.gameValues(game.id, emulator.id)
    const active = profiles.find((p) => p.id === stored.profileId) ?? profiles[0]!
    const base = await this.emulatorView(emulator.id, false)
    const global = this.launch()
    let native: Values = {}
    let volume: GameTuning['volume'] = { value: base.nativeVolume ?? 100, source: 'emulator' }
    if (driver && !base.problem) {
      const own = await this.ownFile(driver, emulator, game)
      if (own) {
        const files = this.open(driver, emulator)
        native = Object.fromEntries(base.options.flatMap((o) => { const v = o.file && own.get(o.section, `${files.key(o)}\\use_global`) === 'false' ? own.get(o.section, files.key(o)) : null; return v === null ? [] : [[o.id, v]] }))
      }
    }
    if (global.volume !== null) volume = { value: global.volume, source: 'global' }
    if (base.volume !== null) volume = { value: base.volume, source: 'emulator' }
    for (const [source, values] of [['game', stored.values], ['profile', active.values]] as const) { const v = volumeOf(values[VOLUME]); if (v !== null) volume = { value: v, source } }

    const resolved: Record<string, Resolved> = {}
    for (const option of base.options) {
      let current: Resolved = { value: base.values[option.id]!, source: 'emulator' }
      const common = option.common ? global[option.common] : null
      if (common !== null && !base.changed.includes(option.id)) current = { value: common ? option.on! : option.off!, source: 'global' }
      if (native[option.id] !== undefined) current = { value: native[option.id]!, source: 'native' }
      for (const [source, values] of [['game', stored.values], ['profile', active.values]] as const) {
        const value = values[option.id] === undefined ? null : cleanValue(option, values[option.id])
        if (value !== null) current = { value, source }
      }
      resolved[option.id] = current
    }
    const now = this.applied.find((a) => a.gameId === game.id)
    return {
      gameId: game.id, title: game.title, emulatorId: emulator.id, emulatorName: emulator.name, problem: base.problem, options: base.options, keyStyle: base.keyStyle, game: stored.values, profiles, activeId: active.id, resolved, volume, running,
      pending: running && now ? base.options.filter((o) => now.values[o.id] !== undefined && !sameValue(now.values[o.id]!, resolved[o.id]!.value)).map((o) => o.id) : []
    }
  }

  /** Réglages que l'émulateur garde lui-même pour ce jeu (Eden, Lime3DS). */
  private async ownFile(driver: TuningDriver, emulator: Emulator, game: Game): Promise<SettingsFile | null> {
    const id = driver.perGame ? await this.titleId(game) : null
    if (!id) return null
    const path = this.locate(driver.perGame!, emulator.exePath).replace('{id}', id)
    return existsSync(path) ? settingsFile(path, driver.style) : null
  }

  /** « layer » : 'game', ou le numéro d'un profil. null enlève la valeur, qui redevient celle du niveau au-dessus. */
  setGame(game: Game, emulator: Emulator, layer: 'game' | number, optionId: string, raw: string | null): void {
    const driver = this.driver(emulator)
    let value = raw
    if (raw !== null) {
      if (optionId === VOLUME) value = String(volumeOf(raw) ?? invalid())
      else value = cleanValue((driver ? this.open(driver, emulator).options().find((o) => o.id === optionId) : null) ?? invalid(), raw) ?? invalid()
    }
    const change = (values: Values): Values => { const { [optionId]: _, ...others } = values; return value === null ? others : { ...others, [optionId]: value } }
    if (layer === 'game') {
      const { values, profileId } = this.library.gameValues(game.id, emulator.id)
      this.library.setGameValues(game.id, emulator.id, change(values), profileId)
    } else {
      const profile = this.profile(game, emulator, layer)
      this.library.updateGameProfile(profile.id, profile.name, change(profile.values))
    }
  }
  private profile(game: Game, emulator: Emulator, id: number): GameProfile { return this.profiles(game.id, emulator.id, this.driver(emulator)).find((p) => p.id === id) ?? invalid() }
  selectProfile(game: Game, emulator: Emulator, id: number): void {
    this.profile(game, emulator, id)
    this.library.setGameValues(game.id, emulator.id, this.library.gameValues(game.id, emulator.id).values, id)
  }
  /** Copie d'un profil, ou profil vide. Renvoie son numéro. */
  createProfile(game: Game, emulator: Emulator, name: string, from: number | null): number {
    const source = from === null ? null : this.profile(game, emulator, from)
    if (this.profiles(game.id, emulator.id, this.driver(emulator)).length >= 30) throw new UserError('INVALID', '30 profils au maximum par jeu.')
    return this.library.addGameProfile(game.id, emulator.id, name, source?.preset ?? 'none', source?.values ?? {})
  }
  renameProfile(game: Game, emulator: Emulator, id: number, name: string): void { this.library.updateGameProfile(id, name, this.profile(game, emulator, id).values) }
  resetProfile(game: Game, emulator: Emulator, id: number): void { const p = this.profile(game, emulator, id); this.library.updateGameProfile(id, p.name, this.presetValues(this.driver(emulator), p.preset)) }
  deleteProfile(game: Game, emulator: Emulator, id: number): void {
    this.profile(game, emulator, id)
    if (this.library.gameProfiles(game.id, emulator.id).length < 2) throw new UserError('INVALID', 'Gardez au moins un profil.')
    this.library.deleteGameProfile(id)
  }
  resetGame(game: Game, emulator: Emulator): void { this.library.setGameValues(game.id, emulator.id, {}, this.library.gameValues(game.id, emulator.id).profileId) }

  // ─── Pendant une partie ──────────────────────────────────
  private note(): void {
    mkdirSync(dirname(this.journal), { recursive: true })
    writeFileSync(this.journal, JSON.stringify(this.applied))
  }

  /**
   * Écrit les réglages du jeu avant son lancement.
   * « mixer » : le compagnon règle le volume dans Windows ; l'émulateur est alors mis à fond, sinon les deux se cumuleraient.
   */
  async prepare(game: Game, emulator: Emulator, mixer: boolean, extra: ExtraLines = async () => [], written: (wrong: string[] | 'busy') => void = () => {}): Promise<string[]> {
    const view = await this.gameView(game, emulator, false)
    const level = toLevel(view.volume.value)
    const driver = this.driver(emulator)
    const relative = view.volume.source === 'emulator' && this.library.emulatorValues(emulator.id)[VOLUME] === undefined
    const keep = (changes: Change[], volume: number): void => {
      this.applied = [...this.applied.filter((a) => a.gameId !== game.id), { gameId: game.id, changes, level: volume, relative, values: Object.fromEntries(view.options.map((o) => [o.id, view.resolved[o.id]!.value])) }]
      this.note()
    }
    if (!driver || (view.problem && driver.firstRun)) { keep([], relative ? 1 : level); return [] }
    // Volume jamais choisi : on garde exactement celui de l'émulateur, sans arrondi.
    // Jamais ouvert : ses fichiers n'existent pas encore, mais il lira ceux que la manette demande.
    const files = new Files(driver, this.paths(driver, emulator.exePath))
    const exact = relative ? driver.volume?.level(this.settledVolume(files)) ?? 1 : level
    const args = view.options.flatMap((o) => (o.args && sameValue(view.resolved[o.id]!.value, o.on!) ? o.args : []))
    if (this.busy(files)) {
      this.library.notify('info', `${emulator.name} est déjà utilisé`, `Un autre jeu tourne avec cet émulateur. « ${game.title} » démarre avec les réglages de ce jeu-là.`)
      // Le volume de l'émulateur appartient à l'autre partie : on ne touche qu'à celui de Windows.
      keep([], relative ? 1 : exact)
      // Rien n'est écrit, mais on note quelle manette aurait dû l'être.
      await extra(() => null)
      written('busy')
      return args
    }
    const own = await this.ownFile(driver, emulator, game)
    const changes: Change[] = []
    const plan = (name: string, section: string, key: string, value: string, force = false): void => {
      const main = files.file(name)
      const file = own?.get(section, `${key}\\use_global`) === 'false' ? own : main
      const before = file?.get(section, key) ?? null
      if (!file || sameValue(before, value) || (before === null && !driver.sparse)) return
      changes.push({ path: file.path, style: driver.style, section, key, before, written: value, ...(force && { force }), ...(!file.has(section) && { added: true }), ...(driver.qt && { qtBefore: file.get(section, `${key}\\default`) }) })
    }
    for (const option of view.options) {
      const { value, source } = view.resolved[option.id]!
      if (option.file && source !== 'emulator' && source !== 'native') plan(option.file, option.section, files.key(option), value)
    }
    if (driver.volume) plan(driver.volume.file, driver.volume.section, driver.volume.key, mixer ? driver.volume.full : driver.volume.raw(exact), true)
    for (const h of driver.hotkeys ?? []) {
      const raw = files.file(h.file)?.get(h.section, h.key) ?? null
      if (raw === null ? !h.builtin : boundKeys(files, h, raw) === null) plan(h.file, h.section, h.key, h.value, true)
    }

    // La manette de cette partie. Une touche choisie exprès pour ce jeu passe avant elle.
    const controls = await extra((name, section, key) => (own?.get(section, `${key}\\use_global`) === 'false' ? own : files.file(name))?.get(section, key) ?? null)
    for (const { file: name, section, key, value, wins } of controls) {
      const file = own?.get(section, `${key}\\use_global`) === 'false' ? own : files.file(name)
      const path = file?.path ?? files.paths[name]!
      const planned = changes.find((c) => c.path === path && c.section === section && c.key === key)
      if (planned && wins) { planned.written = value; continue }
      const before = file?.get(section, key) ?? null
      if (sameValue(before ?? '', value) || planned) continue
      // L'émulateur réécrit ces lignes à sa façon : elles sont rendues dans tous les cas.
      changes.push({ path, style: driver.style, section, key, before, written: value, force: true, ...(!file && { created: true }), ...(file && !file.has(section) && { added: true }), ...(driver.qt && { qtBefore: file?.get(section, `${key}\\default`) ?? null }) })
    }

    // L'émulateur va reprendre cet ancien fichier dans un nouveau, réglages de cette partie compris : ils y seront rendus aussi.
    if (driver.newer && this.contains(emulator.exePath, driver.newer.marker)) for (const c of changes) c.moved = { path: this.paths(driver.newer.driver, emulator.exePath).main!, style: driver.newer.driver.style, ...driver.newer.moved(c.key, c.before) }

    // Le journal précède l'écriture : une coupure à n'importe quel moment peut être annulée.
    keep(changes, exact)
    for (const path of new Set(changes.map((c) => c.path))) {
      if (existsSync(path)) this.secure(path)
      else { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, '') }
      const file = settingsFile(path, driver.style)
      for (const c of changes) if (c.path === path) { file.set(c.section, c.key, c.written); if (driver.qt) file.set(c.section, `${c.key}\\default`, 'false') }
      file.save()
    }
    // Relu sur le disque : ce qui n'y est pas n'est pas annoncé.
    const again = new Files(driver, files.paths)
    written(controls.filter((c) => { const own2 = own?.get(c.section, `${c.key}\\use_global`) === 'false'; return !sameValue((own2 ? settingsFile(own!.path, driver.style) : again.file(c.file))?.get(c.section, c.key) ?? '', changes.find((x) => x.section === c.section && x.key === c.key && (own2 ? x.path === own!.path : x.path === files.paths[c.file]))?.written ?? c.value) }).map((c) => c.key))
    return args
  }

  /** Lecture des fichiers d'un émulateur ; pendant une partie, telles qu'ils étaient avant elle. */
  reader(emulator: Emulator): (file: string, section: string, key: string) => string | null {
    const driver = this.driver(emulator)
    if (!driver) return () => null
    const files = new Files(driver, this.paths(driver, emulator.exePath))
    return (name, section, key) => {
      if (!files.paths[name]) return null
      const change = this.applied.flatMap((a) => a.changes).find((c) => c.path === files.paths[name] && c.section === section && c.key === key)
      return change ? change.before : files.file(name)?.get(section, key) ?? null
    }
  }

  /** Rend les anciens réglages. Ce que l'utilisateur a changé dans l'émulateur pendant la partie est gardé. */
  finish(gameId: number): void {
    const mine = this.applied.find((a) => a.gameId === gameId)
    if (!mine) return
    const moved = mine.changes.flatMap((c) => (c.moved && existsSync(c.moved.path) ? [c.moved] : []))
    if (moved.length) { const file = settingsFile(moved[0]!.path, moved[0]!.style); for (const m of moved) file.set(m.section, m.key, m.value); file.save() }
    for (const path of new Set(mine.changes.map((c) => c.path))) {
      if (!existsSync(path)) continue
      const changes = mine.changes.filter((c) => c.path === path)
      const file = settingsFile(path, changes[0]!.style)
      for (const c of changes) {
        const current = file.get(c.section, c.key)
        // Un émulateur qui n'écrit que les différences retire la ligne quand elle vaut sa valeur d'origine.
        if (!c.force && current !== null && !sameValue(current, c.written)) continue
        file.set(c.section, c.key, c.before)
        if (c.qtBefore !== undefined) file.set(c.section, `${c.key}\\default`, c.qtBefore)
      }
      for (const c of changes) if (c.added) file.dropEmpty(c.section)
      file.save()
      // Un fichier créé pour la partie disparaît avec elle, sauf si l'émulateur y a ajouté quelque chose.
      if (changes.some((c) => c.created) && !file.entries().length) rmSync(path)
    }
    this.applied = this.applied.filter((a) => a !== mine)
    this.note()
  }

  /** Une action du menu est temporaire : ce que l'émulateur en retient dans son fichier sera rendu à la fin. */
  touched(gameId: number, emulator: Emulator, actionId: string): void {
    const mine = this.applied.find((a) => a.gameId === gameId)
    const driver = this.driver(emulator)
    const action = driver && [driver.fullscreenKeys, ...driver.live].find((a) => a?.id === actionId)
    if (!mine || !driver || !action?.touches) return
    const files = this.open(driver, emulator)
    const file = files.file('main')!
    const changes = [...mine.changes]
    for (const line of action.touches) {
      const cut = line.indexOf('/'), section = line.slice(0, cut), key = line.slice(cut + 1)
      const at = changes.findIndex((c) => c.section === section && c.key === key && c.path === file.path)
      if (at >= 0) changes[at] = { ...changes[at]!, force: true }
      else changes.push({ path: file.path, style: driver.style, section, key, before: file.get(section, key), written: file.get(section, key) ?? '', force: true, ...(driver.qt && { qtBefore: file.get(section, `${key}\\default`) }) })
    }
    this.replace(mine, { changes })
  }

  /** Au démarrage : annule les changements des parties finies pendant l'absence de RETRO HUB. */
  recover(running: number[]): void { for (const { gameId } of [...this.applied]) if (!running.includes(gameId)) this.finish(gameId) }
  levelOf(gameId: number): Pick<Applied, 'level' | 'relative' | 'windows'> | null { return this.applied.find((a) => a.gameId === gameId) ?? null }
  noteWindows(gameId: number, windows: number): void { const a = this.applied.find((x) => x.gameId === gameId); if (a && a.windows === undefined) this.replace(a, { windows }) }
  private replace(old: Applied, patch: Partial<Applied>): void { this.applied = this.applied.map((a) => (a === old ? { ...a, ...patch } : a)); this.note() }
  profileName(gameId: number, emulatorId: number): string {
    const profiles = this.library.gameProfiles(gameId, emulatorId)
    const { profileId } = this.library.gameValues(gameId, emulatorId)
    return (profiles.find((p) => p.id === profileId) ?? profiles[0])?.name ?? ''
  }
  noteLevel(gameId: number, level: number): void { const a = this.applied.find((x) => x.gameId === gameId); if (a) this.replace(a, { level }) }

  /** Raccourcis de l'émulateur, avec les touches réellement enregistrées dans son fichier. */
  actions(emulator: Emulator): { fullscreen: string | null; live: { id: string; label: string; keys: string }[] } {
    const driver = this.driver(emulator)
    if (!driver) return { fullscreen: null, live: [] }
    let files: Files | null = null
    try { files = this.open(driver, emulator) } catch { /* touches d'origine */ }
    const keys = (action: LiveAction): string | null => {
      const raw = action.from && files?.file(action.from.file)?.get(action.from.section, action.from.key)
      return raw == null ? action.keys : boundKeys(files!, action.from!, raw)
    }
    return { fullscreen: driver.fullscreenKeys && keys(driver.fullscreenKeys), live: driver.live.flatMap((a) => { const k = keys(a); return k ? [{ id: a.id, label: a.label, keys: k }] : [] }) }
  }
}

/** Jamais montrés ni modifiés : comptes, identifiants, chemins récents et état des fenêtres. */
const HIDDEN = /token|username|password|serial|(^|\/)ID$|geometry|\bstate\b|State$|recent|\\default$|\\use_global$|WebService|Analytics|windowPos|\bmru\b|ban_list/i
const invalid = (): never => { throw new UserError('INVALID', 'Réglage inconnu ou valeur non prévue par l’émulateur.') }

/** Traduit une touche enregistrée par l'émulateur en combinaison à envoyer ; null si elle est vide ou inutilisable. */
function boundKeys(files: Files, { file, section, key }: { file: string; section: string; key: string }, raw: string): string | null {
  const text = raw.replace(/^"|"$/g, '')
  const code = Number(text)
  // mGBA écrit ses raccourcis en toutes lettres : « 9 » y est la touche 9.
  if (file === 'ui') return text || null
  if (files.driver.keyStyle === 'windows') {
    const mod = Number(files.file(file)!.get(section, `${key} MOD`) ?? 0)
    return code > 0 && code < 256 ? `${mod & 1 ? 'Alt+' : ''}${mod & 2 ? 'Ctrl+' : ''}${mod & 4 ? 'Shift+' : ''}#${code}` : null
  }
  if (files.driver.keyStyle !== 'qt') return text || null
  if (!(code > 0)) return null
  // Qt range Maj, Ctrl et Alt dans les bits de poids fort.
  const name = qtName(code & 0x1ffffff)
  return name && `${code & 0x4000000 ? 'Ctrl+' : ''}${code & 0x8000000 ? 'Alt+' : ''}${code & 0x2000000 ? 'Shift+' : ''}${name}`
}

/** Fichiers d'un émulateur, ouverts une seule fois. */
class Files {
  private readonly opened = new Map<string, SettingsFile | null>()
  constructor(readonly driver: TuningDriver, readonly paths: Record<string, string>) {}
  file(name: string): SettingsFile | null {
    if (!this.opened.has(name)) this.opened.set(name, existsSync(this.paths[name]!) ? settingsFile(this.paths[name]!, this.driver.style) : null)
    return this.opened.get(name)!
  }
  /** Lime3DS range les touches par profil de manette ; on suit celui qui est actif. */
  key(option: TuningOption): string { return option.key.replace('{profile}', String(Number(this.file('main')?.get('Controls', 'profile') ?? 0) + 1)) }
  read(option: TuningOption): string { return this.file(option.file!)?.get(option.section, this.key(option)) ?? option.fallback }
  /** Options que cette version de l'émulateur connaît vraiment. */
  options(): TuningOption[] { return this.driver.options.filter((o) => o.file === null || (this.file(o.file) !== null && (this.driver.sparse || this.file(o.file)!.get(o.section, this.key(o)) !== null))) }
  write(file: SettingsFile, section: string, key: string, value: string | null): void {
    file.set(section, key, value)
    if (this.driver.qt && file.get(section, `${key}\\default`) !== null) file.set(section, `${key}\\default`, 'false')
  }
}
