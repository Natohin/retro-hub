import { useSyncExternalStore, type ReactNode } from 'react'
import { inputLabel, strength, type PadFamily, type PadInfo, type PadState } from '@shared/pads'

/** Dernier état de chaque manette. Hors de React : à soixante envois par seconde, seuls les dessins concernés doivent suivre. */
const states = new Map<number, PadState>()
const listeners = new Set<() => void>()
export const liveState = (id: number): PadState | undefined => states.get(id)
export function pushState(state: PadState): void { states.set(state.id, state); listeners.forEach((run) => run()) }
export function keepStates(ids: number[]): void { for (const id of states.keys()) if (!ids.includes(id)) states.delete(id); listeners.forEach((run) => run()) }
export function watchStates(run: () => void): () => void { listeners.add(run); return () => { listeners.delete(run) } }
function useLive<T extends number | string | undefined>(id: number | undefined, read: (state: PadState) => T): T | undefined {
  return useSyncExternalStore(watchStates, () => { const state = id === undefined ? undefined : states.get(id); return state && read(state) })
}

/** Nom d'une entrée, allumé quand elle est enfoncée. */
export function InputTag({ id, family, input }: { id: number | undefined; family: PadFamily; input: string }): ReactNode {
  const on = useLive(id, (s) => (strength(s, input) > 0.5 ? 1 : 0))
  return <span className={`tag${on ? ' is-on' : ''}`}>{inputLabel(family, input)}</span>
}

const ROUND: Record<string, [number, number, number]> = { south: [298, 112, 11], east: [320, 90, 11], west: [276, 90, 11], north: [298, 68, 11], back: [160, 74, 7], start: [220, 74, 7], guide: [190, 92, 9] }
const SHORT: Record<'xbox' | 'playstation' | 'nintendo' | 'generic', Record<string, string>> = {
  xbox: { south: 'A', east: 'B', west: 'X', north: 'Y' }, playstation: { south: '✕', east: '○', west: '□', north: '△' }, nintendo: { south: 'B', east: 'A', west: 'Y', north: 'X', back: '−', start: '+' }, generic: {}
}
const shortOf = (family: PadFamily): Record<string, string> => SHORT[family.startsWith('joycon') ? 'nintendo' : family as 'xbox']

function Spot({ id, input, children }: { id: number; input: string; children: ReactNode }): ReactNode {
  const force = useLive(id, (s) => Math.round(strength(s, input) * 20) / 20) ?? 0
  return <g className={force > 0.5 ? 'is-on' : undefined} data-input={input}>{children}</g>
}
function Trigger({ id, input, x, label }: { id: number; input: string; x: number; label: string }): ReactNode {
  const force = useLive(id, (s) => Math.round(strength(s, input) * 50) / 50) ?? 0
  return <g data-input={input}><rect className="part" x={x} y={4} width={74} height={14} rx={6} /><rect className="fill" x={x} y={4} width={74 * force} height={14} rx={6} /><text x={x + 37} y={15}>{label}</text></g>
}
function Stick({ id, axis, click, x, y }: { id: number; axis: 0 | 2; click: string; x: number; y: number }): ReactNode {
  const at = useLive(id, (s) => `${Math.round((s.a[axis] ?? 0) / 1100)} ${Math.round((s.a[axis + 1] ?? 0) / 1100)}`) ?? '0 0'
  const [dx, dy] = at.split(' ').map(Number) as [number, number]
  return <Spot id={id} input={click}><circle className="well" cx={x} cy={y} r={25} /><circle className="part" cx={x + dx * 0.42} cy={y + dy * 0.42} r={16} /></Spot>
}

/** Manette dessinée, animée par ce que Windows reçoit réellement. */
export function PadPicture({ pad, family }: { pad: PadInfo; family: PadFamily }): ReactNode {
  const { id } = pad, glyphs = shortOf(family)
  // Sur une PlayStation, le joystick gauche est en bas et la croix en haut ; ailleurs, c'est l'inverse.
  const low = family === 'playstation' || family === 'generic'
  const [sx, sy, cx, cy] = low ? [138, 134, 82, 90] : [82, 90, 138, 134]
  const arm = { up: [cx - 8, cy - 26, 16, 20], down: [cx - 8, cy + 6, 16, 20], left: [cx - 26, cy - 8, 20, 16], right: [cx + 6, cy - 8, 20, 16] } as const
  return (
    <svg className="pad-picture" viewBox="0 0 380 210" role="img" aria-label={`État de la manette ${pad.name}`}>
      <Trigger id={id} input="lt" x={46} label={inputLabel(family, 'lt')} /><Trigger id={id} input="rt" x={260} label={inputLabel(family, 'rt')} />
      {([['lb', 46], ['rb', 260]] as const).map(([input, x]) => <Spot key={input} id={id} input={input}><rect className="part" x={x} y={22} width={74} height={13} rx={5} /><text x={x + 37} y={32.5}>{inputLabel(family, input)}</text></Spot>)}
      <path className="body" d="M92 42h196c44 0 62 34 72 86 8 44-4 72-28 72-22 0-34-24-52-40H100c-18 16-30 40-52 40-24 0-36-28-28-72 10-52 28-86 72-86z" />
      <Stick id={id} axis={0} click="l3" x={sx} y={sy} /><Stick id={id} axis={2} click="r3" x={242} y={134} />
      {(Object.entries(arm) as [string, readonly [number, number, number, number]][]).map(([input, [x, y, w, h]]) => <Spot key={input} id={id} input={input}><rect className="part" x={x} y={y} width={w} height={h} rx={4} /></Spot>)}
      {Object.entries(ROUND).map(([input, [x, y, r]]) => <Spot key={input} id={id} input={input}><circle className="part" cx={x} cy={y} r={r} />{glyphs[input] && <text x={x} y={y + 4}>{glyphs[input]}</text>}</Spot>)}
    </svg>
  )
}

/** Manette inconnue : ses boutons n'ont que des numéros. */
export function RawPicture({ pad }: { pad: PadInfo }): ReactNode {
  const axes = useLive(pad.id, (s) => s.ra.map((v) => Math.round(v / 655)).join(' ')) ?? ''
  return <div className="pad-raw"><div className="tags">{Array.from({ length: pad.buttons }, (_, i) => <InputTag key={i} id={pad.id} family="generic" input={`b${i}`} />)}{Array.from({ length: pad.hats }, (_, h) => ['n', 'e', 's', 'w'].map((d) => <InputTag key={`${h}${d}`} id={pad.id} family="generic" input={`h${h}${d}`} />))}</div>
    {axes && <ul>{axes.split(' ').map((v, i) => <li key={i}><span>Axe {i + 1}</span><meter min={-50} max={50} value={Number(v)} /></li>)}</ul>}</div>
}
