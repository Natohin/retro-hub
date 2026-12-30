import { Copy, Cpu, FileSliders, Gamepad2, Globe, Pencil, Plus, RefreshCw, RotateCcw, Search, SlidersHorizontal, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { describeKey, isUsableShortcut } from '@shared/prefs'
import { describeValue, PAD_COMBOS, SOURCES, TUNING_GROUPS, VOLUME, type EmulatorTuning, type GameProfile, type GameTuning, type LaunchPrefs, type PadCombo, type RawLine, type TuningGroup, type TuningOption } from '@shared/tuning'
import { Confirm, Field, Modal } from '../components/Modal'
import { SectionBar } from '../components/Shelf'
import { Slider, TuningControl, TuningRow } from '../components/TuningField'
import { useStore } from '../store'

const GROUPS = Object.keys(TUNING_GROUPS) as TuningGroup[]
/** Une manette déjà connue de l'émulateur, pour y ajouter des boutons. */
const knownPad = (values: string[]): string | undefined => values.find((v) => /engine:sdl/.test(v) && /guid:/.test(v))

export function Tuning(): ReactNode {
  const { tuning: { tab, id }, openTuning, data, hasEmulator } = useStore()
  const games = data.games.filter((g) => hasEmulator(g))
  const emulator = data.emulators.find((e) => e.id === id) ?? data.emulators[0]
  const game = games.find((g) => g.id === id) ?? games[0]
  return (
    <>
      <div className="scopes">
        <div className="tabs" role="tablist" aria-label="Niveau de réglage">
          <button role="tab" aria-selected={tab === 'global'} onClick={() => openTuning('global')}><Globe size={16} />Tous les jeux</button>
          <button role="tab" aria-selected={tab === 'emulator'} disabled={!emulator} onClick={() => openTuning('emulator')}><Cpu size={16} />Un émulateur</button>
          <button role="tab" aria-selected={tab === 'game'} disabled={!game} onClick={() => openTuning('game')}><Gamepad2 size={16} />Un jeu</button>
        </div>
        {tab === 'emulator' && emulator && <select aria-label="Émulateur à régler" value={emulator.id} onChange={(e) => openTuning('emulator', Number(e.target.value))}>{data.emulators.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>}
        {tab === 'game' && game && <select aria-label="Jeu à régler" value={game.id} onChange={(e) => openTuning('game', Number(e.target.value))}>{games.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}</select>}
      </div>
      <p className="quiet order">Le réglage le plus précis l’emporte : profil, puis jeu, puis émulateur, puis tous les jeux.</p>
      {tab === 'global' && <Global />}
      {tab === 'emulator' && emulator && <EmulatorPage key={emulator.id} id={emulator.id} />}
      {tab === 'game' && game && <GamePage key={game.id} id={game.id} />}
    </>
  )
}

function Global(): ReactNode {
  const { data: { settings: { launch } }, call } = useStore()
  const [recording, setRecording] = useState(false)
  const [refused, setRefused] = useState(false)
  const set = (patch: Partial<LaunchPrefs>): void => void call('updateSettings', { launch: patch })
  const triple = (key: 'fullscreen' | 'vsync', title: string, hint: string): ReactNode => <label className="option"><span><b>{title}</b><span className="quiet">{hint}</span></span>
    <select value={String(launch[key])} onChange={(e) => set({ [key]: e.target.value === 'null' ? null : e.target.value === 'true' })}><option value="null">Selon l’émulateur</option><option value="true">Toujours</option><option value="false">Jamais</option></select></label>
  return (
    <>
      <section className="shelf">
        <SectionBar icon={<SlidersHorizontal size={18} />} title="Au lancement d’un jeu" />
        <label className="option"><span><b>Montrer le menu avant la partie</b><span className="quiet">Volume, affichage et profil du jeu. Entrée lance sans rien changer.</span></span><input type="checkbox" className="toggle" role="switch" checked={launch.ask} onChange={(e) => set({ ask: e.target.checked })} /></label>
        <TuningRow label="Volume de tous les jeux" hint="Chaque jeu peut garder le sien. Le volume de Windows ne change pas." note={launch.volume === null ? 'Chaque émulateur garde son propre volume' : undefined} changed={launch.volume !== null} resetLabel="Revenir au volume de chaque émulateur" onReset={() => set({ volume: null })}>
          <Slider label="Volume de tous les jeux" value={launch.volume ?? 100} min={0} max={100} unit=" %" onCommit={(volume) => set({ volume })} /></TuningRow>
        {triple('fullscreen', 'Plein écran', 'Pour les émulateurs qui le permettent.')}
        {triple('vsync', 'Synchronisation verticale', 'Évite les déchirures de l’image.')}
      </section>
      <section className="shelf">
        <SectionBar icon={<Gamepad2 size={18} />} title="Menu pendant la partie" />
        <div className="option"><span><b>Raccourci clavier</b><span className="quiet">{refused ? 'Utilisez Ctrl ou Alt avec une touche, ou une touche de fonction.' : 'Ouvre et ferme le menu par-dessus le jeu.'}</span></span>
          <button className={`button small key${recording ? ' is-recording' : ''}`} aria-label="Raccourci du menu de partie" onClick={() => setRecording(true)} onBlur={() => setRecording(false)} onKeyDown={(e) => {
            if (!recording) return
            e.preventDefault(); e.stopPropagation()
            if (e.key === 'Escape') return setRecording(false)
            const pressed = describeKey(e)
            if (!pressed) return
            setRecording(false); setRefused(!isUsableShortcut(pressed))
            if (isUsableShortcut(pressed)) set({ menuKey: pressed })
          }}>{recording ? 'Appuyez…' : launch.menuKey.replaceAll('+', ' + ').replace('Shift', 'Maj') || 'Aucun'}</button>
          <button className="button small" disabled={!launch.menuKey} onClick={() => set({ menuKey: '' })}>Enlever</button></div>
        <label className="option"><span><b>Boutons de manette</b><span className="quiet">À presser ensemble pendant la partie. Le jeu est figé tant que le menu est ouvert, car il lit aussi la manette.</span></span>
          <select value={launch.menuPad} onChange={(e) => set({ menuPad: e.target.value as PadCombo })}>{Object.entries(PAD_COMBOS).map(([id, { label }]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label className="option"><span><b>Toujours figer le jeu quand le menu est ouvert</b></span><input type="checkbox" className="toggle" role="switch" checked={launch.menuPauses} onChange={(e) => set({ menuPauses: e.target.checked })} /></label>
      </section>
    </>
  )
}

function GroupTabs({ groups, group, onChange, extra }: { groups: TuningGroup[]; group: string; onChange: (group: string) => void; extra?: [string, string] }): ReactNode {
  return <div className="tabs groups" role="tablist" aria-label="Catégorie">{[...groups.map((g): [string, string] => [g, TUNING_GROUPS[g]]), ...(extra ? [extra] : [])]
    .map(([id, label]) => <button key={id} role="tab" aria-selected={group === id} onClick={() => onChange(id)}>{label}</button>)}</div>
}
const groupsOf = (options: TuningOption[]): TuningGroup[] => GROUPS.filter((g) => g === 'audio' || options.some((o) => o.group === g))

function EmulatorPage({ id }: { id: number }): ReactNode {
  const { call, toast, data } = useStore()
  const [view, setView] = useState<EmulatorTuning | null>(null)
  const [group, setGroup] = useState<string>('graphics')
  const [resetting, setResetting] = useState(false)
  const load = useCallback(() => { void call('emulatorTuning', id).then((v) => { if (v) setView(v) }) }, [call, id])
  // L'émulateur a pu être ouvert, fermé ou réglé entre-temps.
  useEffect(() => { load(); window.addEventListener('focus', load); return () => window.removeEventListener('focus', load) }, [load, data.runningGameIds.length])
  if (!view) return <p className="quiet block">Lecture des réglages…</p>
  const groups = groupsOf(view.options)
  const current = groups.includes(group as TuningGroup) || (group === 'raw' && !view.problem) ? group : groups[0]!
  const set = async (option: string, value: string | null): Promise<void> => { const next = await call('setEmulatorTuning', id, option, value); if (next) setView(next); else load() }
  const pad = knownPad(Object.values(view.values))
  const edited = view.changed.length > 0 || view.volume !== null
  return (
    <>
      {view.problem && <div className="banner" role="status"><span>{view.problem}</span><button className="button small" onClick={load}><RefreshCw size={15} />Relire</button></div>}
      {view.busy && <div className="banner" role="status"><span>{view.name} est ouvert. Fermez-le pour changer ses réglages : il les remplacerait en se fermant.</span><button className="button small" onClick={load}><RefreshCw size={15} />Vérifier</button></div>}
      <section className="shelf">
        <SectionBar icon={<Cpu size={18} />} title={view.name}><button className="button small" disabled={!edited || view.busy} onClick={() => setResetting(true)}><RotateCcw size={15} />Annuler mes changements</button></SectionBar>
        <GroupTabs groups={groups} group={current} onChange={setGroup} {...(!view.problem && { extra: ['raw', 'Tout le fichier'] as [string, string] })} />
        {current === 'audio' && <TuningRow label="Volume" hint="Appliqué dès le lancement, sans toucher au volume de Windows." note={view.volume === null ? `Volume de l’émulateur${view.nativeVolume === null ? '' : ` : ${view.nativeVolume} %`}` : undefined} changed={view.volume !== null} resetLabel="Revenir au volume de l’émulateur" onReset={() => void set(VOLUME, null)}>
          <Slider label="Volume" value={view.volume ?? view.nativeVolume ?? 100} min={0} max={100} unit=" %" onCommit={(v) => void set(VOLUME, String(v))} /></TuningRow>}
        {current === 'raw' ? <RawFile id={id} busy={view.busy} files={view.files} />
          : view.options.filter((o) => o.group === current).map((o) => <TuningRow key={o.id} label={o.label} hint={o.hint} changed={view.changed.includes(o.id)} resetLabel="Remettre la valeur d’avant" onReset={() => void set(o.id, null)}>
            <TuningControl option={o} value={view.values[o.id]!} keyStyle={view.keyStyle} pad={pad} disabled={view.busy && o.file !== null} onChange={(v) => void set(o.id, v)} /></TuningRow>)}
        {view.notes.map((note) => <p key={note} className="quiet block">{note}</p>)}
      </section>
      {resetting && <Confirm title={`Annuler les changements de ${view.name} ?`} action="Annuler les changements" text="Chaque réglage changé ici reprend la valeur qu’il avait avant. Les profils de vos jeux ne changent pas." onClose={() => setResetting(false)}
        onConfirm={async () => { const next = await call('resetEmulatorTuning', id); if (next) { setView(next); toast({ kind: 'info', text: 'Réglages d’avant remis.' }) } }} />}
    </>
  )
}

const SHOWN = 150
function RawFile({ id, busy, files }: { id: number; busy: boolean; files: string[] }): ReactNode {
  const { call } = useStore()
  const [lines, setLines] = useState<RawLine[] | null>(null)
  const [query, setQuery] = useState('')
  useEffect(() => { void call('emulatorRaw', id).then((l) => setLines(l ?? [])) }, [call, id])
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const found = (lines ?? []).filter((l) => { const text = `${l.section} ${l.key} ${l.value}`.toLowerCase(); return words.every((w) => text.includes(w)) })
  const save = async (line: RawLine, value: string | null): Promise<void> => { const next = await call('setEmulatorRaw', id, line.file, line.section, line.key, value); if (next) setLines(next) }
  return (
    <>
      <p className="quiet block"><FileSliders size={15} className="inline-icon" />Tous les réglages natifs, tels que l’émulateur les écrit. RETRO HUB ne peut pas vérifier ces valeurs : changez-en une seule à la fois. Comptes et identifiants sont cachés.{files.map((f) => <span key={f} className="mono path"><br />{f}</span>)}</p>
      <label className="search raw-search"><Search size={16} /><input type="search" placeholder="Chercher un réglage" aria-label="Chercher un réglage" value={query} onChange={(e) => setQuery(e.target.value)} /><span className="count">{found.length}</span></label>
      <ul className="lines raw">{found.slice(0, SHOWN).map((l) => <li key={`${l.file}/${l.section}/${l.key}`}><div className="grow"><b className="mono">{l.key}</b><span className="quiet">{l.section}</span></div>
        <input key={l.value} className="mono" aria-label={l.key} defaultValue={l.value} disabled={busy} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} onBlur={(e) => { if (e.target.value !== l.value) void save(l, e.target.value) }} />
        <button className="icon-button" style={{ visibility: l.changed ? 'visible' : 'hidden' }} disabled={busy} aria-label={`${l.key} : remettre la valeur d’avant`} title="Remettre la valeur d’avant" onClick={() => void save(l, null)}><RotateCcw size={15} /></button></li>)}</ul>
      {found.length > SHOWN && <p className="quiet block">Précisez la recherche pour voir les {found.length - SHOWN} autres.</p>}
    </>
  )
}

function GamePage({ id }: { id: number }): ReactNode {
  const { call, data, openTuning } = useStore()
  const [view, setView] = useState<GameTuning | null>(null)
  const [group, setGroup] = useState<string>('graphics')
  /** Où vont les changements : le profil choisi, ou le jeu entier. */
  const [whole, setWhole] = useState(false)
  const [naming, setNaming] = useState<{ profile: GameProfile | null; from: number | null; name: string } | null>(null)
  const [deleting, setDeleting] = useState<GameProfile | null>(null)
  const show = (next: GameTuning | undefined): GameTuning | undefined => { if (next) setView(next); return next }
  useEffect(() => {
    const load = (): void => { void call('gameTuning', id).then(show) }
    load(); window.addEventListener('focus', load)
    return () => window.removeEventListener('focus', load)
  }, [call, id, data.runningGameIds.length])
  if (!view) return <p className="quiet block">Lecture des réglages…</p>
  const active = view.profiles.find((p) => p.id === view.activeId)!
  const layer = whole ? 'game' : active.id
  const own = whole ? view.game : active.values
  const groups = groupsOf(view.options)
  const current = groups.includes(group as TuningGroup) ? group : groups[0]!
  const set = (option: string, value: string | null): void => void call('setGameTuning', id, layer, option, value).then(show)
  const pad = knownPad(Object.values(view.resolved).map((r) => r.value))
  /** Au niveau du jeu, un profil qui règle la même option la remplace : on le dit. */
  const note = (source: keyof typeof SOURCES): string => (whole && source === 'profile' ? `Remplacé par le profil « ${active.name} »` : source === 'profile' ? 'Réglé par ce profil' : SOURCES[source])
  const shown = (o: TuningOption): string => own[o.id] ?? view.resolved[o.id]!.value
  const save = async (): Promise<void> => {
    if (!naming) return
    const { profile, from, name } = naming
    if (show(await (profile ? call('renameGameProfile', id, profile.id, name) : call('createGameProfile', id, name, from)))) setNaming(null)
  }
  return (
    <>
      {view.running && <div className="banner" role="status"><span>{view.pending.length ? `${view.pending.length} réglage(s) en attente : ${view.pending.map((p) => view.options.find((o) => o.id === p)?.label).join(', ')}. Ils s’appliqueront au prochain lancement.` : 'Partie en cours. Ce que vous changez ici s’appliquera au prochain lancement.'}</span></div>}
      <section className="shelf">
        <SectionBar icon={<Gamepad2 size={18} />} title={view.title}><button className="button small" onClick={() => openTuning('emulator', view.emulatorId)}><Cpu size={15} />Réglages de {view.emulatorName}</button></SectionBar>
        {view.problem && <p className="quiet block">{view.problem}</p>}
        <ul className="profiles" aria-label="Profils">{view.profiles.map((p) => <li key={p.id} className={p.id === active.id ? 'is-active' : ''}>
          <button className="grow" aria-pressed={p.id === active.id} onClick={() => { setWhole(false); void call('selectGameProfile', id, p.id).then(show) }}><b>{p.name}</b><span>{p.id === active.id ? 'Utilisé au lancement' : 'Choisir'}{Object.keys(p.values).length ? `, ${Object.keys(p.values).length} réglage(s)` : ', aucun réglage propre'}</span></button></li>)}
        <li><button className="grow" onClick={() => setNaming({ profile: null, from: null, name: '' })}><b><Plus size={15} className="inline-icon" />Nouveau profil</b><span>Vide, à remplir</span></button></li></ul>
        <div className="mod-status"><div className="segments" role="radiogroup" aria-label="Où enregistrer"><button role="radio" aria-checked={!whole} onClick={() => setWhole(false)}>Profil « {active.name} »</button><button role="radio" aria-checked={whole} onClick={() => setWhole(true)}>Tous les profils du jeu</button></div><span className="grow" />
          {whole ? <button className="button small" disabled={!Object.keys(view.game).length} onClick={() => void call('resetGameTuning', id).then(show)}><RotateCcw size={15} />Tout enlever</button> : <>
            <button className="button small" onClick={() => setNaming({ profile: null, from: active.id, name: `${active.name} (copie)` })}><Copy size={15} />Dupliquer</button>
            <button className="button small" onClick={() => setNaming({ profile: active, from: null, name: active.name })}><Pencil size={15} />Renommer</button>
            <button className="button small" onClick={() => void call('resetGameProfile', id, active.id).then(show)}><RotateCcw size={15} />Réinitialiser</button>
            <button className="icon-button" disabled={view.profiles.length < 2} aria-label={`Supprimer ${active.name}`} title="Supprimer" onClick={() => setDeleting(active)}><Trash2 size={16} /></button></>}</div>
        <GroupTabs groups={groups} group={current} onChange={setGroup} />
        {current === 'audio' && <TuningRow label="Volume" hint="Propre à ce jeu, appliqué dès le lancement." note={note(view.volume.source)} changed={own[VOLUME] !== undefined} resetLabel="Reprendre le volume habituel" onReset={() => set(VOLUME, null)}>
          <Slider label="Volume" value={Number(own[VOLUME] ?? view.volume.value)} min={0} max={100} unit=" %" onCommit={(v) => set(VOLUME, String(v))} /></TuningRow>}
        {view.options.filter((o) => o.group === current).map((o) => <TuningRow key={o.id} label={o.label} hint={o.hint} note={note(view.resolved[o.id]!.source)} changed={own[o.id] !== undefined} resetLabel="Reprendre la valeur habituelle" onReset={() => set(o.id, null)}>
          <TuningControl option={o} value={shown(o)} keyStyle={view.keyStyle} pad={pad} onChange={(v) => set(o.id, v)} /></TuningRow>)}
      </section>
      {naming && <Modal narrow title={naming.profile ? 'Renommer le profil' : naming.from === null ? 'Nouveau profil' : 'Dupliquer le profil'} onClose={() => setNaming(null)} footer={<><button className="button" onClick={() => setNaming(null)}>Annuler</button><button className="button primary" disabled={!naming.name.trim()} onClick={() => void save()}>Enregistrer</button></>}>
        <form className="form" onSubmit={(e) => { e.preventDefault(); if (naming.name.trim()) void save() }}><Field label="Nom du profil"><input autoFocus maxLength={40} value={naming.name} onChange={(e) => setNaming({ ...naming, name: e.target.value })} /></Field></form></Modal>}
      {deleting && <Confirm title={`Supprimer « ${deleting.name} » ?`} action="Supprimer" onClose={() => setDeleting(null)} onConfirm={() => void call('deleteGameProfile', id, deleting.id).then(show)}
        text={Object.keys(deleting.values).length ? `Ses ${Object.keys(deleting.values).length} réglage(s) seront effacés : ${Object.entries(deleting.values).slice(0, 4).map(([k, v]) => { const o = view.options.find((x) => x.id === k); return o ? `${o.label} : ${describeValue(o, v)}` : `Volume : ${v} %` }).join(', ')}.` : 'Ce profil ne contient aucun réglage.'} />}
    </>
  )
}
