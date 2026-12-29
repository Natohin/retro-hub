import type { ReactNode } from 'react'

/* Dessins originaux et stylisés, sans logo de marque. Repère commun : 120 × 100. */
const D = '#2b3140'
const Cross = ({ x, y, s = 7, c = D }: { x: number; y: number; s?: number; c?: string }): ReactNode => (
  <path d={`M${x - s / 2} ${y - s * 1.5}h${s}v${s}h${s}v${s}h-${s}v${s}h-${s}v-${s}h-${s}v-${s}h${s}z`} fill={c} />
)
const Dots = ({ at, r = 4 }: { at: [number, number, string][]; r?: number }): ReactNode => (
  <>{at.map(([x, y, c]) => <circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill={c} />)}</>
)
const Screen = ({ x, y, w, h, c = '#7f95a8' }: { x: number; y: number; w: number; h: number; c?: string }): ReactNode => (
  <><rect x={x} y={y} width={w} height={h} rx="2" fill={c} /><path d={`M${x} ${y + h}V${y}h${w * 0.62}z`} fill="#fff" opacity=".14" /></>
)
const upright = (body: string, screen: string, buttons: string): ReactNode => (
  <>
    <path d="M34 6h52a4 4 0 0 1 4 4v72a12 12 0 0 1-12 12H34a4 4 0 0 1-4-4V10a4 4 0 0 1 4-4z" fill={body} />
    <rect x="37" y="13" width="46" height="37" rx="4" fill="#4b5266" /><Screen x={44} y={18} w={32} h={27} c={screen} />
    <Cross x={45} y={66} /><Dots at={[[70, 69, buttons], [80, 63, buttons]]} /><path d="M50 83l8-3M62 83l8-3" stroke={D} strokeWidth="3" strokeLinecap="round" />
  </>
)
const twoGrips = (body: string, face: ReactNode): ReactNode => (
  <><path d="M30 26h60c14 0 21 15 23 34 2 15-3 26-11 26-9 0-11-20-24-20H42c-13 0-15 20-24 20C10 86 5 75 7 60c2-19 9-34 23-34z" fill={body} />{face}</>
)
const disc = (body: string, accent: string): ReactNode => (
  <>
    <rect x="12" y="30" width="96" height="48" rx="8" fill={body} /><circle cx="60" cy="50" r="17" fill="#fff" opacity=".16" />
    <circle cx="60" cy="50" r="5" fill={D} /><rect x="22" y="66" width="14" height="5" rx="2.5" fill={accent} /><rect x="84" y="66" width="14" height="5" rx="2.5" fill={D} />
  </>
)
const cartridgePad = (red: string): ReactNode => (
  <>
    <rect x="6" y="28" width="108" height="46" rx="4" fill="#d5d8de" /><rect x="12" y="35" width="96" height="33" rx="2" fill={D} />
    <Cross x={28} y={52} c="#e7e9ee" /><path d="M46 48h24M46 58h24" stroke="#8a91a0" strokeWidth="6" strokeLinecap="round" /><Dots r={6} at={[[82, 55, red], [98, 55, red]]} />
  </>
)

