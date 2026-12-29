import { CalendarDays, ChartColumn, Gamepad2, History, Trophy } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { formatDuration } from '@shared/library'
import { computeStats, type Ranking } from '@shared/stats'
import type { Session } from '@shared/types'
import { formatDate } from '../components/GameSavesDialog'
import { SectionBar } from '../components/Shelf'
import { useStore } from '../store'

const played = (seconds: number): string => (seconds >= 60 ? formatDuration(seconds) : seconds ? '< 1 min' : '0 min')
const HISTORY_STEP = 50

function Bars<K extends string | number>({ rows }: { rows: Ranking<K>[] }): ReactNode {
  const max = Math.max(1, ...rows.map((r) => r.seconds))
  return <ul className="bars">{rows.slice(0, 8).map((r) => <li key={r.key} title={`${r.label} : ${played(r.seconds)}, ${r.count} partie(s)`}>
    <span>{r.label}</span><span><i style={{ width: `${(r.seconds / max) * 100}%` }} /></span><span>{played(r.seconds)}</span></li>)}</ul>
}

export function Stats(): ReactNode {
  const { data, call, profile, platformName } = useStore()
  const [everyone, setEveryone] = useState(false)
  const [sessions, setSessions] = useState<Session[] | null>(null)
  const [shown, setShown] = useState(HISTORY_STEP)
  useEffect(() => { let active = true; void call('sessions', everyone).then((v) => { if (active && v) setSessions(v) }); return () => { active = false } }, [data, everyone, call])
  const stats = useMemo(() => computeStats(sessions ?? [], platformName), [sessions, platformName])
  const day = (date: Date): string => date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })
  const max = Math.max(1, ...stats.days.map((d) => d.seconds))
  const who = (id: number): string => data.profiles.find((p) => p.id === id)?.name ?? ''
  return (
    <>
      <SectionBar icon={<ChartColumn size={18} />} title="Statistiques">
        {data.profiles.length > 1 && <select aria-label="Profils pris en compte" value={everyone ? 'all' : 'one'} onChange={(e) => setEveryone(e.target.value === 'all')}>
          <option value="one">{profile.name}</option><option value="all">Tous les profils</option></select>}
      </SectionBar>
      {sessions && sessions.length === 0 ? <div className="empty small"><p>Vos statistiques apparaîtront après votre première partie.</p></div> : <>
        <div className="figures">
          <div className="figure"><b>{played(stats.seconds)}</b><span>de jeu au total</span></div>
          <div className="figure"><b>{stats.count}</b><span>partie(s)</span></div>
          <div className="figure"><b>{stats.games} sur {data.games.length}</b><span>jeux essayés</span></div>
          <div className="figure"><b>{played(stats.longest)}</b><span>plus longue partie</span></div>
          <div className="figure"><b>{stats.streak} jour{stats.streak > 1 ? 's' : ''}</b><span>de suite en cours</span></div>
        </div>
        <section className="shelf"><SectionBar icon={<CalendarDays size={18} />} title="Temps de jeu, 30 derniers jours" />
          <div className="days">{stats.days.map((d) => <div key={d.date.getTime()} className="day" tabIndex={0} role="img" aria-label={`${day(d.date)} : ${played(d.seconds)}`}>
            {d.seconds > 0 && <i style={{ height: `max(3px, ${(d.seconds / max) * 100}%)` }} />}<span className="tip">{day(d.date)} : {played(d.seconds)}</span></div>)}</div>
          <div className="day-axis"><span>{day(stats.days[0]!.date)}</span><span>Aujourd’hui</span></div>
          <details><summary>Voir les valeurs</summary><table><thead><tr><th>Jour</th><th>Temps</th></tr></thead><tbody>{stats.days.filter((d) => d.seconds).map((d) => <tr key={d.date.getTime()}><td>{day(d.date)}</td><td>{played(d.seconds)}</td></tr>)}</tbody></table></details>
        </section>
        <div className="halves">
          <section className="shelf"><SectionBar icon={<Trophy size={18} />} title="Jeux les plus joués" /><Bars rows={stats.topGames} /></section>
          <section className="shelf"><SectionBar icon={<Gamepad2 size={18} />} title="Temps par console" /><Bars rows={stats.platforms} /></section>
        </div>
        <section className="shelf"><SectionBar icon={<History size={18} />} title="Historique" />
          <table><thead><tr><th>Jeu</th><th>Date</th><th>Durée</th><th>Émulateur</th>{everyone && <th>Profil</th>}</tr></thead>
            <tbody>{(sessions ?? []).slice(0, shown).map((s) => <tr key={s.id}><td>{s.title}</td><td>{formatDate(s.startedAt)}</td><td>{played(s.seconds)}</td><td>{s.emulatorName}</td>{everyone && <td>{who(s.profileId)}</td>}</tr>)}</tbody></table>
          {(sessions?.length ?? 0) > shown && <div className="block"><button className="button small" onClick={() => setShown(shown + HISTORY_STEP)}>Afficher plus</button></div>}
        </section>
      </>}
    </>
  )
}
