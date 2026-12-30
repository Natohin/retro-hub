import { Play, Settings2, X } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { sameValue, SOURCES, VOLUME, type GameTuning } from '@shared/tuning'
import { targetById, type GamePad } from '@shared/pads'
import type { Game, InstalledMods, Result } from '@shared/types'
import { useStore } from '../store'
import { Cover } from './GameCard'
import { Slider, TuningControl } from './TuningField'

/** Menu avant la partie. Il s'ouvre prêt à lancer : Entrée suffit. */
export function LaunchMenu({ game }: { game: Game }): ReactNode {
  const { call, launch, openTuning, platform, platformName } = useStore()
  const dialog = useRef<HTMLDialogElement>(null)
  const [tuning, setTuning] = useState<GameTuning | null>(null)
  const [mods, setMods] = useState<InstalledMods | null>(null)
  const [pad, setPad] = useState<GamePad | null>(null)
  const [problem, setProblem] = useState('')
  const saving = useRef<Promise<unknown>>(Promise.resolve())
  const close = (): void => launch(null)
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal() }, [])
  useEffect(() => { void call('gameTuning', game.id).then((t) => { if (t) setTuning(t) }) }, [call, game.id])
  useEffect(() => { void call('installedMods', game.id).then((m) => { if (m?.items.length) setMods(m) }) }, [call, game.id])
  useEffect(() => { void call('gamePad', game.id).then((p) => { if (p) setPad(p) }) }, [call, game.id])
  const wait = (work: Promise<unknown>): void => { saving.current = Promise.all([saving.current, work]) }
  const keep = (work: Promise<GameTuning | undefined>): void => wait(work.then((t) => { if (t) setTuning(t) }))
  const keepPad = (work: Promise<GamePad | undefined>): void => wait(work.then((p) => { if (p) setPad(p) }))
  const setMod = (id: string, on: boolean): void => wait((async () => {
    // Un message ordinaire passerait sous ce menu : l'erreur est affichée dedans.
    const result = (await window.retrohub.invoke('setInstalledMod', [game.id, id, on])) as Result<true>
    setProblem(result.ok ? '' : result.message)
    const next = await call('installedMods', game.id)
    if (next) setMods(next)
  })())
  const set = (option: string, value: string): void => {
    if (!tuning) return
    const layer = option === VOLUME && tuning.volume.source !== 'profile' ? 'game' : tuning.activeId
    keep(call('setGameTuning', game.id, layer, option, value))
  }
  const start = async (): Promise<void> => {
    // Un curseur encore tenu s'enregistre en perdant la main : on attend cette dernière écriture.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    await saving.current
    close()
    void call('play', game.id)
  }
  const fullscreen = tuning?.options.find((o) => o.common === 'fullscreen')
  const quick = tuning?.options.filter((o) => o.quick && o !== fullscreen) ?? []
  const isFull = fullscreen && sameValue(tuning!.resolved[fullscreen.id]!.value, fullscreen.on!)
  return (
    <dialog ref={dialog} className="modal launch" aria-label={`Lancer ${game.title}`} style={{ '--tint': platform(game.platformId)?.color ?? '#5a677f' } as CSSProperties}
      onCancel={(e) => { e.preventDefault(); close() }} onClick={(e) => { if (e.target === dialog.current) close() }}>
      <div className="launch-head"><div className="panel-cover"><Cover game={game} /></div>
        <div className="grow"><h2>{game.title}</h2><p className="facts">{platformName(game.platformId)}{tuning && `  ·  ${tuning.emulatorName}`}</p>
          <button className="button primary launch-go" autoFocus onClick={() => void start()}><Play size={18} fill="currentColor" />Lancer</button></div>
        <button className="icon-button" onClick={close} aria-label="Fermer"><X size={18} /></button></div>
      <div className="launch-body">
        {!tuning ? <p className="quiet">Lecture des réglages…</p> : <>
          <div className="segments" role="radiogroup" aria-label="Profil">{tuning.profiles.map((p) => <button key={p.id} role="radio" aria-checked={p.id === tuning.activeId} onClick={() => keep(call('selectGameProfile', game.id, p.id))}>{p.name}</button>)}</div>
          <div className="option"><span><b>Volume du jeu</b><span className="quiet">{SOURCES[tuning.volume.source]}</span></span><Slider label="Volume du jeu" value={tuning.volume.value} min={0} max={100} unit=" %" onCommit={(v) => set(VOLUME, String(v))} /></div>
          {fullscreen && <div className="option"><b>Affichage</b><div className="segments small" role="radiogroup" aria-label="Affichage">
            <button role="radio" aria-checked={isFull === true} onClick={() => set(fullscreen.id, fullscreen.on!)}>Plein écran</button><button role="radio" aria-checked={!isFull} onClick={() => set(fullscreen.id, fullscreen.off!)}>Fenêtre</button></div></div>}
          {pad?.target && <div className="option"><span><b>Manette</b><span className="quiet">{pad.pad ? `${pad.pad.name}. ${pad.using === 'profile' ? `Profil « ${pad.profileName} ».` : pad.note}` : pad.note}{pad.others.map((o) => ` Joueur ${o.player} : ${o.name}${o.using === 'unset' || o.using === 'blocked' ? ' (non réglée)' : ''}.`).join('')}</span></span>
            {pad.pad && <select aria-label="Profil de manette" value={String(pad.choice)} onChange={(e) => keepPad(call('setGamePad', game.id, { choice: e.target.value === 'null' ? null : e.target.value === 'auto' || e.target.value === 'emulator' ? e.target.value : Number(e.target.value) }))}>
              <option value="null">Choix habituel</option><option value="auto">Automatique</option><option value="emulator">Celle de l’émulateur</option>{pad.profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}</div>}
          {pad?.pad && pad.targets.length > 1 && <div className="option"><b>Jouer comme avec</b><select aria-label="Manette émulée" value={pad.target!} onChange={(e) => keepPad(call('setGamePad', game.id, { target: e.target.value }))}>{pad.targets.map((id) => <option key={id} value={id}>{targetById(id)!.name}</option>)}</select></div>}
          {pad?.calibrated && <div className="option"><span><b>Curseur de la Wii</b><span className="quiet">Calé pour ce jeu.</span></span><button className="button small" onClick={() => keepPad(call('resetPointer', game.id))}>Effacer le calage</button></div>}
          {mods && <details className="launch-mods" open><summary><b>Mods et codes</b><span className="quiet">{mods.items.filter((m) => m.enabled).length} actif(s) sur {mods.items.length}</span></summary>
            {problem && <p className="warning" role="alert">{problem}</p>}
            {mods.items.map((m) => <div key={m.id} className="option"><span><b>{m.name}</b>{m.problem ? <span className="quiet">{m.problem} Voir la page Modding.</span> : <span className="quiet">{m.kind === 'code' ? 'Code de triche' : 'Mod'}</span>}</span>
              <input type="checkbox" role="switch" className="toggle" aria-label={`Activer ${m.name}`} disabled={m.problem !== null} checked={m.enabled} onChange={() => setMod(m.id, !m.enabled)} /></div>)}</details>}
          {quick.map((o) => <div key={o.id} className="option"><b>{o.label}</b><TuningControl option={o} value={tuning.resolved[o.id]!.value} keyStyle={tuning.keyStyle} onChange={(v) => set(o.id, v)} /></div>)}
          {tuning.problem && <p className="quiet">{tuning.problem}</p>}
        </>}
      </div>
      <footer><label className="check quiet"><input type="checkbox" onChange={(e) => void call('updateSettings', { launch: { ask: !e.target.checked } })} />Lancer directement la prochaine fois</label>
        <button className="button" onClick={() => { close(); openTuning('game', game.id) }}><Settings2 size={16} />Tous les réglages</button></footer>
    </dialog>
  )
}