const ICONS: Record<string, ReactNode> = {
  nes: cartridgePad('#d5453c'),
  snes: <><path d="M30 28h60a24 24 0 1 1-14 44H44a24 24 0 1 1-14-44z" fill="#cfd2dc" /><circle cx="91" cy="51" r="19" fill="#aab0c0" /><Cross x={29} y={51} />
    <Dots r={5} at={[[91, 40, '#4b67c4'], [102, 51, '#d5453c'], [91, 62, '#e3b53a'], [80, 51, '#4a9b58']]} /><path d="M50 57l7-6M61 57l7-6" stroke={D} strokeWidth="4" strokeLinecap="round" /></>,
  gb: upright('#cfd0cc', '#93a63c', '#a63d6b'),
  gbc: upright('#36a3c4', '#8fa9b5', '#2b3140'),
  gba: <><path d="M24 28h72c13 0 19 10 19 24s-7 24-19 24H24C12 76 5 66 5 52s6-24 19-24z" fill="#6a62cc" /><rect x="33" y="32" width="54" height="38" rx="4" fill={D} /><Screen x={39} y={37} w={42} h={28} />
    <Cross x={19} y={50} s={6} c="#d9daf0" /><Dots at={[[96, 55, '#d9daf0'], [106, 47, '#d9daf0']]} /></>,
  nds: <><rect x="24" y="5" width="72" height="43" rx="6" fill="#dfe3ea" /><rect x="24" y="51" width="72" height="44" rx="6" fill="#c9ced8" /><Screen x={42} y={11} w={36} h={30} /><Screen x={42} y={57} w={36} h={30} />
    <Cross x={33} y={67} s={4} /><Dots r={2.4} at={[[87, 61, D], [92, 67, D], [87, 73, D], [82, 67, D]]} /></>,
  '3ds': <><rect x="16" y="5" width="88" height="43" rx="7" fill="#d0454c" /><rect x="16" y="51" width="88" height="44" rx="7" fill="#b73b43" /><Screen x={30} y={11} w={60} h={30} /><Screen x={42} y={57} w={36} h={28} />
    <circle cx="29" cy="63" r="6.5" fill="#e7e9ee" /><Cross x={29} y={81} s={4} /><Dots r={2.6} at={[[91, 61, D], [97, 67, D], [91, 73, D], [85, 67, D]]} /></>,
  switch: <><rect x="24" y="24" width="72" height="52" rx="3" fill="#2b3140" /><Screen x={29} y={29} w={62} h={42} c="#6d86a3" /><path d="M23 24v52h-5A13 13 0 0 1 5 63V37a13 13 0 0 1 13-13z" fill="#3fa9d6" /><path d="M97 24v52h5a13 13 0 0 0 13-13V37a13 13 0 0 0-13-13z" fill="#e0434b" />
    <Dots r={4} at={[[14, 40, D], [106, 58, D]]} /><Dots r={1.8} at={[[14, 53, D], [18, 57, D], [14, 61, D], [10, 57, D], [106, 36, D], [110, 40, D], [106, 44, D], [102, 40, D]]} /></>,
  n64: <><path d="M14 30c10-10 26-7 46-7s36-3 46 7c9 9 6 40-3 40-8 0-9-13-20-13-9 0-9 5-10 17-1 13-5 21-13 21s-12-8-13-21c-1-12-1-17-10-17-11 0-12 13-20 13-9 0-12-31-3-40z" fill="#a9b0bd" />
    <Cross x={26} y={42} s={6} /><circle cx="60" cy="58" r="8" fill={D} /><circle cx="60" cy="58" r="4.5" fill="#dfe3ea" /><circle cx="60" cy="36" r="4" fill="#d5453c" />
    <Dots r={3.4} at={[[98, 32, '#e3b53a'], [105, 39, '#e3b53a'], [98, 46, '#e3b53a'], [91, 39, '#e3b53a'], [82, 48, '#4a9b58'], [76, 40, '#4b67c4']]} /></>,
  gamecube: twoGrips('#6e5bc0', <><circle cx="29" cy="43" r="9" fill="#c4c9d4" /><circle cx="91" cy="43" r="8" fill="#3fae7a" /><Dots at={[[79, 49, '#d5453c']]} /><path d="M86 30q8-3 12 3M103 38q5 7 1 13" stroke="#c4c9d4" strokeWidth="5" strokeLinecap="round" fill="none" /><Cross x={45} y={57} s={5} c="#c4c9d4" /><circle cx="75" cy="60" r="6" fill="#e3b53a" /></>),
  wii: <><rect x="45" y="3" width="30" height="94" rx="7" fill="#eef1f6" /><Cross x={60} y={20} s={6} c="#a4adbd" /><circle cx="60" cy="39" r="6" fill="#c3cad6" /><Dots r={2.6} at={[[51, 52, '#a4adbd'], [60, 52, '#4fb3d9'], [69, 52, '#a4adbd']]} />
    <Dots r={4} at={[[60, 71, '#c3cad6'], [60, 82, '#c3cad6']]} /></>,
  mastersystem: <><rect x="8" y="28" width="104" height="46" rx="5" fill="#262b37" /><rect x="8" y="46" width="104" height="5" fill="#d6493f" /><rect x="18" y="37" width="28" height="28" rx="5" fill="#3b4254" /><Cross x={32} y={51} c="#8a91a0" /><Dots r={7} at={[[76, 59, '#8a91a0'], [96, 59, '#8a91a0']]} /></>,
  megadrive: <><path d="M30 26c20 5 40 5 60 0 16 0 25 14 25 28s-8 23-18 20c-13-6-18-8-37-8s-24 2-37 8C13 77 5 68 5 54s9-28 25-28z" fill="#232833" /><circle cx="32" cy="48" r="13" fill="#3b4254" /><Cross x={32} y={48} s={6} c="#8a91a0" />
    <Dots r={5.5} at={[[76, 56, '#8a91a0'], [89, 50, '#8a91a0'], [102, 44, '#8a91a0']]} /><path d="M56 40h9" stroke="#d6493f" strokeWidth="4" strokeLinecap="round" /></>,
  dreamcast: <><path d="M28 16h64c14 0 20 14 20 32 0 20-5 34-14 34-8 0-9-13-20-13H42c-11 0-12 13-20 13C13 82 8 68 8 48c0-18 6-32 20-32z" fill="#e4e6ea" /><rect x="42" y="20" width="36" height="26" rx="4" fill="#4b5266" /><Screen x={47} y={24} w={26} h={18} c="#93a87c" />
    <circle cx="26" cy="35" r="8" fill="#a9b0bd" /><Cross x={26} y={57} s={5} /><Dots r={4} at={[[94, 30, '#e3b53a'], [103, 40, '#4b67c4'], [94, 50, '#d5453c'], [85, 40, '#4a9b58']]} /><path d="M60 52l5 8H55z" fill="#e08a3c" /></>,
  ps1: twoGrips('#b9bec9', <><Cross x={31} y={46} s={6} /><circle cx="89" cy="46" r="15" fill="#9ba2b1" /><Dots r={4} at={[[89, 36, '#4fae8f'], [99, 46, '#d5453c'], [89, 56, '#5b7fd0'], [79, 46, '#cf7fb4']]} /><path d="M52 45h6M64 45h6" stroke={D} strokeWidth="4" strokeLinecap="round" /></>),
  ps2: twoGrips('#262b37', <><Cross x={29} y={42} s={6} c="#8a91a0" /><Dots r={3.6} at={[[91, 33, '#4fae8f'], [100, 42, '#d5453c'], [91, 51, '#5b7fd0'], [82, 42, '#cf7fb4']]} /><Dots r={8} at={[[45, 58, '#454d61'], [75, 58, '#454d61']]} /><path d="M54 40h4M62 40h4" stroke="#5b7fd0" strokeWidth="4" strokeLinecap="round" /></>),
  psp: <><rect x="3" y="28" width="114" height="46" rx="22" fill="#262b37" /><Screen x={28} y={33} w={64} h={36} c="#6d86a3" /><Cross x={15} y={47} s={4.5} c="#8a91a0" /><circle cx="16" cy="62" r="3.5" fill="#8a91a0" /><Dots r={2.8} at={[[104, 40, '#4fae8f'], [110, 47, '#d5453c'], [104, 54, '#5b7fd0'], [98, 47, '#cf7fb4']]} /></>,
  atari2600: <><path d="M20 62h80l8 26H12z" fill="#262b37" /><path d="M23 68h74l2 8H21z" fill="#a4642f" /><rect x="54" y="18" width="12" height="46" rx="6" fill="#3b4254" /><circle cx="60" cy="17" r="10" fill="#3b4254" /><circle cx="30" cy="56" r="7" fill="#d5453c" /></>,
  atari7800: <><rect x="8" y="34" width="104" height="42" rx="4" fill="#262b37" /><path d="M8 58h104" stroke="#b9bec9" strokeWidth="5" /><path d="M8 65h104" stroke="#a85f4a" strokeWidth="4" /><rect x="40" y="40" width="40" height="7" rx="2" fill="#12151d" /></>,
  lynx: <><path d="M12 28h96l8 12v24l-8 12H12L4 64V40z" fill="#343a49" /><Screen x={35} y={34} w={48} h={34} c="#8a9a63" /><Cross x={19} y={52} s={6} c="#8a91a0" /><Dots r={4.5} at={[[99, 42, '#c79a35'], [99, 62, '#c79a35']]} /></>,
  arcade: <><path d="M34 6h52l4 14-6 24 10 14v36H26V58l10-14-6-24z" fill="#343a56" /><rect x="36" y="9" width="48" height="10" rx="2" fill="#d64f8c" /><Screen x={41} y={24} w={38} h={24} c="#4fb3d9" /><path d="M28 58h64" stroke="#d64f8c" strokeWidth="3" /><path d="M44 57v-6" stroke="#dfe3ea" strokeWidth="2.5" /><circle cx="44" cy="50" r="3.4" fill="#d5453c" /><Dots r={3} at={[[66, 54, '#e3b53a'], [75, 54, '#4a9b58']]} /><rect x="50" y="70" width="20" height="14" rx="2" fill="#1c2030" /></>,
  none: <><path d="M32 12h40l18 18v58H32z" fill="#3b4559" /><path d="M72 12v18h18z" fill="#5a677f" /><path d="M53 48c0-10 16-10 16 0 0 7-8 6-8 14" stroke="#c5cede" strokeWidth="5" fill="none" strokeLinecap="round" /><circle cx="61" cy="73" r="3.2" fill="#c5cede" /></>
}

export function ConsoleIcon({ id, color = '#7f8ba0' }: { id: string | null; color?: string }): ReactNode {
  return <svg className="console-icon" viewBox="0 0 120 100" aria-hidden="true">{ICONS[id ?? 'none'] ?? disc(color, '#e3b53a')}</svg>
}
