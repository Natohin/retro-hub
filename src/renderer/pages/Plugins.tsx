import { Blocks, CirclePlay, FilePlus2, FolderPlus, ShieldCheck, Trash2, TriangleAlert } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { PERMISSIONS, type PluginDraft, type PluginInfo, type PluginList, type PluginManifest } from '@shared/plugins'
import { Confirm, Modal } from '../components/Modal'
import { SectionBar } from '../components/Shelf'
import { useStore } from '../store'

function Permissions({ of: plugin }: { of: PluginManifest }): ReactNode {
  if (plugin.permissions.length === 0) return <p>Ce plugin ne demande aucune autorisation.</p>
  return <ul className="lines">{plugin.permissions.map((p) => <li key={p}><div className="grow"><b>{PERMISSIONS[p][0]}</b><span className="quiet">{PERMISSIONS[p][1]}</span></div></li>)}</ul>
}
const about = (p: PluginManifest): string => [`Version ${p.version}`, p.author && `par ${p.author}`].filter(Boolean).join(' ')

export function Plugins(): ReactNode {
  const { data, call, toast } = useStore()
  const [list, setList] = useState<PluginList | null>(null)
  const [draft, setDraft] = useState<PluginDraft | null>(null)
  const [enabling, setEnabling] = useState<PluginInfo | null>(null)
  const [removing, setRemoving] = useState<PluginInfo | null>(null)
  const [result, setResult] = useState<{ title: string; text: string } | null>(null)
  const [busy, setBusy] = useState('')
  const load = useCallback(async () => { const next = await call('plugins'); if (next) setList(next) }, [call])
  useEffect(() => { void load() }, [data, load])

  const inspect = async (folder: boolean): Promise<void> => { const found = await call('inspectPlugin', folder); if (found) setDraft(found) }
  const install = async (): Promise<void> => {
    if (!draft) return
    const id = await call('installPlugin', draft.source, draft.installed !== null)
    if (!id) return
    setDraft(null)
    toast({ kind: 'info', text: `${draft.name} est installé, mais pas encore activé.` })
  }
  const enable = async (): Promise<void> => {
    if (!enabling) return
    setBusy(enabling.id)
    if (await call('enablePlugin', enabling.id, enabling.fingerprint)) toast({ kind: 'info', text: `${enabling.name} est activé.` })
    setBusy('')
    setEnabling(null)
  }
  const disable = async (plugin: PluginInfo): Promise<void> => {
    const others = await call('disablePlugin', plugin.id)
    if (others?.length) toast({ kind: 'info', text: `Désactivés avec lui : ${others.join(', ')}.` })
  }
  const run = async (plugin: PluginInfo, command: { id: string; title: string }): Promise<void> => {
    setBusy(plugin.id)
    const text = await call('runPluginCommand', plugin.id, command.id)
    setBusy('')
    if (text) setResult({ title: command.title, text })
    else if (text === '') toast({ kind: 'info', text: `« ${command.title} » est terminé.` })
  }

  return (
    <>
      <SectionBar icon={<Blocks size={18} />} title="Plugins">
        <button className="button small" onClick={() => void inspect(false)}><FilePlus2 size={15} />Installer un ZIP</button>
        <button className="button small" onClick={() => void inspect(true)}><FolderPlus size={15} />Installer un dossier</button>
      </SectionBar>
      <p className="quiet block"><ShieldCheck size={15} className="inline-icon" />Chaque plugin est isolé, sans accès à vos fichiers ni à Internet. Aucun ne démarre avant que vous ayez accepté ses autorisations, et un plugin qui se bloque est désactivé.</p>
      {list && list.plugins.length === 0 && list.broken.length === 0 && <div className="empty small"><h1>Aucun plugin installé</h1><p>Deux exemples sont fournis dans documentation\plugins-exemples : installez l’un de ces dossiers pour essayer.</p></div>}
      <ul className="lines plugins">{list?.plugins.map((p) => <li key={p.id}>
        <div className="grow"><b>{p.name}</b><span className="quiet">{about(p)}</span>{p.description && <span>{p.description}</span>}
          <span className="quiet">{p.permissions.length ? `Autorisations : ${p.permissions.map((x) => PERMISSIONS[x][0].toLowerCase()).join(', ')}` : 'Aucune autorisation demandée'}</span>
          {p.error && <span className="warning"><TriangleAlert size={14} className="inline-icon" />{p.error}</span>}
          {!p.enabled && p.missing.length > 0 && <span className="warning">À activer d’abord : {p.missing.join(', ')}</span>}
          {p.running && p.commands.length > 0 && <div className="actions">{p.commands.map((c) => <button key={c.id} className="button small" disabled={busy === p.id} onClick={() => void run(p, c)}><CirclePlay size={15} />{c.title}</button>)}</div>}</div>
        <label className="switch"><input type="checkbox" role="switch" aria-label={`Activer ${p.name}`} checked={p.enabled} disabled={busy === p.id || (!p.enabled && p.missing.length > 0)} onChange={() => (p.enabled ? void disable(p) : setEnabling(p))} />{p.enabled ? 'Activé' : 'Désactivé'}</label>
        <button className="icon-button" aria-label={`Désinstaller ${p.name}`} title="Désinstaller" onClick={() => setRemoving(p)}><Trash2 size={16} /></button></li>)}
        {list?.broken.map((b) => <li key={b.folder}><div className="grow"><b>{b.folder}</b><span className="warning">Inutilisable : {b.problem}</span></div></li>)}</ul>

      {draft && <Modal title={`Installer ${draft.name} ?`} onClose={() => setDraft(null)} footer={<><button className="button" onClick={() => setDraft(null)}>Annuler</button><button className="button primary" onClick={() => void install()}>{draft.installed ? 'Remplacer' : 'Installer'}</button></>}>
        <p>{about(draft)}</p>{draft.description && <p>{draft.description}</p>}
        {draft.installed && <p className="warning">La version {draft.installed} déjà installée ira dans la Corbeille. Les données du plugin sont gardées.</p>}
        <p className="quiet">Il restera désactivé jusqu’à votre accord. Il demandera :</p><Permissions of={draft} /></Modal>}
      {enabling && <Modal title={`Activer ${enabling.name} ?`} onClose={() => setEnabling(null)} footer={<><button className="button" autoFocus onClick={() => setEnabling(null)}>Annuler</button><button className="button primary" disabled={busy !== ''} onClick={() => void enable()}>Accepter et activer</button></>}>
        <p className="warning"><TriangleAlert size={15} className="inline-icon" />RETRO HUB ne vérifie pas l’auteur des plugins. Activez seulement ceux dont vous connaissez l’origine.</p>
        <Permissions of={enabling} /></Modal>}
      {removing && <Confirm title={`Désinstaller ${removing.name} ?`} action="Désinstaller" onClose={() => setRemoving(null)} onConfirm={() => void call('uninstallPlugin', removing.id)}
        text="Son dossier va dans la Corbeille. Les données qu’il a enregistrées sont effacées définitivement." />}
      {result && <Modal title={result.title} onClose={() => setResult(null)} footer={<button className="button" onClick={() => setResult(null)}>Fermer la fenêtre</button>}><p className="plugin-text">{result.text}</p></Modal>}
    </>
  )
}
