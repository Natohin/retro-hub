import { Copy, FilePlus2, FolderOpen, FolderPlus, RotateCcw, Trash2, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { formatSize } from '@shared/library'
import type { Backup, Game, GameSaves, RestoreStep } from '@shared/types'
import { useStore } from '../store'
import { Confirm, Modal } from './Modal'

export const formatDate = (time: number): string => new Date(time).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })
const KIND = { manual: 'Copie manuelle', auto: 'Copie automatique', 'before-restore': 'Avant restauration' }

/** Liste de copies avec restauration et suppression, toujours confirmées. */
export function BackupList({ backups }: { backups: Backup[] }): ReactNode {
  const { call, toast } = useStore()
  const [restoring, setRestoring] = useState<{ backup: Backup; steps: RestoreStep[] } | null>(null)
  const [deleting, setDeleting] = useState<Backup | null>(null)
  const ask = async (backup: Backup): Promise<void> => {
    const steps = await call('previewRestore', backup.id)
    if (!steps) return
    if (steps.every((s) => s.state === 'same')) toast({ kind: 'info', text: 'Vos sauvegardes actuelles sont déjà identiques à cette copie.' })
    else setRestoring({ backup, steps })
  }
  const restore = async (backup: Backup): Promise<void> => {
    const count = await call('restoreBackup', backup.id)
    if (count !== undefined) toast({ kind: 'info', text: `${count} fichier(s) restauré(s).` })
  }
  const list = (state: RestoreStep['state']): string[] => restoring?.steps.filter((s) => s.state === state).map((s) => s.path) ?? []
  return (
    <>
      <ul className="lines">{backups.map((b) => <li key={b.id}>
        <div className="grow"><b>{b.label || KIND[b.kind]}</b>
          <span className={b.available ? 'quiet' : 'warning'}>{b.available ? `${formatDate(b.createdAt)}, ${b.files} fichier(s), ${formatSize(b.size)}, ${b.profileName}` : 'Copie introuvable sur le disque'}</span></div>
        <button className="button small" disabled={!b.available} onClick={() => void ask(b)}><RotateCcw size={15} />Restaurer</button>
        <button className="icon-button" disabled={!b.available} aria-label="Ouvrir l’emplacement de la copie" title="Ouvrir l’emplacement" onClick={() => void call('revealBackup', b.id)}><FolderOpen size={16} /></button>
        <button className="icon-button" aria-label="Supprimer la copie" title="Supprimer" onClick={() => setDeleting(b)}><Trash2 size={16} /></button>
      </li>)}</ul>
      {restoring && <Modal narrow title="Restaurer cette copie ?" onClose={() => setRestoring(null)} footer={<>
        <button className="button" autoFocus onClick={() => setRestoring(null)}>Annuler</button>
        <button className="button primary" onClick={() => { void restore(restoring.backup); setRestoring(null) }}>Restaurer</button></>}>
        <div className="form">
          {list('overwrite').length > 0 && <div><p>Ces sauvegardes seront remplacées. Leur état actuel est d’abord copié.</p>{list('overwrite').map((p) => <p key={p} className="mono warning">{p}</p>)}</div>}
          {list('new').length > 0 && <div><p>Ces fichiers absents seront recréés :</p>{list('new').map((p) => <p key={p} className="mono">{p}</p>)}</div>}
        </div>
      </Modal>}
      {deleting && <Confirm title="Supprimer cette copie ?" action="Supprimer" onClose={() => setDeleting(null)} onConfirm={() => void call('deleteBackup', deleting.id)}
        text={`La copie du ${formatDate(deleting.createdAt)} sera effacée définitivement. Vos sauvegardes actuelles ne changent pas.`} />}
    </>
  )
}

export function GameSavesDialog({ game }: { game: Game }): ReactNode {
  const { data, call, openSaves, toast } = useStore()
  const [saves, setSaves] = useState<GameSaves | null>(null)
  const [label, setLabel] = useState('')
  const [busy, setBusy] = useState(false)
  // `data` change après chaque opération : la liste est alors relue.
  useEffect(() => { let active = true; void call('gameSaves', game.id).then((v) => { if (active && v) setSaves(v) }); return () => { active = false } }, [data, game.id, call])
  const copy = async (): Promise<void> => {
    setBusy(true)
    if (await call('createBackup', game.id, label)) { setLabel(''); toast({ kind: 'info', text: 'Copie de sécurité créée et vérifiée.' }) }
    setBusy(false)
  }
  return (
    <Modal title={`Sauvegardes de ${game.title}`} onClose={() => openSaves(null)} footer={<button className="button" onClick={() => openSaves(null)}>Fermer</button>}>
      {!saves ? <p className="quiet">Recherche des sauvegardes…</p> : <>
        {saves.errors.map((e) => <p key={e} className="warning">{e}</p>)}
        <h2 className="subhead">Sauvegardes actuelles</h2>
        {saves.items.length === 0 ? <p className="quiet">Aucune sauvegarde trouvée au nom de ce jeu. Si l’émulateur utilise une carte mémoire ou un dossier commun, associez-le ici.</p>
          : <ul className="lines">{saves.items.map((i) => <li key={i.path}><div className="grow"><span className="mono">{i.path}</span>
            <span className={i.exists ? 'quiet' : 'warning'}>{i.exists ? `${i.isFolder ? `${i.files} fichier(s), ` : ''}${formatSize(i.size)}, modifié le ${formatDate(i.modifiedAt)}` : 'Introuvable'}</span></div>
            {i.linked && <button className="icon-button" aria-label={`Dissocier ${i.path}`} title="Dissocier (le fichier reste)" onClick={() => void call('unlinkSave', game.id, i.path)}><X size={16} /></button>}</li>)}</ul>}
        <div className="actions">
          <button className="button small" onClick={() => void call('linkSave', game.id, false)}><FilePlus2 size={15} />Associer un fichier</button>
          <button className="button small" onClick={() => void call('linkSave', game.id, true)}><FolderPlus size={15} />Associer un dossier</button>
        </div>
        <h2 className="subhead">Copies de sécurité</h2>
        <div className="with-button">
          <input aria-label="Nom de la copie" placeholder="Nom de la copie (facultatif)" maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} />
          <button className="button primary" disabled={busy || !saves.items.some((i) => i.exists)} onClick={() => void copy()}><Copy size={16} />Copier maintenant</button>
        </div>
        {saves.backups.length > 0 ? <BackupList backups={saves.backups} /> : <p className="quiet subhead">Aucune copie pour ce jeu.</p>}
      </>}
    </Modal>
  )
}
