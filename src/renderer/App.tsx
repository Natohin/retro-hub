import { ChartColumn, Save, Blocks, ChevronsLeft, ChevronsRight, Cpu, Gamepad2, History, House, Library as LibraryIcon, Settings as SettingsIcon, Star, UserRound, Wrench, X } from 'lucide-react'
import { useEffect, useState, type DragEvent, type ReactNode } from 'react'
import { GameEditor } from './components/GameEditor'
import { GameSavesDialog } from './components/GameSavesDialog'
import { LaunchMenu } from './components/LaunchMenu'
import { GamePanel } from './components/GamePanel'
import { TopBar } from './components/TopBar'
import { Consoles } from './pages/Consoles'
import { Emulators } from './pages/Emulators'
import { Home } from './pages/Home'
import { Library } from './pages/Library'
import { Modding } from './pages/Modding'
import { Saves } from './pages/Saves'
import { Stats } from './pages/Stats'
import { Profile } from './pages/Profile'
import { Tuning } from './pages/Tuning'
import { Settings } from './pages/Settings'
import { CARD_EXTENSION } from '@shared/card'
import { Plugins } from './pages/Plugins'
import { describeKey, SHORTCUT_ACTIONS, type ShortcutAction } from '@shared/prefs'
import { useStore, type Page } from './store'

const NAV: [Page, string, typeof House][] = [
  ['home', 'Accueil', House], ['profile', 'Profil', UserRound], ['library', 'Bibliothèque', LibraryIcon], ['consoles', 'Consoles', Gamepad2], ['favorites', 'Favoris', Star],
  ['recent', 'Récents', History], ['saves', 'Sauvegardes', Save], ['stats', 'Statistiques', ChartColumn], ['emulators', 'Émulateurs', Cpu], ['modding', 'Modding', Wrench], ['plugins', 'Plugins', Blocks], ['settings', 'Paramètres', SettingsIcon]
]

function Rail(): ReactNode {
  const { page, go } = useStore()
  const [slim, setSlim] = useState(false)
  return (
    <nav className={`rail${slim ? ' slim' : ''}`} aria-label="Navigation principale">
      <div className="logo" aria-hidden="true"><svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="19" fill="#5b3fc0" /><path d="M20 1a19 19 0 0 1 0 38z" fill="#7a5be6" />
        <path d="M10 17h4v-4h5v4h4v5h-4v4h-5v-4h-4z" fill="#fff" /><circle cx="29" cy="17" r="2.6" fill="#ffd166" /><circle cx="27" cy="24" r="2.6" fill="#fff" /></svg></div>
      <button className="icon-button" onClick={() => setSlim(!slim)} aria-label={slim ? 'Afficher les noms' : 'Réduire la barre'}>{slim ? <ChevronsRight size={17} /> : <ChevronsLeft size={17} />}</button>
      {NAV.map(([id, label, Icon]) => <button key={id} className="rail-item" aria-current={page === id || (page === 'tuning' && id === 'emulators') ? 'page' : undefined} title={label} aria-label={label} onClick={() => go(id)}><Icon size={20} /><span>{label}</span></button>)}
    </nav>
  )
}

/** Pages où l'on parcourt des jeux : le jeu sélectionné n'encombre pas les autres. */
const GAME_PAGES: Page[] = ['home', 'library', 'favorites', 'recent']

