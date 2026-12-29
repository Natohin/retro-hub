import { Play, Star, TriangleAlert } from 'lucide-react'
import { memo, useState, type CSSProperties, type ReactNode } from 'react'
import { formatDuration } from '@shared/library'
import type { Game } from '@shared/types'
import { useStore } from '../store'
import { ConsoleIcon } from './ConsoleIcon'

export function Cover({ game }: { game: Game }): ReactNode {
  return <CoverArt source={game.hasCover ? `rh-cover://game/${game.id}?v=${game.coverVersion}` : null} title={game.title} platformId={game.platformId} />
}

export function CoverArt({ source, title, platformId }: { source: string | null; title: string; platformId: string | null }): ReactNode {
  const { platform } = useStore()
  const [broken, setBroken] = useState('')
  const [loaded, setLoaded] = useState('')
  const console_ = platform(platformId)
  if (source && broken !== source) {
    // L'image entière reste visible : une boîte carrée est complétée par son propre flou.
    return <span className="cover-art" style={loaded === source ? { '--art': `url("${source}")` } as CSSProperties : undefined}>
      <img className="cover-image" src={source} alt="" loading="lazy" draggable={false} onLoad={() => setLoaded(source)} onError={() => setBroken(source)} /></span>
  }
  return (
    <div className="cover-blank" style={{ '--tint': console_?.color ?? '#5a677f' } as CSSProperties}>
      <span className="cover-title">{title}</span>
      <ConsoleIcon id={platformId} color={console_?.color} />
    </div>
  )
}

export const GameCard = memo(function GameCard({ game }: { game: Game }): ReactNode {
  const { selected, select, play, platform, platformName, data } = useStore()
  const running = data.runningGameIds.includes(game.id)
  return (
    <div className={`card${selected?.id === game.id ? ' is-selected' : ''}${game.missing ? ' is-missing' : ''}`}>
      <button className="card-main" onClick={() => select(game.id)} onDoubleClick={() => play(game)}
        aria-label={`${game.title}, ${platformName(game.platformId)}`} title={game.title}>
        <Cover game={game} />
        {game.region && <span className="chip region">{game.region}</span>}
        <span className="chip system">{platform(game.platformId)?.short ?? '?'}</span>
        {game.favorite && <span className="corner"><Star size={11} fill="currentColor" /></span>}
        {running && <span className="chip running">En cours</span>}
      </button>
      {game.missing
        ? <span className="card-warning" title="Fichier introuvable"><TriangleAlert size={16} /></span>
        : <button className="card-play" onClick={() => play(game)} aria-label={`Jouer à ${game.title}`}><Play size={18} fill="currentColor" /></button>}
    </div>
  )
})

export function GameRow({ game }: { game: Game }): ReactNode {
  const { selected, select, play, platformName } = useStore()
  return (
    <li className={`game-row${selected?.id === game.id ? ' is-selected' : ''}`}>
      <button onClick={() => select(game.id)} onDoubleClick={() => play(game)}>
        <span className="row-cover"><Cover game={game} /></span>
        <b>{game.title}{game.favorite && <Star size={13} fill="currentColor" aria-label="Favori" />}</b>
        <span>{platformName(game.platformId)}</span><span>{game.genre}</span><span>{game.year}</span>
        <span>{game.missing ? 'Fichier introuvable' : formatDuration(game.playSeconds)}</span>
      </button>
      {!game.missing && <button className="icon-button" onClick={() => play(game)} aria-label={`Jouer à ${game.title}`}><Play size={16} fill="currentColor" /></button>}
    </li>
  )
}
