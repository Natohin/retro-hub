import { Copy, ExternalLink } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useStore } from '../store'
import { Modal } from './Modal'

export function ShareLink({ onClose }: { onClose: () => void }): ReactNode {
  const { data, call, toast } = useStore()
  const [busy, setBusy] = useState(false)
  const url = data.shareUrl
  const [choice, setChoice] = useState(false)
  const hidden = url ? data.shareHidesStats : choice
  const publish = async (hideStats = hidden): Promise<void> => {
    setBusy(true)
    const made = await call('shareProfile', hideStats)
    setBusy(false)
    if (made) toast({ kind: 'info', text: url ? 'Page mise à jour. Le changement apparaît en ligne en une minute environ.' : 'Votre lien est prêt. La page s’ouvre en une à deux minutes la première fois.' })
  }
  const stop = async (): Promise<void> => {
    setBusy(true)
    await call('stopSharing')
    setBusy(false)
  }
  return (
    <Modal narrow title="Mon lien de profil" onClose={onClose} footer={url ? <>
      <button className="button danger" disabled={busy} onClick={() => void stop()}>Arrêter le partage</button>
      <button className="button" disabled={busy} onClick={() => void publish()}>{busy ? 'Patientez…' : 'Mettre à jour'}</button>
    </> : <>
      <button className="button" onClick={onClose}>Annuler</button>
      <button className="button primary" disabled={busy} onClick={() => void publish()}>{busy ? 'Création…' : 'Créer mon lien public'}</button>
    </>}>
      {url ? <div className="share-link">
        <p>Donnez ce lien à vos amis. Il s’ouvre dans n’importe quel navigateur et se met à jour tout seul après vos parties.</p>
        <input readOnly aria-label="Lien de mon profil" value={url} onFocus={(e) => e.target.select()} />
        <div className="actions">
          <button className="button primary" onClick={async () => { await call('copyShareLink'); toast({ kind: 'info', text: 'Lien copié.' }) }}><Copy size={15} />Copier le lien</button>
          <button className="button" onClick={() => void call('openShareLink')}><ExternalLink size={15} />Voir la page</button>
        </div>
      </div> : <p>RETRO HUB crée une page publique sur votre compte GitHub, visible par toute personne qui a le lien ou regarde votre GitHub.</p>}
      <label className="check"><input type="checkbox" checked={hidden} disabled={busy} onChange={(e) => (url ? void publish(e.target.checked) : setChoice(e.target.checked))} />Ne pas publier mes statistiques</label>
      <p className="quiet">{hidden
        ? 'La page montre votre nom, votre photo, votre bannière, votre présentation et votre vitrine. Vos temps de jeu et vos jeux joués restent sur ce PC.'
        : 'La page montre votre nom, votre photo, votre bannière, votre présentation, vos temps de jeu, les jeux déjà joués et votre vitrine. Vos jeux jamais lancés n’y figurent pas.'}</p>
    </Modal>
  )
}
