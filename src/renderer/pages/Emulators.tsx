import { Cpu, ExternalLink, FolderPlus, FolderSearch, FolderSync, ListChecks, Pencil, Plus, Search, SlidersHorizontal, Trash2, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type { Emulator, EmulatorCandidate, EmulatorInput } from '@shared/types'
import { useStore } from '../store'
import { ConsoleIcon } from '../components/ConsoleIcon'
import { EmulatorForm } from '../components/EmulatorForm'
import { Confirm } from '../components/Modal'
import { SectionBar } from '../components/Shelf'

/** Les consoles d'un émulateur ; au-delà de quatre, seulement les premières. */
function Consoles({ ids }: { ids: string[] }): ReactNode {
  const { platform } = useStore()
  return <span className="consoles">{(ids.length ? ids.slice(0, 4) : [null]).map((id) => <ConsoleIcon key={id} id={id} color={platform(id)?.color} />)}</span>
}

export function Emulators(): ReactNode {
  const { data, call, toast, platformName, openTuning } = useStore()
  const [editing, setEditing] = useState<{ id: number | null; initial: EmulatorInput } | null>(null)
  const [deleting, setDeleting] = useState<Emulator | null>(null)
  const [found, setFound] = useState<EmulatorCandidate[]>([])
  const used = new Set(data.emulators.map((e) => e.exePath.toLowerCase()))
  const proposals = found.filter((c) => !used.has(c.exePath.toLowerCase()))

  const propose = (c: EmulatorCandidate): void => setEditing({
    id: null,
    initial: {
      name: c.name, exePath: c.exePath, args: c.args, savesDirs: c.savesDirs,
      platforms: c.platforms.filter((id) => data.platforms.some((p) => p.id === id)).map((platformId) => ({
        platformId, core: '', isDefault: !data.emulators.some((e) => e.platforms.some((p) => p.platformId === platformId))
      }))
    }
  })
  const add = async (): Promise<void> => { const c = await call('pickEmulator'); if (c) propose(c) }
  const detect = async (choose: boolean): Promise<void> => {
    const list = await call('detectEmulators', choose)
    if (!list) return
    setFound(list)
    if (list.length === 0) toast({ kind: 'info', text: 'Aucun nouvel émulateur connu dans ce dossier. Vous pouvez choisir son exécutable vous-même.' })
  }
  const watchFolder = async (): Promise<void> => {
    const added = await call('addEmulatorFolder')
    if (typeof added === 'number') toast({ kind: 'info', text: added ? `Dossier surveillé, ${added} émulateur(s) ajouté(s).` : 'Dossier surveillé. Aucun nouvel émulateur pour l’instant.' })
  }
  const setDefault = async (platformId: string, id: number): Promise<void> => {
    const emulator = data.emulators.find((e) => e.id === id)
    if (emulator) await call('saveEmulator', id, { ...emulator, platforms: emulator.platforms.map((p) => (p.platformId === platformId ? { ...p, isDefault: true } : p)) })
  }

  return (
    <>
      <SectionBar icon={<Cpu size={18} />} title="Émulateurs">
        <button className="button small" onClick={() => openTuning('global')}><SlidersHorizontal size={15} />Réglages de tous les jeux</button>
        <button className="button small" onClick={() => void detect(false)}><Search size={15} />Détecter dans RETRO HUB</button>
        <button className="button small" onClick={() => void detect(true)}><FolderSearch size={15} />Détecter ailleurs…</button>
        <button className="button small primary" onClick={() => void add()}><Plus size={15} />Ajouter un émulateur</button>
      </SectionBar>
      {proposals.length > 0 && <ul className="lines proposals">{proposals.map((c) => (
        <li key={c.exePath}><Consoles ids={c.platforms} /><div className="grow"><b>{c.name}</b><span className="mono">{c.exePath}</span></div><button className="button small primary" onClick={() => propose(c)}>Configurer</button></li>
      ))}</ul>}
      {data.emulators.length === 0 ? <div className="empty small">
        <p>RETRO HUB ne contient aucun émulateur. Installez ceux de votre choix depuis leur site officiel, puis ajoutez leur exécutable ici.</p>
      </div> : <ul className="lines">{data.emulators.map((e) => (
        <li key={e.id}>
          <Consoles ids={e.platforms.map((p) => p.platformId)} />
          <div className="grow"><b>{e.name}</b><span className="mono">{e.exePath}</span>
            <span className={e.exeExists ? 'quiet' : 'warning'}>{e.exeExists ? e.platforms.map((p) => platformName(p.platformId)).join(', ') : 'Exécutable introuvable : modifiez son chemin.'}</span></div>
          <button className="button small" disabled={!e.exeExists} onClick={() => void call('openEmulator', e.id)}><ExternalLink size={15} />Ouvrir</button>
          <button className="button small" disabled={!e.exeExists} onClick={() => openTuning('emulator', e.id)}><SlidersHorizontal size={15} />Réglages</button>
          <button className="button small" onClick={() => setEditing({ id: e.id, initial: { name: e.name, exePath: e.exePath, args: e.args, platforms: e.platforms, savesDirs: e.savesDirs } })}><Pencil size={15} />Modifier</button>
          <button className="icon-button" aria-label={`Supprimer ${e.name}`} title="Supprimer" onClick={() => setDeleting(e)}><Trash2 size={16} /></button>
        </li>
      ))}</ul>}
      {data.emulators.length > 0 && <section className="shelf">
        <SectionBar icon={<ListChecks size={18} />} title="Émulateur par défaut de chaque console" />
        <ul className="lines two">{data.platforms.map((p) => {
          const options = data.emulators.filter((e) => e.platforms.some((l) => l.platformId === p.id))
          const current = options.find((e) => e.platforms.some((l) => l.platformId === p.id && l.isDefault))
          return <li key={p.id} className="mini"><ConsoleIcon id={p.id} color={p.color} /><b className="grow">{p.name}</b>{options.length === 0 ? <span className="quiet">Non configurée</span>
            : <select aria-label={`Émulateur par défaut pour ${p.name}`} value={current?.id} onChange={(e) => void setDefault(p.id, Number(e.target.value))}>{options.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>}</li>
        })}</ul>
      </section>}
      <section className="shelf">
        <SectionBar icon={<FolderSync size={18} />} title="Dossiers surveillés"><button className="button small primary" onClick={() => void watchFolder()}><FolderPlus size={15} />Surveiller un dossier</button></SectionBar>
        <p className="quiet block">Un émulateur connu installé dans un de ces dossiers est ajouté tout seul, avec ses consoles.</p>
        <ul className="lines"><li><span className="grow mono">{data.home}\emulators</span></li>{data.settings.emulatorDirs.map((path) => <li key={path}><span className="grow mono">{path}</span>
          <button className="icon-button" aria-label={`Ne plus surveiller ${path}`} title="Ne plus surveiller (les émulateurs restent)" onClick={() => void call('removeEmulatorFolder', path)}><X size={16} /></button></li>)}</ul>
      </section>
      {editing && <EmulatorForm {...editing} onClose={() => setEditing(null)} />}
      {deleting && <Confirm title={`Supprimer ${deleting.name} ?`} action="Supprimer" onClose={() => setDeleting(null)}
        text="Seule sa configuration est supprimée de RETRO HUB. Le programme reste sur votre disque." onConfirm={() => void call('deleteEmulator', deleting.id)} />}
    </>
  )
}
