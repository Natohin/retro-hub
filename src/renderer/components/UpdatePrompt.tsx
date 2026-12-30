import { Download } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import type { Result } from '@shared/types'
import { formatSize } from '@shared/library'
import { useStore } from '../store'
import { Modal } from './Modal'

type Step = 'offer' | 'downloading' | 'ready' | 'installing'

/** Propose la nouvelle version au démarrage, puis la télécharge, l'installe et rouvre RETRO HUB en un seul clic. */
export function UpdatePrompt({ busy }: { busy: boolean }): ReactNode {
  const { data } = useStore()
  const { update } = data
  const [hidden, setHidden] = useState('')
  const [step, setStep] = useState<Step>('offer')
  const [progress, setProgress] = useState(0)
  const [problem, setProblem] = useState('')
  useEffect(() => window.retrohub.onUpdateProgress(setProgress), [])
  if (!update) return null

  // Un message d'erreur ordinaire passerait sous la fenêtre : il est affiché dedans.
  const ask = async (method: 'downloadUpdate' | 'installUpdate'): Promise<boolean> => {
    const result = (await window.retrohub.invoke(method, [])) as Result<unknown>
    if (!result.ok) setProblem(result.message)
    return result.ok
  }
  const install = async (): Promise<void> => {
    setProblem(''); setStep('installing')
    if (!(await ask('installUpdate'))) setStep('ready')
  }
  const start = async (): Promise<void> => {
    setProblem(''); setProgress(0); setStep('downloading')
    if (await ask('downloadUpdate')) await install()
    else setStep('offer')
  }
  const percent = Math.floor(progress * 100)
  const working = step === 'downloading' || step === 'installing'

  if (hidden === update.version) return (
    <div className="banner" role="status"><span>RETRO HUB {update.version} est disponible.</span>
      <button className="button small primary" onClick={() => setHidden('')}>Mettre à jour</button></div>
  )
  if (busy) return null
  const later = (): void => { if (!working) setHidden(update.version) }
  return (
    <Modal narrow title="Nouvelle version disponible" onClose={later} footer={<>
      <button className="button" disabled={working} onClick={later}>Plus tard</button>
      <button className="button primary" autoFocus disabled={working} onClick={() => void (step === 'ready' ? install() : start())}><Download size={16} />
        {step === 'downloading' ? `Téléchargement ${percent} %` : step === 'installing' ? 'Installation…' : step === 'ready' ? 'Réessayer' : 'Mettre à jour maintenant'}</button>
    </>}>
      <div className="update-prompt">
        <p>RETRO HUB <b>{update.version}</b> est prêt. Vous avez la version {data.version}.</p>
        {update.notes && <p className="plugin-text">{update.notes}</p>}
        {step === 'downloading' && <progress max={100} value={percent} aria-label="Téléchargement" />}
        {problem ? <p className="warning" role="alert">{problem}</p>
          : <p className="quiet">{step === 'installing' ? 'RETRO HUB se ferme, puis se rouvre tout seul.' : `Téléchargement de ${formatSize(update.size)}. RETRO HUB se ferme puis se rouvre tout seul. Vos jeux, sauvegardes et réglages sont conservés.`}</p>}
      </div>
    </Modal>
  )
}
