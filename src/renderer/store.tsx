import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { ApiMethod, Bridge, RetroHubApi } from '@shared/api'
import { NO_FILTERS, type Filters, type SortKey } from '@shared/library'
import type { Game, Platform, Prefs, Profile, Result, ScanProgress, ScanResult, Snapshot, ThemeColors } from '@shared/types'

declare global { interface Window { retrohub: Bridge } }

export type Page = 'profile' | 'home' | 'library' | 'consoles' | 'favorites' | 'recent' | 'saves' | 'stats' | 'emulators' | 'pads' | 'modding' | 'plugins' | 'settings' | 'tuning'
export interface TuningView { tab: 'global' | 'emulator' | 'game'; id: number | null }
export type SettingsTab = 'general' | 'look' | 'profiles' | 'keys' | 'care'
export interface Toast { id: number; kind: 'info' | 'error'; text: string; action?: { label: string; run: () => void } }

type Value<K extends ApiMethod> = Awaited<ReturnType<RetroHubApi[K]>>
/** Appelle le processus principal. En cas d'échec, l'erreur est affichée et `undefined` est renvoyé. */
type Call = <K extends ApiMethod>(method: K, ...args: Parameters<RetroHubApi[K]>) => Promise<Value<K> | undefined>

interface Store {
  data: Snapshot
  scan: ScanProgress
  page: Page
  go: (page: Page, filters?: Partial<Filters>) => void
  filters: Filters
  setFilters: (patch: Partial<Filters>) => void
  sort: SortKey
  setSort: (sort: SortKey) => void
  selected: Game | null
  select: (id: number | null) => void
  editing: Game | null
  edit: (id: number | null) => void
  /** Jeu dont la fenêtre des sauvegardes est ouverte. */
  savesOf: Game | null
  openSaves: (id: number | null) => void
  profile: Profile
  prefs: Prefs
  /** Ami dont le profil est affiché ; null pour le sien. */
  friendId: number | null
  viewFriend: (id: number | null) => void
  settingsTab: SettingsTab
  setSettingsTab: (tab: SettingsTab) => void
  /** Couleurs essayées dans l'éditeur de thème, avant enregistrement. */
  preview: ThemeColors | null
  setPreview: (colors: ThemeColors | null) => void
  platform: (id: string | null) => Platform | null
  platformName: (id: string | null) => string
  hasEmulator: (game: Game) => boolean
  /** Montre d'abord le menu de lancement, sauf si l'utilisateur l'a désactivé. */
  play: (game: Game) => void
  launching: Game | null
  launch: (id: number | null) => void
  tuning: TuningView
  openTuning: (tab: TuningView['tab'], id?: number) => void
  call: Call
  toasts: Toast[]
  toast: (toast: Omit<Toast, 'id'>) => void
  dismiss: (id: number) => void
  reportScan: (result: ScanResult | null | undefined) => void
}

const Context = createContext<Store | null>(null)
export const useStore = (): Store => useContext(Context)!

