import { Columns3, LayoutGrid } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Game } from '@shared/types'
import { useStore } from '../store'
import { GameCard, GameRow } from './GameCard'

export function SectionBar({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }): ReactNode {
  return <header className="section-bar">{icon}<h2>{title}</h2><div className="section-tools">{children}</div></header>
}

/** Étagère horizontale, dépliable en grille avec le bouton de l'en-tête. */
export function Shelf({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }): ReactNode {
  const [open, setOpen] = useState(false)
  const label = open ? 'Afficher sur une ligne' : 'Afficher en grille'
  return (
    <section className="shelf">
      <SectionBar icon={icon} title={title}>
        <button className="icon-button" onClick={() => setOpen(!open)} aria-label={`${title} : ${label}`} title={label}>
          {open ? <LayoutGrid size={18} /> : <Columns3 size={18} />}
        </button>
      </SectionBar>
      <div className={open ? 'grid' : 'row'}>{children}</div>
    </section>
  )
}

const STEP = 120

/** N'affiche les jeux que par tranches : une grande bibliothèque reste fluide. */
export function GameGrid({ games }: { games: Game[] }): ReactNode {
  const { prefs } = useStore()
  const [limit, setLimit] = useState(STEP)
  const sentinel = useRef<HTMLDivElement>(null)
  const more = limit < games.length
  useEffect(() => {
    if (!more || !sentinel.current) return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setLimit((n) => n + STEP)
    }, { rootMargin: '800px' })
    observer.observe(sentinel.current)
    return () => observer.disconnect()
  }, [more, limit])
  return <>{prefs.layout === 'list'
    ? <ul className="game-list">{games.slice(0, limit).map((game) => <GameRow key={game.id} game={game} />)}</ul>
    : <div className="grid">{games.slice(0, limit).map((game) => <GameCard key={game.id} game={game} />)}</div>}{more && <div ref={sentinel} className="sentinel" />}</>
}