export function App(): ReactNode {
  const { data, profile, prefs, preview, savesOf, launching, edit, play, go, scan, page, selected: chosen, select, editing, toasts, toast, dismiss, viewFriend, settingsTab, setSettingsTab, call, reportScan } = useStore()
  const selected = GAME_PAGES.includes(page) ? chosen : null
  const [dropping, setDropping] = useState(false)
  const [later, setLater] = useState(false)

  const colors = preview ?? (data.themes.find((t) => t.id === prefs.theme) ?? data.themes[0]!).colors
  useEffect(() => {
    const root = document.documentElement
    for (const [name, value] of Object.entries(colors)) root.style.setProperty(`--${name}`, value)
    root.style.setProperty('--cover', `${prefs.coverSize}px`)
    root.style.setProperty('--dim', `${prefs.backgroundDim}%`)
    root.style.setProperty('--picture', prefs.background ? `url("rh-cover://background/${profile.id}?v=${encodeURIComponent(prefs.background)}")` : 'none')
    root.toggleAttribute('data-picture', prefs.background !== null)
    root.dataset.animations = prefs.animations
  }, [colors, prefs, profile.id])
  useEffect(() => {
    const run: Record<ShortcutAction, () => void> = {
      search: () => { const input = document.querySelector<HTMLInputElement>('#search'); input?.focus(); input?.select() },
      play: () => { if (selected && !selected.missing) play(selected) },
      favorite: () => { if (selected) void call('setFavorite', selected.id, !selected.favorite) },
      edit: () => { if (selected) edit(selected.id) },
      add: () => { if (!scan.running) void call('importFiles').then(reportScan) },
      scan: () => { if (!scan.running) void call('scanAll').then(reportScan) },
      layout: () => void call('updatePrefs', { layout: prefs.layout === 'grid' ? 'list' : 'grid' }),
      home: () => go('home'), library: () => go('library'), saves: () => go('saves'), stats: () => go('stats')
    }
    const press = (e: KeyboardEvent): void => {
      if (e.repeat || document.querySelector('dialog[open]')) return
      const pressed = describeKey(e)
      const action = pressed && SHORTCUT_ACTIONS.find((a) => prefs.shortcuts[a] === pressed)
      if (action) { e.preventDefault(); run[action]() }
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [prefs, selected, scan.running, call, go, play, edit, reportScan])
  useEffect(() => {
    const close = (e: KeyboardEvent): void => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) select(null) }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [select])

  const hasFiles = (e: DragEvent): boolean => e.dataTransfer.types.includes('Files')
  const drop = async (e: DragEvent): Promise<void> => {
    e.preventDefault()
    setDropping(false)
    const paths = [...e.dataTransfer.files].map((file) => window.retrohub.pathForFile(file)).filter(Boolean)
    const isCard = (path: string): boolean => path.toLowerCase().endsWith(`.${CARD_EXTENSION}`)
    const [cards, games] = [paths.filter(isCard), paths.filter((path) => !isCard(path))]
    if (cards.length) {
      const added = await call('importCards', cards)
      if (added) { toast({ kind: 'info', text: added.updated ? `Profil de ${added.name} mis à jour.` : `${added.name} est dans vos amis.` }); viewFriend(added.id) }
    }
    if (games.length) reportScan(await call('importPaths', games))
  }

  return (
    <div className="app" onDragOver={(e) => { if (hasFiles(e)) { e.preventDefault(); setDropping(true) } }}
      onDragLeave={(e) => { if (!e.relatedTarget) setDropping(false) }} onDrop={(e) => void drop(e)}>
      <Rail />
      <TopBar />
      <main>
        {data.update && !later && !(page === 'settings' && settingsTab === 'care') && <div className="banner" role="status"><span>RETRO HUB {data.update.version} est disponible.</span>
          <div className="actions"><button className="button small" onClick={() => setLater(true)}>Plus tard</button><button className="button small primary" onClick={() => { setSettingsTab('care'); go('settings') }}>Voir et mettre à jour</button></div></div>}
        {selected && <GamePanel game={selected} />}
        <div className="page" key={page}>
          {page === 'home' && <Home />}
          {page === 'profile' && <Profile />}
          {(page === 'library' || page === 'favorites' || page === 'recent') && <Library kind={page} />}
          {page === 'consoles' && <Consoles />}
          {page === 'saves' && <Saves />}
          {page === 'stats' && <Stats />}
          {page === 'emulators' && <Emulators />}
          {page === 'modding' && <Modding />}
          {page === 'plugins' && <Plugins />}
          {page === 'tuning' && <Tuning />}
          {page === 'settings' && <Settings />}
        </div>
      </main>
      {launching && <LaunchMenu key={launching.id} game={launching} />}
      {editing && <GameEditor key={editing.id} game={editing} />}
      {savesOf && <GameSavesDialog key={savesOf.id} game={savesOf} />}
      {dropping && <div className="dropzone">Déposez vos jeux ou la carte d’un ami</div>}
      <div className="toasts" role="status">{toasts.map((t) => <div key={t.id} className={`toast ${t.kind}`}><span>{t.text}</span>
        {t.action && <button className="button small" onClick={() => { t.action!.run(); dismiss(t.id) }}>{t.action.label}</button>}
        <button className="icon-button" aria-label="Fermer" onClick={() => dismiss(t.id)}><X size={15} /></button></div>)}</div>
    </div>
  )
}
