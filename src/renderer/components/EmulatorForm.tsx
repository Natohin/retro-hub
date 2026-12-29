import { CircleCheck, CircleX, FolderOpen, FolderPlus, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type { Check, EmulatorInput, EmulatorPlatform } from '@shared/types'
import { useStore } from '../store'
import { ConsoleIcon } from './ConsoleIcon'
import { Field, Modal } from './Modal'

export function EmulatorForm({ id, initial, onClose }: { id: number | null; initial: EmulatorInput; onClose: () => void }): ReactNode {
  const { data, call } = useStore()
  const [form, setForm] = useState(initial)
  const [checks, setChecks] = useState<Check[]>([])
  const wantsCore = form.args.includes('{core}')
  const update = (patch: Partial<EmulatorInput>): void => { setForm({ ...form, ...patch }); setChecks([]) }
  const change = (platformId: string, patch: Partial<EmulatorPlatform>): void =>
    update({ platforms: form.platforms.map((p) => (p.platformId === platformId ? { ...p, ...patch } : p)) })
  const toggle = (platformId: string): void => update({
    platforms: form.platforms.some((p) => p.platformId === platformId)
      ? form.platforms.filter((p) => p.platformId !== platformId)
      : [...form.platforms, { platformId, core: '', isDefault: !data.emulators.some((e) => e.id !== id && e.platforms.some((p) => p.platformId === platformId)) }]
  })
  const browse = async (): Promise<void> => { const found = await call('pickEmulator'); if (found) update({ exePath: found.exePath, savesDirs: [...new Set([...form.savesDirs, ...found.savesDirs])] }) }
  const browseCore = async (platformId: string): Promise<void> => {
    const core = await call('pickCore', form.exePath)
    if (core) change(platformId, { core })
  }
  return (
    <Modal title={id === null ? 'Ajouter un émulateur' : `Modifier ${initial.name}`} onClose={onClose} footer={<>
      <button className="button push" onClick={async () => setChecks((await call('testEmulator', form)) ?? [])}>Tester la configuration</button>
      <button className="button" onClick={onClose}>Annuler</button>
      <button className="button primary" onClick={async () => { if (await call('saveEmulator', id, form)) onClose() }}>Enregistrer</button>
    </>}>
      <div className="form">
        <Field label="Nom"><input value={form.name} maxLength={80} onChange={(e) => update({ name: e.target.value })} /></Field>
        <Field label="Exécutable">
          <div className="with-button">
            <input className="mono" value={form.exePath} onChange={(e) => update({ exePath: e.target.value })} />
            <button className="button" type="button" onClick={() => void browse()}><FolderOpen size={16} />Parcourir</button>
          </div>
        </Field>
        <Field label="Arguments de lancement" hint="{rom} chemin du jeu, {romName} nom sans extension, {romDir} dossier du jeu, {core} cœur RetroArch, {emulatorDir} dossier de l’émulateur.">
          <input className="mono" value={form.args} onChange={(e) => update({ args: e.target.value })} />
        </Field>
        <fieldset>
          <legend>Dossiers de sauvegardes</legend>
          <ul className="lines">{form.savesDirs.map((dir) => <li key={dir}><span className="mono grow">{dir}</span>
            <button type="button" className="icon-button" aria-label={`Enlever ${dir}`} onClick={() => update({ savesDirs: form.savesDirs.filter((d) => d !== dir) })}><X size={15} /></button></li>)}</ul>
          <button type="button" className="button small" onClick={async () => { const dir = await call('pickSavesDir'); if (dir && !form.savesDirs.includes(dir)) update({ savesDirs: [...form.savesDirs, dir] }) }}><FolderPlus size={15} />Ajouter un dossier</button>
          <small>RETRO HUB y cherche les fichiers portant le nom du jeu.</small>
        </fieldset>
        {checks.length > 0 && <ul className="checks">{checks.map((c) => (
          <li key={c.label + c.detail} className={c.ok ? 'ok' : 'bad'}>{c.ok ? <CircleCheck size={16} /> : <CircleX size={16} />}<b>{c.label}</b><span>{c.detail}</span></li>
        ))}</ul>}
        <fieldset>
          <legend>Consoles prises en charge</legend>
          <div className="picks">{data.platforms.map((p) => {
            const on = form.platforms.some((f) => f.platformId === p.id)
            return <button type="button" key={p.id} className={`pick${on ? ' is-on' : ''}`} aria-pressed={on} onClick={() => toggle(p.id)}><ConsoleIcon id={p.id} color={p.color} />{p.name}</button>
          })}</div>
        </fieldset>
        {form.platforms.length > 0 && <ul className="lines">{form.platforms.map((p) => (
          <li key={p.platformId}>
            <b>{data.platforms.find((d) => d.id === p.platformId)?.name ?? p.platformId}</b>
            {wantsCore && <button type="button" className="button small" onClick={() => void browseCore(p.platformId)} title={p.core}>
              {p.core ? p.core.split(/[\\/]/).pop() : 'Choisir un cœur…'}</button>}
            <label className="check"><input type="checkbox" checked={p.isDefault} onChange={(e) => change(p.platformId, { isDefault: e.target.checked })} />Par défaut</label>
          </li>
        ))}</ul>}
      </div>
    </Modal>
  )
}
