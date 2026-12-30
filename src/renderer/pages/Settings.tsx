import { FolderHeart, FolderOpen, FolderPlus, FolderSync, HardDrive, Image, Info, Keyboard, LayoutDashboard, Palette, Pencil, Play, Plus, RefreshCw, Sparkles, Trash2, User, X } from 'lucide-react'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { DEFAULT_PREFS, describeKey, isUsableShortcut, SHELVES, SHORTCUT_ACTIONS, SHORTCUTS, type ShelfId, type ShortcutAction } from '@shared/prefs'
import { COLOR_LABELS, readabilityProblems } from '@shared/themes'
import type { Category, Prefs, Profile, Theme, ThemeColors } from '@shared/types'
import { Confirm, Field, Modal } from '../components/Modal'
import { SectionBar } from '../components/Shelf'
import { Avatar, pictureOf } from '../components/TopBar'
import { Maintenance } from './Maintenance'
import { useStore, type SettingsTab } from '../store'

const TABS: [SettingsTab, string][] = [['general', 'Général'], ['look', 'Apparence'], ['profiles', 'Profils'], ['keys', 'Raccourcis'], ['care', 'Maintenance']]

export function Settings(): ReactNode {
  const { settingsTab, setSettingsTab } = useStore()
  return (
    <>
      <div className="tabs" role="tablist">{TABS.map(([id, label]) => <button key={id} role="tab" aria-selected={settingsTab === id} onClick={() => setSettingsTab(id)}>{label}</button>)}</div>
      {settingsTab === 'general' && <General />}
      {settingsTab === 'look' && <Look />}
      {settingsTab === 'profiles' && <Profiles />}
      {settingsTab === 'keys' && <Keys />}
      {settingsTab === 'care' && <Maintenance />}
    </>
  )
}

function Option({ title, hint, children }: { title: string; hint?: string; children: ReactNode }): ReactNode {
  return <label className="option"><span><b>{title}</b>{hint && <span className="quiet">{hint}</span>}</span>{children}</label>
}