export function StoreProvider({ children }: { children: ReactNode }): ReactNode {
  const [data, setData] = useState<Snapshot | null>(null)
  const [scan, setScan] = useState<ScanProgress | null>(null)
  const [failure, setFailure] = useState('')
  const [page, setPage] = useState<Page>('home')
  const [filters, setFilterState] = useState<Filters>(NO_FILTERS)
  const [sort, setSort] = useState<SortKey>('title')
  const [selectedId, select] = useState<number | null>(null)
  const [editingId, edit] = useState<number | null>(null)
  const [savesId, openSaves] = useState<number | null>(null)
  const [friendId, setFriendId] = useState<number | null>(null)
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general')
  const [preview, setPreview] = useState<ThemeColors | null>(null)
  const [launchingId, launch] = useState<number | null>(null)
  const [tuning, setTuning] = useState<TuningView>({ tab: 'global', id: null })
  const [toasts, setToasts] = useState<Toast[]>([])
  const nextToast = useRef(1)

  const dismiss = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), [])
  const toast = useCallback((item: Omit<Toast, 'id'>) => {
    const id = nextToast.current++
    setToasts((list) => [...list.slice(-2), { ...item, id }])
    setTimeout(() => dismiss(id), item.kind === 'error' ? 9000 : 5000)
  }, [dismiss])

  const go = useCallback((target: Page, patch?: Partial<Filters>) => {
    setPage(target)
    setFriendId(null)
    setFilterState({ ...NO_FILTERS, ...patch })
  }, [])

  const openTuning = useCallback((tab: TuningView['tab'], id?: number) => { setPage('tuning'); setTuning({ tab, id: id ?? null }) }, [])

  const viewFriend = useCallback((id: number | null) => { setPage('profile'); setFriendId(id) }, [])

  const call = useCallback<Call>(async (method, ...args) => {
    const result = (await window.retrohub.invoke(method, args)) as Result<never>
    if (result.ok) return result.value
    const setup = ['NO_EMULATOR', 'EMULATOR_MISSING', 'CORE_MISSING'].includes(result.code)
    toast({ kind: 'error', text: result.message, ...(setup && { action: { label: 'Émulateurs', run: () => go('emulators') } }) })
    return undefined
  }, [toast, go])

  useEffect(() => {
    let current = 0
    const refresh = async (): Promise<void> => {
      const turn = ++current
      const result = (await window.retrohub.invoke('snapshot', [])) as Result<Snapshot>
      // Une réponse dépassée par une demande plus récente est ignorée.
      if (turn !== current) return
      if (result.ok) { setData(result.value); setScan(result.value.scan) } else setFailure(result.message)
    }
    const stop = [window.retrohub.onChanged(() => void refresh()), window.retrohub.onScan(setScan), window.retrohub.onTuning((id) => openTuning('game', id))]
    void refresh()
    return () => stop.forEach((off) => off())
  }, [openTuning])

  const store = useMemo<Store | null>(() => {
    if (!data || !scan) return null
    const platforms = new Map(data.platforms.map((p) => [p.id, p]))
    const ready = new Set(data.emulators.filter((e) => e.exeExists).flatMap((e) => e.platforms.map((p) => p.platformId)))
    const platform = (id: string | null): Platform | null => (id ? platforms.get(id) ?? null : null)
    const profile = data.profiles.find((p) => p.id === data.settings.activeProfile) ?? data.profiles[0]!
    const hasEmulator = (game: Game): boolean => game.emulatorId !== null || (game.platformId !== null && ready.has(game.platformId))
    return {
      launching: data.games.find((g) => g.id === launchingId) ?? null, launch, tuning, openTuning,
      profile, prefs: profile.prefs, openSaves, friendId, viewFriend, settingsTab, setSettingsTab, preview, setPreview,
      savesOf: data.games.find((g) => g.id === savesId) ?? null,
      data, scan, page, go, filters, sort, setSort, select, edit, platform, call, toasts, toast, dismiss,
      setFilters: (patch) => setFilterState((old) => ({ ...old, ...patch })),
      selected: data.games.find((g) => g.id === selectedId) ?? null,
      editing: data.games.find((g) => g.id === editingId) ?? null,
      platformName: (id) => platform(id)?.name ?? 'À classer',
      hasEmulator,
      play: (game) => {
        select(game.id)
        if (data.settings.launch.ask && hasEmulator(game) && !data.runningGameIds.includes(game.id)) launch(game.id)
        else void call('play', game.id)
      },
      reportScan: (result) => {
        if (!result) return
        const parts = [`${result.added} jeu(x) ajouté(s)`]
        if (result.relinked) parts.push(`${result.relinked} retrouvé(s) ailleurs`)
        if (result.known) parts.push(`${result.known} déjà présent(s)`)
        if (result.missing) parts.push(`${result.missing} introuvable(s)`)
        if (result.unrecognized) parts.push(`${result.unrecognized} fichier(s) non reconnu(s)`)
        toast({ kind: result.errors.length ? 'error' : 'info', text: (result.cancelled ? 'Scan interrompu : ' : '') + parts.join(', ') + '.' })
      }
    }
  }, [data, scan, page, go, filters, sort, selectedId, editingId, savesId, friendId, viewFriend, settingsTab, preview, launchingId, tuning, openTuning, call, toasts, toast, dismiss])

  if (failure) return <p className="boot">RETRO HUB n’a pas pu charger la bibliothèque : {failure}</p>
  if (!store) return <p className="boot">Chargement…</p>
  return <Context.Provider value={store}>{children}</Context.Provider>
}
