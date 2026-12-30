import { Play, Save, Settings2, SlidersHorizontal, Star, Wrench, X } from 'lucide-react'
import type { CSSProperties, ReactNode } from 'react'
import { formatDuration } from '@shared/library'
import type { Game } from '@shared/types'
import { useStore } from '../store'
import { Cover } from './GameCard'

export function GamePanel({ game }: { game: Game }): ReactNode {
  const { select, edit, openSaves, play, call, platform, platformName, hasEmulator, data, go, openTuning } = useStore()
  const running = data.runningGameIds.includes(game.id)
  const preparing = data.preparing?.gameId === game.id ? data.preparing : null
  const zipped = /\.(7z|rar)$/i.test(game.path) || (/\.zip$/i.test(game.path) && platform(game.platformId)?.archives === false)
  const facts = [platformName(game.platformId), game.year, game.publisher, game.genre, game.region].filter(Boolean)
  return (
    <section className="panel" aria-label="Jeu sélectionné" style={{ '--tint': platform(game.platformId)?.color ?? '#5a677f' } as CSSProperties}>
      <div className="panel-cover"><Cover game={game} /></div>
      <div className="panel-text">
        <h1>{game.title}</h1>
        <p className="facts">{facts.join('  ·  ')}</p>
        <p className="description">{zipped ? 'Jeu compressé : il sera préparé tout seul au premier lancement. ' : ''}{game.description || 'Pas encore de description. Ajoutez-la dans les paramètres du jeu.'}</p>
        <div className="actions">
          {game.missing ? <span className="warning">Fichier introuvable. Lancez un scan si vous l’avez déplacé.</span>
            : game.platformId === null ? <button className="button primary" onClick={() => edit(game.id)}>Choisir la console</button>
              : hasEmulator(game) ? <button className="button primary" disabled={running} onClick={() => play(game)}><Play size={17} fill="currentColor" />{preparing ? `Préparation${preparing.percent === null ? '…' : ` ${preparing.percent} %`}` : running ? 'En cours' : 'Jouer'}</button>
                : <button className="button primary" onClick={() => go('emulators')}>Configurer un émulateur</button>}
          <button className={`button${game.favorite ? ' is-on' : ''}`} aria-pressed={game.favorite} onClick={() => void call('setFavorite', game.id, !game.favorite)}>
            <Star size={17} fill={game.favorite ? 'currentColor' : 'none'} />Favori
          </button>
          <button className="button" onClick={() => edit(game.id)}><Settings2 size={17} />Paramètres du jeu</button>
          {hasEmulator(game) && <button className="button" onClick={() => openTuning('game', game.id)}><SlidersHorizontal size={17} />Profils</button>}
          <button className="button" onClick={() => openSaves(game.id)}><Save size={17} />Sauvegardes</button>
          <button className="button" onClick={() => go('modding')}><Wrench size={17} />{data.installedCounts[game.id] ? `Mods et codes (${data.installedCounts[game.id]! + (data.modCounts[game.id] ?? 0)})` : data.moddedGameIds.includes(game.id) ? 'Mods actifs' : 'Mods'}</button>
          <span className="played">{game.playCount ? `${game.playCount} partie(s), ${formatDuration(game.playSeconds)}` : 'Jamais joué'}</span>
        </div>
      </div>
      <button className="icon-button panel-close" onClick={() => select(null)} aria-label="Fermer le jeu sélectionné"><X size={18} /></button>
    </section>
  )
}