function General(): ReactNode {
  const { data, call, toast, reportScan, scan, openTuning } = useStore()
  const [searching, setSearching] = useState(false)
  const { settings } = data
  const relocated = (count: number | null | undefined): void => {
    if (typeof count === 'number') toast({ kind: 'info', text: count ? `Emplacement changé, ${count} jeu(x) retrouvé(s).` : 'Emplacement changé.' })
  }
  const places = [['games', 'Bibliothèque de jeux', settings.gamesDir], ['saves', 'Copies de sécurité', settings.savesDir]] as const
  return (
    <>
      <section className="shelf">
        <SectionBar icon={<HardDrive size={18} />} title="Emplacements" />
        <ul className="lines">
          {places.map(([kind, label, path]) => <li key={kind}><div className="grow"><b>{label}</b><span className="mono">{path}</span></div>
            <button className="button small" onClick={() => void call('openDirectory', kind)}><FolderOpen size={15} />Ouvrir</button>
            <button className="button small" onClick={async () => relocated(await call('chooseDirectory', kind))}>Changer…</button></li>)}
          <li><div className="grow"><b>Programme et données</b><span className="mono">{data.home}</span></div>
            <button className="button small" onClick={() => void call('openDirectory', 'home')}><FolderOpen size={15} />Ouvrir</button></li>
        </ul>
        <p className="quiet block">Changer un emplacement ne déplace aucun fichier. Déplacez d’abord le dossier dans l’Explorateur, puis indiquez ici sa nouvelle place : les jeux gardent leurs informations.</p>
      </section>
      <section className="shelf">
        <SectionBar icon={<FolderSync size={18} />} title="Dossiers surveillés">
          <button className="button small" disabled={scan.running} onClick={async () => reportScan(await call('scanAll'))}><RefreshCw size={15} />Tout scanner</button>
          <button className="button small primary" disabled={scan.running} onClick={async () => reportScan(await call('addFolder'))}><FolderPlus size={15} />Ajouter un dossier</button>
        </SectionBar>
        {data.folders.length === 0 ? <p className="quiet block">Seule la bibliothèque de jeux est surveillée pour l’instant.</p> : <ul className="lines">{data.folders.map((f) => (
          <li key={f.id}><div className="grow"><span className="mono">{f.path}</span><span className="quiet">{f.lastScanAt ? `Scanné le ${new Date(f.lastScanAt).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })}` : 'Pas encore scanné'}</span></div>
            <button className="button small" onClick={async () => relocated(await call('relocateFolder', f.id))}>Dossier déplacé…</button>
            <button className="icon-button" aria-label={`Ne plus surveiller ${f.path}`} title="Ne plus surveiller (les jeux restent)" onClick={() => void call('removeFolder', f.id)}><X size={16} /></button></li>
        ))}</ul>}
        {data.ignoredCount > 0 && <div className="banner"><p>{data.ignoredCount} jeu(x) retiré(s) de la bibliothèque sont ignorés par les scans.</p>
          <button className="button small" onClick={() => void call('clearIgnored')}>Les autoriser à nouveau</button></div>}
      </section>
      <section className="shelf">
        <SectionBar icon={<Sparkles size={18} />} title="Automatismes">
          <button className="button small" disabled={data.searchingPc || scan.running} onClick={() => void call('searchPc')}><RefreshCw size={15} />{data.searchingPc ? 'Recherche…' : 'Chercher sur l’ordinateur'}</button>
          <button className="button small" disabled={!settings.autoCovers || searching} onClick={async () => {
            setSearching(true)
            const found = await call('findCovers', null)
            setSearching(false)
            if (found !== undefined) toast({ kind: 'info', text: found ? `${found} jaquette(s) ajoutée(s).` : 'Aucune nouvelle jaquette trouvée.' })
          }}><Image size={15} />{searching ? 'Recherche…' : 'Chercher les jaquettes manquantes'}</button></SectionBar>
        <Option title="Ajouter seuls les nouveaux jeux et émulateurs" hint="Dès qu’ils apparaissent dans un dossier surveillé. Aucun programme n’est lancé."><input type="checkbox" checked={settings.autoAdd} onChange={(e) => void call('updateSettings', { autoAdd: e.target.checked })} /></Option>
        <Option title="Chercher sur tout l’ordinateur au démarrage" hint="Jeux et émulateurs, sur tous les disques, où qu’ils soient. Rien n’est déplacé ni envoyé sur internet."><input type="checkbox" checked={settings.searchPc} onChange={(e) => void call('updateSettings', { searchPc: e.target.checked })} /></Option>
        {!settings.autoAdd && <Option title="Scanner les dossiers au démarrage"><input type="checkbox" checked={settings.scanOnStart} onChange={(e) => void call('updateSettings', { scanOnStart: e.target.checked })} /></Option>}
        <Option title="Chercher les jaquettes sur internet" hint="Base publique libretro-thumbnails. Seuls la console et le nom de l’image demandée lui sont envoyés."><input type="checkbox" checked={settings.autoCovers} onChange={(e) => void call('updateSettings', { autoCovers: e.target.checked })} /></Option>
      </section>
      <section className="shelf">
        <SectionBar icon={<Play size={18} />} title="Jeu et sauvegardes"><button className="button small" onClick={() => openTuning('global')}>Volume, affichage et menus de jeu</button></SectionBar>
        <Option title="Copier les sauvegardes après chaque partie" hint="Seulement si elles ont changé, jusqu’à 256 Mo par jeu."><input type="checkbox" checked={settings.autoBackup} onChange={(e) => void call('updateSettings', { autoBackup: e.target.checked })} /></Option>
        <Option title="Copies automatiques gardées par jeu" hint="Les plus anciennes sont supprimées. Vos copies manuelles sont toujours gardées.">
          <select value={settings.keepBackups} onChange={(e) => void call('updateSettings', { keepBackups: Number(e.target.value) })}>{[...new Set([3, 5, 10, 20, 50, settings.keepBackups])].sort((x, y) => x - y).map((n) => <option key={n}>{n}</option>)}</select></Option>
        <Option title="Réduire RETRO HUB pendant le jeu"><input type="checkbox" checked={settings.minimizeOnLaunch} onChange={(e) => void call('updateSettings', { minimizeOnLaunch: e.target.checked })} /></Option>
      </section>
      <Categories />
      <section className="shelf">
        <SectionBar icon={<Info size={18} />} title="À propos" />
        <ul className="lines"><li><div className="grow"><b>RETRO HUB {data.version}</b><span className="quiet">Consoles, modèles d’émulateurs et thèmes supplémentaires : dossier config. En cas de souci : dossier logs.</span></div>
          <button className="button small" onClick={() => void call('openDirectory', 'config')}>Ouvrir config</button>
          <button className="button small" onClick={() => void call('openDirectory', 'logs')}>Ouvrir logs</button></li></ul>
      </section>
    </>
  )
}

