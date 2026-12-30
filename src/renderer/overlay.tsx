import '@fontsource-variable/archivo/wdth.css'
import './styles.css'
import { Crosshair, Expand, LogOut, Pause, Play, Settings2, Shrink } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import type { ApiMethod, RetroHubApi } from '@shared/api'
import type { GameTuning, LiveSession } from '@shared/tuning'
import type { Result, Snapshot } from '@shared/types'
import { Slider, TuningControl } from './components/TuningField'

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), select:not(:disabled)'
/** Déplace la sélection, ou change la valeur sous la sélection : utile à la manette comme aux flèches du clavier. */
function steer(direction: 'up' | 'down' | 'left' | 'right'): void {
  const items = [...document.querySelectorAll<HTMLElement>(FOCUSABLE)]
  const at = items.indexOf(document.activeElement as HTMLElement)
  const target = items[at]
  if (direction === 'up' || direction === 'down' || !(target instanceof HTMLInputElement && target.type === 'range' || target instanceof HTMLSelectElement)) {
    const step = direction === 'up' || direction === 'left' ? -1 : 1
    return items[(at + step + items.length) % items.length]?.focus()
  }
  const step = direction === 'left' ? -1 : 1
  if (target instanceof HTMLSelectElement) {
    const next = target.selectedIndex + step
    if (next < 0 || next >= target.options.length) return
    target.selectedIndex = next
  } else {
    // React ne voit un changement fait par programme que par l'accesseur d'origine.
    const value = Math.min(Number(target.max), Math.max(Number(target.min), Number(target.value) + step * Math.max(Number(target.step) || 1, 5)))
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(target, String(value))
  }
  target.dispatchEvent(new Event(target instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  target.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }))
}

