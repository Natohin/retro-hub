import { RotateCcw } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { describeBinding, encodeKey, encodePad, type KeyStyle } from '@shared/keys'
import { sameValue, type TuningOption } from '@shared/tuning'

/** Curseur qui suit la main et n'enregistre qu'une fois relâché. */
export function Slider({ label, value, min, max, step = 1, unit = '', disabled, onMove, onCommit }: {
  label: string; value: number; min: number; max: number; step?: number; unit?: string; disabled?: boolean; onMove?: (value: number) => void; onCommit: (value: number) => void
}): ReactNode {
  const [shown, setShown] = useState(value)
  const touched = useRef(false)
  useEffect(() => { if (!touched.current) setShown(value) }, [value])
  const commit = (): void => { if (touched.current) { touched.current = false; onCommit(shown) } }
  return <span className="slider"><input type="range" aria-label={label} aria-valuetext={`${shown}${unit}`} min={min} max={max} step={step} value={shown} disabled={disabled}
    onChange={(e) => { touched.current = true; const next = Number(e.target.value); setShown(next); onMove?.(next) }} onPointerUp={commit} onKeyUp={commit} onBlur={commit} /><output>{shown}{unit}</output></span>
}

/** Attend une touche du clavier ou un bouton de manette. */
function KeyButton({ option, value, style, pad, disabled, onChange }: { option: TuningOption; value: string; style: KeyStyle; pad: string | undefined; disabled: boolean; onChange: (value: string) => void }): ReactNode {
  const [waiting, setWaiting] = useState(false)
  const [refused, setRefused] = useState(false)
  const take = (encoded: string | null): void => { setWaiting(false); setRefused(encoded === null); if (encoded !== null) onChange(encoded) }
  useEffect(() => {
    if (!waiting || style !== 'qt-param') return
    const pressed = (): Set<number> => new Set(navigator.getGamepads().flatMap((g) => g?.buttons.flatMap((b, i) => (b.pressed ? [i] : [])) ?? []))
    const before = pressed()
    const timer = setInterval(() => { for (const button of pressed()) if (!before.has(button)) return take(encodePad(button, pad)) }, 30)
    return () => clearInterval(timer)
  })
  return <button className={`button small key${waiting ? ' is-recording' : ''}`} disabled={disabled} aria-label={`${option.label} : ${describeBinding(style, value)}`} title={refused ? 'Cet émulateur ne peut pas recevoir cette touche.' : 'Cliquez, puis appuyez sur la nouvelle touche'}
    onClick={() => { setRefused(false); setWaiting(true) }} onBlur={() => setWaiting(false)}
    onKeyDown={(e) => {
      if (!waiting) return
      e.preventDefault(); e.stopPropagation()
      if (e.key === 'Escape') setWaiting(false)
      else take(encodeKey(style, { key: e.key, code: e.code, keyCode: e.keyCode }))
    }}>{waiting ? 'Appuyez…' : refused ? 'Touche refusée' : describeBinding(style, value)}</button>
}

export function TuningControl({ option, value, keyStyle, pad, disabled = false, onChange }: {
  option: TuningOption; value: string; keyStyle: KeyStyle; pad?: string | undefined; disabled?: boolean; onChange: (value: string) => void
}): ReactNode {
  if (option.kind === 'switch') {
    const on = sameValue(value, option.on!)
    return <input type="checkbox" role="switch" className="toggle" aria-label={option.label} checked={on} disabled={disabled} onChange={() => onChange(on ? option.off! : option.on!)} />
  }
  if (option.kind === 'choice') {
    const known = option.choices!.find(([v]) => sameValue(v, value))
    return <select aria-label={option.label} value={known?.[0] ?? value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      {!known && <option value={value}>Autre ({value})</option>}{option.choices!.map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select>
  }
  if (option.kind === 'range') return <Slider label={option.label} value={Number(value) || 0} min={option.min!} max={option.max!} step={option.step ?? 1} unit={option.unit ?? ''} disabled={disabled} onCommit={(n) => onChange(String(n))} />
  return <KeyButton option={option} value={value} style={keyStyle} pad={pad} disabled={disabled} onChange={onChange} />
}

/** Une ligne de réglage : nom, provenance de la valeur, contrôle, retour à la valeur héritée. */
export function TuningRow({ label, hint, note, changed, resetLabel, onReset, children }: {
  label: string; hint?: string | undefined; note?: string | undefined; changed: boolean; resetLabel: string; onReset: () => void; children: ReactNode
}): ReactNode {
  return <div className={`option tuning${changed ? ' is-changed' : ''}`}><span><b>{label}</b>{hint && <span className="quiet">{hint}</span>}{note && <span className="source">{note}</span>}</span>{children}
    <button className="icon-button" disabled={!changed} style={{ visibility: changed ? 'visible' : 'hidden' }} aria-label={`${label} : ${resetLabel}`} title={resetLabel} onClick={onReset}><RotateCcw size={15} /></button></div>
}
