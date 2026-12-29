import { FolderHeart, History, LayoutGrid, Library as LibraryIcon, List, Star, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { filterGames, NO_FILTERS, sortGames } from '@shared/library'
import { useStore } from '../store'
import { GameGrid, SectionBar } from '../components/Shelf'
import { EmptyLibrary } from './Home'

export function Library({ kind }: { kind: 'library' | 'favorites' | 'recent' }): ReactNode {
  const { prefs, setSettingsTab, go, data, filters, setFilters, sort, platformName, call } = useStore()
  const base = kind === 'favorites' ? data.games.filter((g) => g.favorite) : kind === 'recent' ? data.games.filter((g) => g.lastPlayedAt) : data.games
  const games = sortGames(filterGames(base, filters, platformName), kind === 'recent' ? 'played' : sort)
  const title = { library: 'Bibliothèque', favorites: 'Favoris', recent: 'Récemment joués' }[kind]
  const icon = { library: <LibraryIcon size={18} />, favorites: <Star size={18} />, recent: <History size={18} /> }[kind]
  const platform = filters.platform === 'none' ? 'À classer' : filters.platform && platformName(filters.platform)
  const tags = ([['platform', platform], ['genre', filters.genre], ['publisher', filters.publisher], ['year', filters.year], ['category', data.categories.find((c) => String(c.id) === filters.category)?.name], ['missing', filters.missing && 'Introuvables']] as const).filter(([, v]) => v)
  if (data.games.length === 0) return <EmptyLibrary />
  return (
    <section>
      <SectionBar icon={icon} title={title}>
        <span className="count">{games.length} jeu{games.length > 1 ? 'x' : ''}</span>
        <button className="icon-button" aria-label="Gérer les catégories" title="Gérer les catégories" onClick={() => { setSettingsTab('general'); go('settings') }}><FolderHeart size={17} /></button>
        <button className="icon-button" onClick={() => void call('updatePrefs', { layout: prefs.layout === 'grid' ? 'list' : 'grid' })}
          aria-label={prefs.layout === 'grid' ? 'Afficher en liste' : 'Afficher en grille'} title={prefs.layout === 'grid' ? 'Afficher en liste' : 'Afficher en grille'}>{prefs.layout === 'grid' ? <List size={18} /> : <LayoutGrid size={17} />}</button>
        <input type="range" disabled={prefs.layout === 'list'} key={prefs.coverSize} min={96} max={220} step={4} defaultValue={prefs.coverSize} aria-label="Taille des jaquettes" title="Taille des jaquettes"
          onInput={(e) => document.documentElement.style.setProperty('--cover', `${e.currentTarget.value}px`)}
          onPointerUp={(e) => void call('updatePrefs', { coverSize: Number(e.currentTarget.value) })}
          onKeyUp={(e) => void call('updatePrefs', { coverSize: Number(e.currentTarget.value) })} />
      </SectionBar>
      {tags.length > 0 && <div className="tags">{tags.map(([key, value]) => (
        <button key={key} className="tag" onClick={() => setFilters({ [key]: NO_FILTERS[key] })} aria-label={`Enlever le filtre ${value}`}>{value}<X size={13} /></button>
      ))}</div>}
      {games.length > 0 ? <GameGrid key={kind + JSON.stringify(filters) + sort} games={games} /> : <div className="empty small">
        {base.length > 0 ? <><p>Aucun jeu ne correspond à cette recherche.</p><button className="button" onClick={() => setFilters(NO_FILTERS)}>Tout afficher</button></>
          : <p>{kind === 'favorites' ? 'Sélectionnez un jeu puis « Favori » pour le retrouver ici.' : 'Les jeux que vous lancez apparaîtront ici.'}</p>}
      </div>}
    </section>
  )
}