function Categories(): ReactNode {
  const { data, call, go } = useStore()
  const [name, setName] = useState('')
  const [renaming, setRenaming] = useState<Category | null>(null)
  const [deleting, setDeleting] = useState<Category | null>(null)
  return (
    <section className="shelf">
      <SectionBar icon={<FolderHeart size={18} />} title="Mes catégories" />
      <form className="with-button block" onSubmit={async (e) => { e.preventDefault(); if (await call('createCategory', name)) setName('') }}>
        <Field label="Nouvelle catégorie" hint="Rangez ensuite vos jeux depuis leurs paramètres."><input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></Field>
        <button className="button" disabled={!name.trim()}><Plus size={16} />Créer</button>
      </form>
      <ul className="lines">{data.categories.map((c) => <li key={c.id}>
        {renaming?.id === c.id ? <form className="with-button grow" onSubmit={async (e) => { e.preventDefault(); await call('renameCategory', c.id, renaming.name); setRenaming(null) }}>
          <input autoFocus aria-label="Nouveau nom" maxLength={40} value={renaming.name} onChange={(e) => setRenaming({ ...renaming, name: e.target.value })} /><button className="button">Renommer</button></form>
          : <><b className="grow">{c.name}</b><span className="count">{data.games.filter((g) => g.categoryIds.includes(c.id)).length} jeu(x)</span>
            <button className="button small" onClick={() => go('library', { category: String(c.id) })}>Voir</button>
            <button className="icon-button" aria-label={`Renommer ${c.name}`} title="Renommer" onClick={() => setRenaming(c)}><Pencil size={15} /></button>
            <button className="icon-button" aria-label={`Supprimer ${c.name}`} title="Supprimer" onClick={() => setDeleting(c)}><Trash2 size={16} /></button></>}
      </li>)}</ul>
      {deleting && <Confirm title={`Supprimer « ${deleting.name} » ?`} action="Supprimer" text="La catégorie disparaît, les jeux restent dans la bibliothèque." onClose={() => setDeleting(null)} onConfirm={() => void call('deleteCategory', deleting.id)} />}
    </section>
  )
}

