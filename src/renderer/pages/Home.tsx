import { FolderHeart, FolderPlus, Gamepad2, Play, RefreshCw, Sparkles, Star } from 'lucide-react'
import type { ReactNode } from 'react'
import { sortGames } from '@shared/library'
import type { ShelfId } from '@shared/prefs'
import { useStore } from '../store'
import { GameCard } from '../components/GameCard'
import { Shelf } from '../components/Shelf'
import { ConsoleTile } from './Consoles'

const SHELF_SIZE = 30

export function EmptyLibrary(): ReactNode {
  const { data, call, reportScan, scan } = useStore()
  return (
    <div className="empty">
      <h1>Votre bibliothèque attend ses premiers jeux</h1>
      <p>Copiez vos jeux dans <span className="mono">{data.settings.gamesDir}</span> puis lancez un scan, choisissez un dossier que vous avez déjà, ou déposez des fichiers dans cette fenêtre.</p>
      <div className="actions">
        <button className="button primary" disabled={scan.running} onClick={async () => reportScan(await call('addFolder'))}><FolderPlus size={17} />Choisir un dossier</button>
        <button className="button" disabled={scan.running} onClick={async () => reportScan(await call('scanAll'))}><RefreshCw size={17} />Scanner mes dossiers</button>
      </div>
    </div>
  )
}

export function Home(): ReactNode {
  const { data, prefs } = useStore()
  const shows = (id: ShelfId): boolean => !prefs.hiddenShelves.includes(id)
  const recent = sortGames(data.games.filter((g) => g.lastPlayedAt), 'played').slice(0, SHELF_SIZE)
  const favorites = sortGames(data.games.filter((g) => g.favorite), 'title').slice(0, SHELF_SIZE)
  const used = data.platforms.filter((p) => data.games.some((g) => g.platformId === p.id))
  return (
    <>
      {data.games.length === 0 ? <EmptyLibrary /> : shows('added') && <Shelf icon={<Sparkles size={18} />} title="Ajoutés récemment">
        {sortGames(data.games, 'added').slice(0, SHELF_SIZE).map((g) => <GameCard key={g.id} game={g} />)}</Shelf>}
      {shows('recent') && recent.length > 0 && <Shelf icon={<Play size={18} fill="currentColor" />} title="Continuer à jouer">{recent.map((g) => <GameCard key={g.id} game={g} />)}</Shelf>}
      {shows('favorites') && favorites.length > 0 && <Shelf icon={<Star size={18} fill="currentColor" />} title="Favoris">{favorites.map((g) => <GameCard key={g.id} game={g} />)}</Shelf>}
      {shows('categories') && data.categories.map((c) => {
        const games = sortGames(data.games.filter((g) => g.categoryIds.includes(c.id)), 'title').slice(0, SHELF_SIZE)
        return games.length > 0 && <Shelf key={c.id} icon={<FolderHeart size={18} />} title={c.name}>{games.map((g) => <GameCard key={g.id} game={g} />)}</Shelf>
      })}
      {shows('consoles') && <Shelf icon={<Gamepad2 size={19} />} title="Consoles">{(used.length ? used : data.platforms).map((p) => <ConsoleTile key={p.id} platform={p} />)}</Shelf>}
    </>
  )
}
