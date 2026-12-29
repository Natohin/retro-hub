import { Bell, FilePlus2, FolderPlus, Plus, RefreshCw, Search, SlidersHorizontal, UserRound, X } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { distinct, NO_FILTERS, type SortKey } from '@shared/library'
import type { Profile } from '@shared/types'
import { useStore } from '../store'
import { Field } from './Modal'

const LIBRARY_PAGES = ['library', 'favorites', 'recent']

export const pictureOf = (profile: Profile, kind: 'avatar' | 'banner'): string | null => profile[kind] && `rh-cover://${kind}/${profile.id}?v=${encodeURIComponent(profile[kind])}`

export function Avatar({ name, color, picture }: { name: string; color: string; picture?: string | null }): ReactNode {
  if (picture) return <img className="avatar" src={picture} alt="" draggable={false} />
  return <span className="avatar" style={{ '--tint': color } as CSSProperties}>{name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()}</span>
}

function Menu({ label, icon, badge, className = '', children }: {
  label: string; icon: ReactNode; badge?: number; className?: string; children: (close: () => void) => ReactNode
}): ReactNode {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent): void => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const escape = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }
    window.addEventListener('pointerdown', outside)
    window.addEventListener('keydown', escape, true)
    return () => { window.removeEventListener('pointerdown', outside); window.removeEventListener('keydown', escape, true) }
  }, [open])
  return (
    <div className="menu" ref={ref}>
      <button className={`icon-button ${className}`} aria-label={label} title={label} aria-expanded={open} onClick={() => setOpen(!open)}>
        {icon}{badge ? <span className="badge">{badge}</span> : null}
      </button>
      {open && <div className="popover">{children(() => setOpen(false))}</div>}
    </div>
  )
}

export function TopBar(): ReactNode {
  const { profile, setSettingsTab, data, scan, page, go, filters, setFilters, sort, setSort, call, reportScan } = useStore()
  const { preparing } = data
  const onLibrary = LIBRARY_PAGES.includes(page)
  // Chercher, filtrer ou trier depuis une autre page ouvre la bibliothèque.
  const narrow = (patch: Partial<typeof filters>): void => (onLibrary ? setFilters(patch) : go('library', patch))
  const active = [filters.platform, filters.genre, filters.publisher, filters.year, filters.category, filters.missing].filter(Boolean).length
  const unread = data.notifications.filter((n) => !n.read).length

  return (
    <header className="topbar">
      <div className="search">
        <Search size={17} />
        <input id="search" type="search" placeholder="Rechercher un jeu, une console, un éditeur" aria-label="Recherche globale"
          value={filters.query} onChange={(e) => narrow({ query: e.target.value })} />
      </div>
      <Menu label="Filtres" icon={<SlidersHorizontal size={18} />} badge={active}>{() => <div className="form">
        <Field label="Console"><select value={filters.platform} onChange={(e) => narrow({ platform: e.target.value })}>
          <option value="">Toutes</option><option value="none">À classer</option>
          {data.platforms.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select></Field>
        {([['genre', 'Genre'], ['publisher', 'Éditeur'], ['year', 'Année']] as const).map(([key, label]) => (
          <Field key={key} label={label}><select value={filters[key]} onChange={(e) => narrow({ [key]: e.target.value })}>
            <option value="">Tous</option>{distinct<string | number>(data.games.map((g) => g[key])).map((v) => <option key={v} value={String(v)}>{v}</option>)}
          </select></Field>
        ))}
        {data.categories.length > 0 && <Field label="Catégorie"><select value={filters.category} onChange={(e) => narrow({ category: e.target.value })}>
          <option value="">Toutes</option>{data.categories.map((c) => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
        </select></Field>}
        <label className="check"><input type="checkbox" checked={filters.missing} onChange={(e) => narrow({ missing: e.target.checked })} />Fichiers introuvables seulement</label>
        <button className="button" disabled={!active} onClick={() => setFilters({ ...NO_FILTERS, query: filters.query })}>Effacer les filtres</button>
      </div>}</Menu>
      <select className="sort" aria-label="Trier par" value={sort} disabled={page === 'recent'}
        onChange={(e) => { setSort(e.target.value as SortKey); if (!onLibrary) go('library') }}>
        <option value="title">Titre</option><option value="added">Ajout récent</option><option value="played">Dernière partie</option>
        <option value="year">Année</option><option value="time">Temps de jeu</option>
      </select>
      <div className="drag" />
      {preparing ? <div className="scan" role="status"><RefreshCw size={15} className="spin" /><span>Préparation du jeu{preparing.percent === null ? '…' : ` : ${preparing.percent} %`}</span></div>
        : data.searchingPc && !scan.running && <div className="scan" role="status"><RefreshCw size={15} className="spin" /><span>Recherche sur l’ordinateur…</span></div>}
      {scan.running && <div className="scan" role="status"><RefreshCw size={15} className="spin" /><span>Scan : {scan.seen} fichiers, {scan.added} ajoutés</span>
        <button className="icon-button" aria-label="Arrêter le scan" onClick={() => void call('cancelScan')}><X size={15} /></button></div>}
      <Menu label="Ajouter des jeux" className="accent" icon={<Plus size={19} />}>{(close) => <div className="choices">
        <button disabled={scan.running} onClick={async () => { close(); reportScan(await call('importFiles')) }}><FilePlus2 size={17} />Ajouter des fichiers…</button>
        <button disabled={scan.running} onClick={async () => { close(); reportScan(await call('addFolder')) }}><FolderPlus size={17} />Surveiller un dossier…</button>
        <button disabled={scan.running} onClick={async () => { close(); reportScan(await call('scanAll')) }}><RefreshCw size={17} />Scanner mes dossiers</button>
      </div>}</Menu>
      <Menu label="Notifications" icon={<Bell size={18} />} badge={unread}>{() => <div className="notes">
        {data.notifications.length === 0 && <p className="quiet">Aucune notification.</p>}
        {data.notifications.map((n) => <article key={n.id} className={`${n.kind}${n.read ? '' : ' unread'}`}><b>{n.title}</b><p>{n.body}</p>
          <time>{new Date(n.createdAt).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })}</time></article>)}
        {data.notifications.length > 0 && <div className="actions">
          <button className="button small" disabled={!unread} onClick={() => void call('markNotificationsRead')}>Tout marquer comme lu</button>
          <button className="button small" onClick={() => void call('clearNotifications')}>Effacer</button></div>}
      </div>}</Menu>
      <Menu label={`Profil : ${profile.name}`} className="round" icon={<Avatar name={profile.name} color={profile.color} picture={pictureOf(profile, 'avatar')} />}>{(close) => <div className="choices">
        <button onClick={() => { close(); go('profile') }}><UserRound size={17} />Voir mon profil</button>
        {data.profiles.map((p) => <button key={p.id} aria-current={p.id === profile.id || undefined} onClick={() => { close(); if (p.id !== profile.id) void call('switchProfile', p.id) }}>
          <Avatar name={p.name} color={p.color} picture={pictureOf(p, 'avatar')} /><span className="grow">{p.name}</span>{p.id === profile.id && <span className="quiet">Actif</span>}</button>)}
        <button onClick={() => { close(); setSettingsTab('profiles'); go('settings') }}>Gérer les profils</button>
      </div>}</Menu>
    </header>
  )
}