function Look(): ReactNode {
  const { data, prefs, call } = useStore()
  const [creating, setCreating] = useState(false)
  const [deleting, setDeleting] = useState<Theme | null>(null)
  const current = data.themes.find((t) => t.id === prefs.theme) ?? data.themes[0]!
  const set = (patch: Partial<Omit<Prefs, 'background'>>): void => void call('updatePrefs', patch)
  const toggleShelf = (id: ShelfId): void => set({ hiddenShelves: prefs.hiddenShelves.includes(id) ? prefs.hiddenShelves.filter((s) => s !== id) : [...prefs.hiddenShelves, id] })
  return (
    <>
      <section className="shelf">
        <SectionBar icon={<Palette size={18} />} title="Thème"><button className="button small primary" onClick={() => setCreating(true)}><Plus size={15} />Créer un thème</button></SectionBar>
        <div className="themes">{data.themes.map((t) => <div key={t.id} className="theme">
          <button aria-pressed={t.id === current.id} aria-label={`Thème ${t.name}`} onClick={() => set({ theme: t.id })}>
            <span className="swatch" style={{ background: t.colors.bg }}><i style={{ background: t.colors.bar }} /><i style={{ background: `linear-gradient(90deg, ${t.colors.solid} 0 30%, ${t.colors.accent} 30% 40%, ${t.colors.raised} 40%)` } as CSSProperties} /></span>
            <span className="theme-name">{t.name}</span></button>
          {!t.builtin && <button className="icon-button" aria-label={`Supprimer le thème ${t.name}`} onClick={() => setDeleting(t)}><Trash2 size={15} /></button>}
        </div>)}</div>
      </section>
      <section className="shelf">
        <SectionBar icon={<Image size={18} />} title="Arrière-plan" />
        <div className="option"><span className="quiet">{prefs.background ? 'Une image personnelle est affichée.' : 'Aucune image, le fond du thème est utilisé.'}</span>
          <button className="button small" onClick={() => void call('chooseBackground')}>Choisir une image…</button>
          {prefs.background && <button className="button small" onClick={() => void call('clearBackground')}>Enlever</button>}</div>
        {prefs.background && <Option title="Voile sur l’image" hint="Plus il est fort, plus le texte est lisible."><input key={prefs.backgroundDim} type="range" min={40} max={95} defaultValue={prefs.backgroundDim}
          onInput={(e) => document.documentElement.style.setProperty('--dim', `${e.currentTarget.value}%`)} onPointerUp={(e) => set({ backgroundDim: Number(e.currentTarget.value) })} onKeyUp={(e) => set({ backgroundDim: Number(e.currentTarget.value) })} /></Option>}
      </section>
      <section className="shelf">
        <SectionBar icon={<LayoutDashboard size={18} />} title="Disposition" />
        <Option title="Bibliothèque"><select value={prefs.layout} onChange={(e) => set({ layout: e.target.value as Prefs['layout'] })}><option value="grid">Grille de jaquettes</option><option value="list">Liste détaillée</option></select></Option>
        <Option title="Taille des jaquettes"><input key={prefs.coverSize} type="range" min={96} max={220} step={4} defaultValue={prefs.coverSize} onPointerUp={(e) => set({ coverSize: Number(e.currentTarget.value) })} onKeyUp={(e) => set({ coverSize: Number(e.currentTarget.value) })} /></Option>
        <Option title="Animations"><select value={prefs.animations} onChange={(e) => set({ animations: e.target.value as Prefs['animations'] })}><option value="full">Complètes</option><option value="reduced">Réduites</option><option value="none">Aucune</option></select></Option>
        <div className="option"><b>Étagères de l’accueil</b></div>
        <div className="tags block">{(Object.keys(SHELVES) as ShelfId[]).map((id) => { const on = !prefs.hiddenShelves.includes(id); return <button key={id} className={`tag${on ? ' is-on' : ''}`} aria-pressed={on} onClick={() => toggleShelf(id)}>{SHELVES[id]}</button> })}</div>
      </section>
      {creating && <ThemeEditor start={current.colors} onClose={() => setCreating(false)} />}
      {deleting && <Confirm title={`Supprimer le thème « ${deleting.name} » ?`} action="Supprimer" text="Les profils qui l’utilisent reviendront au thème par défaut." onClose={() => setDeleting(null)} onConfirm={() => void call('deleteTheme', deleting.id)} />}
    </>
  )
}

function ThemeEditor({ start, onClose }: { start: ThemeColors; onClose: () => void }): ReactNode {
  const { call, setPreview } = useStore()
  const [name, setName] = useState('')
  const [colors, setColors] = useState(start)
  useEffect(() => { setPreview(colors) }, [colors, setPreview])
  useEffect(() => () => setPreview(null), [setPreview])
  const problems = readabilityProblems(colors)
  return (
    <Modal title="Créer un thème" onClose={onClose} footer={<><button className="button" onClick={onClose}>Annuler</button>
      <button className="button primary" disabled={!name.trim()} onClick={async () => { if (await call('saveTheme', name, colors)) onClose() }}>Enregistrer</button></>}>
      <div className="form">
        <Field label="Nom du thème"><input value={name} maxLength={40} autoFocus onChange={(e) => setName(e.target.value)} /></Field>
        <div className="color-grid">{(Object.keys(COLOR_LABELS) as (keyof ThemeColors)[]).map((key) => <Field key={key} label={COLOR_LABELS[key]}>
          <input type="color" value={colors[key]} onChange={(e) => setColors({ ...colors, [key]: e.target.value })} /></Field>)}</div>
        {problems.length > 0 && <p className="warning">Difficile à lire : {problems.join(', ')}.</p>}
      </div>
    </Modal>
  )
}

const PROFILE_COLORS = ['#6a47d6', '#17699b', '#1c7a43', '#b52c70', '#b83a2d', '#8a5a12']

