import { Gamepad2 } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Platform } from '@shared/types'
import { useStore } from '../store'
import { ConsoleIcon } from '../components/ConsoleIcon'
import { SectionBar } from '../components/Shelf'

export function ConsoleTile({ platform, status }: { platform: Platform; status?: boolean }): ReactNode {
  const { data, go } = useStore()
  const count = data.games.filter((g) => g.platformId === platform.id).length
  const emulator = data.emulators.find((e) => e.platforms.some((p) => p.platformId === platform.id && p.isDefault))
  const state = !emulator ? 'Aucun émulateur' : emulator.exeExists ? emulator.name : `${emulator.name} introuvable`
  return (
    <button className="tile" onClick={() => go('library', { platform: platform.id })} title={`${platform.name} : ${state}`}>
      <span className="tile-name">{platform.name}</span>
      <span className="tile-art"><ConsoleIcon id={platform.id} color={platform.color} /><span className="chip count-chip">{count}</span></span>
      {status && <span className={`tile-state${emulator?.exeExists ? ' ready' : ''}`}>{state}</span>}
    </button>
  )
}

export function Consoles(): ReactNode {
  const { data, go } = useStore()
  const unsorted = data.games.filter((g) => g.platformId === null).length
  const makers = [...new Set(data.platforms.map((p) => p.maker))]
  return (
    <>
      {unsorted > 0 && <div className="banner"><p>{unsorted} jeu(x) sans console reconnue.</p><button className="button small" onClick={() => go('library', { platform: 'none' })}>Les classer</button></div>}
      {makers.map((maker) => <section key={maker} className="shelf">
        <SectionBar icon={<Gamepad2 size={19} />} title={maker} />
        <div className="grid">{data.platforms.filter((p) => p.maker === maker).map((p) => <ConsoleTile key={p.id} platform={p} status />)}</div>
      </section>)}
    </>
  )
}
