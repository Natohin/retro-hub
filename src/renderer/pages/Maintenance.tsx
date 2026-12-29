import { Database, Download, RefreshCw } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { formatSize } from '@shared/library'
import type { DatabaseStatus, UpdateInfo } from '@shared/types'
import { Field } from '../components/Modal'
import { SectionBar } from '../components/Shelf'
import { useStore } from '../store'

export function Maintenance(): ReactNode {
  const { data, call, toast } = useStore()
  const { settings } = data
  const [status, setStatus] = useState<DatabaseStatus | null>(null)
  const [source, setSource] = useState(settings.updateSource)
  const [found, setFound] = useState<UpdateInfo | null | undefined>(data.update ?? undefined)
  const [step, setStep] = useState<'idle' | 'checking' | 'downloading' | 'ready'>('idle')
  useEffect(() => { setSource(settings.updateSource) }, [settings.updateSource])
  useEffect(() => { if (data.update) setFound(data.update) }, [data.update])
  useEffect(() => { void call('databaseStatus').then((s) => s && setStatus(s)) }, [call])

  const saveSource = async (value: string): Promise<void> => {
    if (await call('setUpdateSource', value)) { setFound(undefined); setStep('idle'); toast({ kind: 'info', text: 'Source enregistrée.' }) }
  }
  return (
    <>
      <section className="shelf">
        <SectionBar icon={<Database size={18} />} title="Base de données" />
        <ul className="lines">
          <li><div className="grow"><b>{status ? (status.problems.length ? 'Des anomalies ont été trouvées' : 'La base est en bon état') : 'Vérification…'}</b>
            {status && <span className="quiet">{formatSize(status.size)}, dont {formatSize(status.free)} récupérables</span>}
            {status?.problems.map((p) => <span key={p} className="warning">{p}</span>)}</div>
            <button className="button small" onClick={async () => { const next = await call('optimizeDatabase'); if (next) { setStatus(next); toast({ kind: 'info', text: 'Base optimisée.' }) } }}>Optimiser</button></li>
          <li><div className="grow"><b>Copie de la base</b><span className="quiet">Fiches, temps de jeu, profils et réglages des émulateurs. Les jeux et les jaquettes n’y sont pas.</span></div>
            <button className="button small" onClick={async () => { const path = await call('exportDatabase'); if (path) toast({ kind: 'info', text: `Copie enregistrée : ${path}` }) }}>Enregistrer une copie…</button></li>
        </ul>
      </section>
      <section className="shelf">
        <SectionBar icon={<Download size={18} />} title="Mises à jour">
          <button className="button small" disabled={!settings.updateSource || step === 'checking' || step === 'downloading'} onClick={async () => {
            setStep('checking'); setFound(await call('checkUpdate')); setStep('idle')
          }}><RefreshCw size={15} />Rechercher</button></SectionBar>
        <form className="with-button block update-form" onSubmit={(e) => { e.preventDefault(); void saveSource(source.trim()) }}>
          <Field label="Source des mises à jour" hint="Adresse https:// ou dossier contenant latest.json et l’installateur. Vide : le GitHub officiel de RETRO HUB."><input className="mono" value={source} maxLength={1000} onChange={(e) => setSource(e.target.value)} /></Field>
          <button className="button" disabled={source.trim() === settings.updateSource}>Enregistrer</button>
          <button type="button" className="button" onClick={async () => { const folder = await call('pickUpdateFolder'); if (folder) await saveSource(folder) }}>Dossier…</button></form>
        <label className="option"><span><b>Rechercher au démarrage</b><span className="quiet">Rien n’est téléchargé ni installé sans votre accord.</span></span><input type="checkbox" disabled={!settings.updateSource} checked={settings.checkUpdates} onChange={(e) => void call('updateSettings', { checkUpdates: e.target.checked })} /></label>
        {found === null && <p className="block" role="status">RETRO HUB {data.version} est la dernière version.</p>}
        {found && <div className="block" role="status"><h3>Version {found.version} disponible</h3>{found.notes && <p className="plugin-text">{found.notes}</p>}
          <div className="actions">{step === 'ready' ? <><button className="button primary" onClick={() => void call('installUpdate')}>Fermer et installer</button><span className="quiet">Le fichier correspond à l’empreinte annoncée.</span></>
            : <button className="button primary" disabled={step === 'downloading'} onClick={async () => { setStep('downloading'); setStep((await call('downloadUpdate')) ? 'ready' : 'idle') }}>{step === 'downloading' ? 'Téléchargement…' : `Télécharger (${formatSize(found.size)})`}</button>}</div></div>}
      </section>
    </>
  )
}