function Profiles(): ReactNode {
  const { data, profile, call } = useStore()
  const [form, setForm] = useState<{ id: number | null; name: string; color: string } | null>(null)
  const [deleting, setDeleting] = useState<Profile | null>(null)
  const save = async (): Promise<void> => {
    if (!form) return
    // `undefined` signale un échec, déjà affiché : la fenêtre reste ouverte.
    const saved = form.id === null ? await call('createProfile', form.name, form.color) : await call('updateProfile', form.id, form.name, form.color)
    if (saved) setForm(null)
  }
  return (
    <section className="shelf">
      <SectionBar icon={<User size={18} />} title="Profils"><button className="button small primary" onClick={() => setForm({ id: null, name: '', color: PROFILE_COLORS[data.profiles.length % PROFILE_COLORS.length]! })}><Plus size={15} />Nouveau profil</button></SectionBar>
      <p className="quiet block">Chaque profil a ses favoris, son historique, ses catégories et son apparence. Les fichiers de sauvegarde des émulateurs restent communs ; les copies de sécurité portent le nom du profil.</p>
      <ul className="lines">{data.profiles.map((p) => <li key={p.id}><Avatar name={p.name} color={p.color} picture={pictureOf(p, 'avatar')} /><b className="grow">{p.name}</b>
        {p.id === profile.id ? <span className="quiet">Actif</span> : <button className="button small" onClick={() => void call('switchProfile', p.id)}>Utiliser</button>}
        <button className="icon-button" aria-label={`Modifier ${p.name}`} title="Modifier" onClick={() => setForm({ id: p.id, name: p.name, color: p.color })}><Pencil size={15} /></button>
        <button className="icon-button" disabled={data.profiles.length === 1} aria-label={`Supprimer ${p.name}`} title={data.profiles.length === 1 ? 'Gardez au moins un profil' : 'Supprimer'} onClick={() => setDeleting(p)}><Trash2 size={16} /></button></li>)}</ul>
      {form && <Modal narrow title={form.id === null ? 'Nouveau profil' : 'Modifier le profil'} onClose={() => setForm(null)} footer={<><button className="button" onClick={() => setForm(null)}>Annuler</button><button className="button primary" disabled={!form.name.trim()} onClick={() => void save()}>Enregistrer</button></>}>
        <div className="form"><Field label="Nom du profil"><input autoFocus maxLength={40} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Couleur"><input type="color" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} /></Field></div></Modal>}
      {deleting && <Confirm title={`Supprimer ${deleting.name} ?`} action="Supprimer" onClose={() => setDeleting(null)} onConfirm={() => void call('deleteProfile', deleting.id)}
        text="Ses favoris, catégories, réglages et tout son historique de jeu seront effacés définitivement. Les jeux et les copies de sécurité restent." />}
    </section>
  )
}

const KEY_NAMES: Record<string, string> = { Enter: 'Entrée', Space: 'Espace', Shift: 'Maj', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Delete: 'Suppr', Backspace: 'Retour' }

function Keys(): ReactNode {
  const { prefs, call, toast } = useStore()
  const [recording, setRecording] = useState<ShortcutAction | null>(null)
  const assign = (action: ShortcutAction, value: string): void => { setRecording(null); void call('updatePrefs', { shortcuts: { ...prefs.shortcuts, [action]: value } }) }
  return (
    <section className="shelf">
      <SectionBar icon={<Keyboard size={18} />} title="Raccourcis clavier"><button className="button small" onClick={() => void call('updatePrefs', { shortcuts: DEFAULT_PREFS.shortcuts })}>Rétablir les raccourcis</button></SectionBar>
      <p className="quiet block">Cliquez sur un raccourci, puis appuyez sur les nouvelles touches. Échap annule.</p>
      <ul className="lines two">{SHORTCUT_ACTIONS.map((action) => <li key={action}><b className="grow">{SHORTCUTS[action][0]}</b>
        <button className={`button small key${recording === action ? ' is-recording' : ''}`} aria-label={`Raccourci : ${SHORTCUTS[action][0]}`} onClick={() => setRecording(action)} onBlur={() => setRecording(null)}
          onKeyDown={(e) => {
            if (recording !== action) return
            e.preventDefault()
            e.stopPropagation()
            if (e.key === 'Escape') { setRecording(null); return }
            const pressed = describeKey(e)
            if (!pressed) return
            if (isUsableShortcut(pressed)) assign(action, pressed)
            else toast({ kind: 'error', text: 'Utilisez Ctrl ou Alt avec une touche, ou une touche de fonction.' })
          }}>{recording === action ? 'Appuyez…' : prefs.shortcuts[action]?.split('+').map((k) => KEY_NAMES[k] ?? k).join(' + ') || 'Aucun'}</button>
        <button className="icon-button" disabled={!prefs.shortcuts[action]} aria-label={`Enlever le raccourci ${SHORTCUTS[action][0]}`} title="Enlever" onClick={() => assign(action, '')}><X size={15} /></button></li>)}</ul>
    </section>
  )
}