function Menu(): ReactNode {
  const [live, setLive] = useState<LiveSession | null>(null)
  const [tuning, setTuning] = useState<GameTuning | null>(null)
  const [problem, setProblem] = useState('')
  const [quitting, setQuitting] = useState(false)
  const [message, setMessage] = useState('')
  const first = useRef<HTMLButtonElement>(null)

  const call = useCallback(async <K extends ApiMethod>(method: K, ...args: Parameters<RetroHubApi[K]>): Promise<Awaited<ReturnType<RetroHubApi[K]>> | undefined> => {
    const result = (await window.retrohub.invoke(method, args)) as Result<never>
    setProblem(result.ok ? '' : result.message)
    return result.ok ? result.value : undefined
  }, [])
  useEffect(() => {
    const refresh = async (): Promise<void> => {
      const session = await call('liveSession')
      setLive(session ?? null)
      if (session) setTuning(await call('gameTuning', session.gameId) ?? null)
    }
    const dress = async (): Promise<void> => {
      const data = (await window.retrohub.invoke('snapshot', [])) as Result<Snapshot>
      if (!data.ok) return
      const { prefs } = data.value.profiles.find((p) => p.id === data.value.settings.activeProfile) ?? data.value.profiles[0]!
      for (const [name, value] of Object.entries((data.value.themes.find((t) => t.id === prefs.theme) ?? data.value.themes[0]!).colors)) document.documentElement.style.setProperty(`--${name}`, value)
      document.documentElement.dataset.animations = prefs.animations
    }
    const opened = (): void => { if (document.visibilityState === 'visible') { setQuitting(false); setMessage(''); void dress(); first.current?.focus() } }
    void refresh(); void dress()
    document.addEventListener('visibilitychange', opened)
    const stop = window.retrohub.onChanged(() => void refresh())
    return () => { stop(); document.removeEventListener('visibilitychange', opened) }
  }, [call])
  useEffect(() => {
    const press = (e: KeyboardEvent): void => {
      if (!e.isTrusted) return
      if (e.key === 'Escape') void call('closeMenu')
      const arrow = ({ ArrowUp: 'up', ArrowDown: 'down' } as const)[e.key as 'ArrowUp']
      if (arrow && !(e.target instanceof HTMLSelectElement)) { e.preventDefault(); steer(arrow) }
    }
    window.addEventListener('keydown', press)
    // Manette : croix ou joystick pour se déplacer, bouton du bas pour valider, bouton de droite pour revenir.
    let held = new Set<number>(navigator.getGamepads().flatMap((g) => g?.buttons.flatMap((b, i) => (b.pressed ? [i] : [])) ?? [])), since = 0
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return
      const now = new Set<number>()
      for (const pad of navigator.getGamepads()) if (pad) {
        pad.buttons.forEach((b, i) => { if (b.pressed) now.add(i) })
        const [x = 0, y = 0] = pad.axes
        if (y < -0.6) now.add(12); if (y > 0.6) now.add(13); if (x < -0.6) now.add(14); if (x > 0.6) now.add(15)
      }
      const fresh = [...now].filter((b) => !held.has(b))
      if (fresh.length) since = Date.now()
      const active = fresh.length ? fresh : Date.now() - since > 380 ? [...now].filter((b) => b >= 12 && b <= 15) : []
      held = now
      for (const button of active) {
        const way = ({ 12: 'up', 13: 'down', 14: 'left', 15: 'right' } as const)[button as 12]
        if (way) steer(way)
        else if (button === 0) (document.activeElement as HTMLElement | null)?.click()
        else if (button === 1) void call('closeMenu')
      }
    }, 60)
    return () => { window.removeEventListener('keydown', press); clearInterval(timer) }
  }, [call])

  if (!live) return null
  if (live.pointerStep !== null) return (
    <div className="aim" onClick={(e) => void call('markPointer', e.clientX, e.clientY).then((text) => { if (text) setMessage(text) })}>
      <p role="status"><b>Repère {live.pointerStep + 1} sur 2.</b> Le jeu est figé : cliquez sur la pointe du curseur du jeu. Échap pour abandonner.</p>
    </div>
  )
  const save = (option: string, value: string): void => { if (tuning) void call('setGameTuning', live.gameId, tuning.activeId, option, value).then((t) => { if (t) setTuning(t) }) }
  const quick = tuning?.options.filter((o) => o.quick) ?? []
  return (
    <div className="veil" onPointerDown={(e) => { if (e.target === e.currentTarget) void call('closeMenu') }}>
      <aside className="game-menu" role="dialog" aria-label="Menu de la partie">
        <header><h1>{live.title}</h1><p className="quiet">{live.emulatorName}{live.profileName && `, profil « ${live.profileName} »`}{live.paused && ', jeu en pause'}</p></header>
        <div className="menu-main">
          <button ref={first} className="button primary" autoFocus onClick={() => void call('closeMenu')}><Play size={18} fill="currentColor" />Reprendre</button>
          <button className="button" disabled={!live.ready} aria-pressed={live.paused} onClick={() => void call('pauseGame', !live.paused)}>{live.paused ? <Play size={17} /> : <Pause size={17} />}{live.paused ? 'Relancer' : 'Mettre en pause'}</button>
          {live.canFullscreen && <button className="button" disabled={!live.ready} onClick={() => void call('liveAction', 'fullscreen')}>{live.fullscreen ? <Shrink size={17} /> : <Expand size={17} />}{live.fullscreen ? 'Passer en fenêtre' : 'Plein écran'}</button>}
        </div>
        {!live.ready && <p className="warning">Le contrôle de la partie n’a pas démarré : volume, pause et fermeture sont indisponibles.</p>}
        {live.padNote && <p className="warning" role="status">{live.padNote}</p>}
        {message && <p role="status">{message}</p>}
        {problem && <p className="warning" role="alert">{problem}</p>}
        <section><h2>Tout de suite</h2>
          <div className="option"><b>Volume</b><Slider label="Volume" value={live.volume} min={0} max={100} unit=" %" disabled={!live.ready} onMove={(v) => void call('setLiveVolume', v)} onCommit={(v) => void call('setLiveVolume', v)} /></div>
          {live.volume !== live.savedVolume && <button className="button small keep" onClick={() => void call('keepLiveVolume')}>Garder {live.volume} % pour ce jeu</button>}
          {live.actions.map((a) => <button key={a.id} className="menu-action" disabled={!live.ready} onClick={() => void call('liveAction', a.id)}>{a.label}</button>)}
        </section>
        {live.canPoint && <section><h2>Curseur de la Wii</h2>
          <p className="quiet">S’il reste décalé dans ce jeu, cliquez sur « Caler le curseur ». Placez ensuite la souris près d’un coin de l’image, rouvrez ce menu avec le raccourci clavier et cliquez sur le curseur du jeu. Recommencez près du coin opposé.</p>
          <button className="menu-action" disabled={!live.ready} onClick={() => void call('startPointer')}><Crosshair size={15} className="inline-icon" />Caler le curseur</button></section>}
        {tuning && (quick.length > 0 || tuning.profiles.length > 1) && <section><h2>Au prochain lancement{tuning.pending.length > 0 && <span className="badge-text">{tuning.pending.length} en attente</span>}</h2>
          <div className="option"><b>Profil</b><select aria-label="Profil" value={tuning.activeId} onChange={(e) => void call('selectGameProfile', live.gameId, Number(e.target.value)).then((t) => { if (t) setTuning(t) })}>{tuning.profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
          {quick.map((o) => <div key={o.id} className={`option${tuning.pending.includes(o.id) ? ' is-pending' : ''}`}><b>{o.label}</b><TuningControl option={o} value={tuning.resolved[o.id]!.value} keyStyle={tuning.keyStyle} onChange={(v) => save(o.id, v)} /></div>)}
        </section>}
        <footer>{quitting ? <div className="quit"><p>{live.closing ? 'L’émulateur n’a pas répondu. L’arrêt forcé perd tout ce qui n’est pas sauvegardé.' : 'Pensez à sauvegarder dans le jeu. L’émulateur peut demander une confirmation.'}</p>
          <button className="button" autoFocus onClick={() => setQuitting(false)}>Annuler</button><button className="button danger" onClick={() => void call('quitGame', live.closing)}>{live.closing ? 'Forcer l’arrêt' : 'Quitter la partie'}</button></div>
          : <><button className="button" onClick={() => void call('showTuning', live.gameId)}><Settings2 size={16} />Tous les réglages</button><button className="button danger" disabled={!live.ready} onClick={() => setQuitting(true)}><LogOut size={16} />Quitter…</button></>}</footer>
      </aside>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<Menu />)
