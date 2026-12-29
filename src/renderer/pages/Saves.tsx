import { ArchiveRestore, Save } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { formatSize } from '@shared/library'
import type { SaveOverview } from '@shared/types'
import { BackupList, formatDate } from '../components/GameSavesDialog'
import { SectionBar } from '../components/Shelf'
import { useStore } from '../store'

export function Saves(): ReactNode {
  const { data, call, openSaves, platformName } = useStore()
  const [overview, setOverview] = useState<SaveOverview | null>(null)
  useEffect(() => { let active = true; void call('saveOverview').then((v) => { if (active && v) setOverview(v) }); return () => { active = false } }, [data, call])
  if (!overview) return <><SectionBar icon={<Save size={18} />} title="Sauvegardes" /><p className="quiet block">Recherche des sauvegardes…</p></>
  const rows = overview.games.flatMap((entry) => { const game = data.games.find((g) => g.id === entry.gameId); return game ? [{ ...entry, game }] : [] })
    .sort((a, b) => b.modifiedAt - a.modifiedAt)
  return (
    <>
      <SectionBar icon={<Save size={18} />} title="Sauvegardes"><span className="count">{rows.length} jeu(x)</span></SectionBar>
      {overview.errors.map((e) => <div key={e} className="banner"><p className="warning">{e}</p></div>)}
      {rows.length === 0 ? <div className="empty small">
        <p>Aucune sauvegarde trouvée pour l’instant. RETRO HUB cherche à côté de vos jeux et dans les dossiers de sauvegardes indiqués pour chaque émulateur.</p>
        <p>Pour un émulateur à carte mémoire, ouvrez un jeu puis « Sauvegardes » pour associer le fichier.</p>
      </div> : <ul className="lines">{rows.map(({ game, files, size, modifiedAt, backups }) => <li key={game.id}>
        <div className="grow"><b>{game.title}</b><span className="quiet">{platformName(game.platformId)}{files ? `, ${files} fichier(s), ${formatSize(size)}, modifié le ${formatDate(modifiedAt)}` : ', aucune sauvegarde actuelle'}</span></div>
        <span className="count">{backups} copie(s)</span><button className="button small" onClick={() => openSaves(game.id)}>Gérer</button></li>)}</ul>}
      {overview.orphans.length > 0 && <section className="shelf"><SectionBar icon={<ArchiveRestore size={18} />} title="Copies de jeux retirés" />
        {[...Map.groupBy(overview.orphans, (b) => b.gameTitle)].map(([title, backups]) => <div key={title}><p className="block"><b>{title}</b></p><BackupList backups={backups} /></div>)}</section>}
    </>
  )
}
