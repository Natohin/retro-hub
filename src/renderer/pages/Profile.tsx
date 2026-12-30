import { ArrowLeft, Clock, FileDown, Gamepad2, Link2, Pencil, Sparkles, Trash2, UserPlus, Users } from 'lucide-react'
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { lastPlayed, levelOf, timesByGame, type CardGame, type Friend, type ProfileCard } from '@shared/card'
import { formatDuration, gameKey } from '@shared/library'
import { CoverArt } from '../components/GameCard'
import { Confirm } from '../components/Modal'
import { ShareLink } from '../components/ShareLink'
import { ProfileEditor } from '../components/ProfileEditor'
import { SectionBar } from '../components/Shelf'
import { Avatar } from '../components/TopBar'
import { useStore } from '../store'

const played = (seconds: number): string => (seconds >= 60 ? formatDuration(seconds) : seconds ? '< 1 min' : '0 min')
const day = (at: number): string => new Date(at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })
const STEP = 30

function Art({ game }: { game: CardGame }): ReactNode {
  return <CoverArt source={game.cover} title={game.title} platformId={game.platformId} />
}

export function Profile(): ReactNode {
  const { data, call, friendId, viewFriend, platformName, toast } = useStore()
  const [card, setCard] = useState<ProfileCard | null>(null)
  const [friends, setFriends] = useState<Friend[]>([])
  const [shown, setShown] = useState(STEP)
  const [editing, setEditing] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [linking, setLinking] = useState(false)
  useEffect(() => {
    let active = true
    void (friendId === null ? call('profileCard') : call('friendCard', friendId)).then((v) => { if (!active) return; if (v) setCard(v); else viewFriend(null) })
    void call('friends').then((v) => { if (active && v) setFriends(v) })
    return () => { active = false }
  }, [data, friendId, call, viewFriend])
  const mine = useMemo(() => timesByGame(data.games), [data.games])
  if (!card) return null

  const own = friendId === null
  const { level, next } = levelOf(card.seconds)
  const running = own ? data.games.filter((g) => data.runningGameIds.includes(g.id)) : []
  const last = lastPlayed(card)
  const recent = card.games.filter((g) => g.lastPlayedAt).sort((a, b) => b.lastPlayedAt! - a.lastPlayedAt!).slice(0, 5)
  const platforms = [...Map.groupBy(card.games.filter((g) => g.seconds), (g) => g.platformId)].map(([id, games]) => ({ id, seconds: games.reduce((sum, g) => sum + g.seconds, 0) })).sort((a, b) => b.seconds - a.seconds).slice(0, 5)
  const add = async (): Promise<void> => {
    const added = await call('importCards', null)
    if (added) { toast({ kind: 'info', text: added.updated ? `Profil de ${added.name} mis à jour.` : `${added.name} est dans vos amis.` }); viewFriend(added.id) }
  }
  const share = async (): Promise<void> => {
    const path = await call('exportCard')
    if (path) toast({ kind: 'info', text: `Carte enregistrée : ${path}. Envoyez ce fichier à vos amis.` })
  }

  return (
    <div className="profile" style={{ '--tint': card.color } as CSSProperties}>
      <header className={`profile-head${card.banner ? ' has-banner' : ''}`} style={card.banner ? { backgroundImage: `linear-gradient(90deg, #0a0d14e6, #0a0d1466 70%, #0a0d1433), url("${card.banner}")` } : undefined}>
        <Avatar name={card.name} color={card.color} picture={card.avatar} />
        <div className="profile-text"><h1>{card.name}</h1>
          {card.bio && <p className="profile-bio">{card.bio}</p>}
          <p className={running.length ? 'in-game' : ''}>{running.length ? `En jeu : ${running.map((g) => g.title).join(', ')}` : last ? `Dernière partie : ${last.title}, le ${day(last.at)}` : 'Aucune partie pour l’instant'}</p>
        </div>
        <div className="profile-side">
          <span className="level" title={`Niveau suivant après ${played(next)} de jeu`}>Niveau <b>{level}</b></span>
          {own ? <><button className="button" onClick={() => setEditing(true)}><Pencil size={15} />Modifier mon profil</button><button className="button" onClick={() => setLinking(true)}><Link2 size={15} />Mon lien</button><button className="button" onClick={() => void share()}><FileDown size={15} />Enregistrer ma carte</button></>
            : <><span>Carte du {day(card.issuedAt)}</span><button className="button" onClick={() => viewFriend(null)}><ArrowLeft size={15} />Mon profil</button><button className="button" onClick={() => setRemoving(true)}><Trash2 size={15} />Retirer cet ami</button></>}
        </div>
      </header>
      <div className="profile-body">
        <div>
          {card.showcase.length > 0 && <section className="shelf"><SectionBar icon={<Sparkles size={18} />} title="Vitrine" />
            <div className="showcase">{card.showcase.map((i) => card.games[i]!).map((g, i) => <figure key={i}><div className="card-main"><Art game={g} /></div><figcaption><b>{g.title}</b><span>{played(g.seconds)}</span></figcaption></figure>)}</div></section>}
          <section className="shelf"><SectionBar icon={<Clock size={18} />} title="Activité récente"><span className="count">{played(card.recentSeconds)} ces deux dernières semaines</span></SectionBar>
            {recent.length === 0 ? <p className="quiet block">Les jeux lancés apparaîtront ici, avec leur temps de jeu.</p> : <ul className="lines activity">{recent.map((g, i) => <li key={i}><span className="played-cover"><Art game={g} /></span>
              <div className="grow"><b>{g.title}</b><span className="quiet">{platformName(g.platformId)}</span></div><div className="played-time"><b>{played(g.seconds)}</b><span className="quiet">{g.plays} partie(s), dernière le {day(g.lastPlayedAt!)}</span></div></li>)}</ul>}</section>
          <section className="shelf"><SectionBar icon={<Gamepad2 size={18} />} title={own ? 'Tous mes jeux' : `Jeux de ${card.name}`}><span className="count">{card.owned} jeu(x)</span></SectionBar>
            <ul className="lines all-games">{card.games.slice(0, shown).map((g, i) => {
              const same = own ? undefined : mine.get(gameKey(g.platformId, g.title))
              return <li key={i}><span className="row-cover"><Art game={g} /></span><b className="grow">{g.title}</b><span className="quiet">{platformName(g.platformId)}</span>
                {!own && <span className="quiet same">{same === undefined ? '' : `Vous : ${played(same)}`}</span>}<span className="time">{g.plays ? played(g.seconds) : 'Jamais joué'}</span></li>
            })}</ul>
            {card.games.length > shown && <div className="block"><button className="button small" onClick={() => setShown(shown + STEP)}>Afficher plus</button></div>}</section>
        </div>
        <aside>
          <div className="figures">
            <div className="figure"><b>{played(card.seconds)}</b><span>de jeu</span></div><div className="figure"><b>{card.plays}</b><span>partie(s)</span></div>
            <div className="figure"><b>{card.owned}</b><span>jeux</span></div><div className="figure"><b>{card.games.filter((g) => g.plays).length}</b><span>essayés</span></div>
          </div>
          {platforms.length > 0 && <ul className="bars">{platforms.map((p) => <li key={p.id ?? 'none'}><span>{platformName(p.id)}</span><span><i style={{ width: `${(p.seconds / platforms[0]!.seconds) * 100}%` }} /></span><span>{played(p.seconds)}</span></li>)}</ul>}
          <section className="shelf friends"><SectionBar icon={<Users size={18} />} title="Amis"><span className="count">{friends.length}</span></SectionBar>
            {friends.length === 0 && <p className="quiet block">Demandez à un ami d’enregistrer sa carte dans RETRO HUB et de vous l’envoyer, puis ajoutez-la ici.</p>}
            <ul>{friends.map((f) => <li key={f.id}><button aria-current={f.id === friendId || undefined} onClick={() => { setShown(STEP); viewFriend(f.id) }}><Avatar name={f.name} color={f.color} picture={f.avatar} />
              <span className="grow"><b>{f.name}</b><span className="quiet">{f.last ? f.last.title : 'Aucune partie'}</span></span><span className="quiet">{played(f.seconds)}</span></button></li>)}</ul>
            <button className="button primary add-friend" onClick={() => void add()}><UserPlus size={16} />Ajouter un ami</button></section>
        </aside>
      </div>
      {editing && <ProfileEditor onClose={() => setEditing(false)} />}
      {linking && <ShareLink onClose={() => setLinking(false)} />}
      {removing && <Confirm title={`Retirer ${card.name} de vos amis ?`} action="Retirer" text="Sa carte sera effacée de votre profil. Vous pourrez la rajouter avec son fichier." onClose={() => setRemoving(false)} onConfirm={() => { void call('removeFriend', friendId!); viewFriend(null) }} />}
    </div>
  )
}
