import { Bluetooth, Cable, CircleAlert, CircleCheck, CircleDashed, Copy, Crosshair, Download, Gamepad2, ListChecks, Pencil, Plus, RotateCcw, SlidersHorizontal, Trash2, Upload, Vibrate, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  choiceKey, consoleScope, FAMILY_NAMES, familyOf, fitsTarget, inputLabel, mostFor, padDefaults, padKey, pressed, targetById,
  type Invert, type PadChoice, type PadControl, type PadData, type PadFamily, type PadInfo, type PadLayout, type PadPrefs, type PadState, type PadStatus, type PadsView, type PadTarget, type PointerSource
} from '@shared/pads'
import { Confirm, Field, Modal } from '../components/Modal'
import { InputTag, keepStates, liveState, PadPicture, pushState, RawPicture, watchStates } from '../components/PadLive'
import { SectionBar } from '../components/Shelf'
import { Slider } from '../components/TuningField'
import { useStore } from '../store'

/** Manette montrée : branchée (info) ou seulement déjà vue. */
interface Shown { key: string; name: string; family: PadFamily; known: boolean; info: PadInfo | null }

export function Pads(): ReactNode {
  const { call, data } = useStore()
  const [view, setView] = useState<PadsView | null>(null)
  const [pads, setPads] = useState<PadInfo[] | null>(null)
  const [problem, setProblem] = useState('')
  const [chosen, setChosen] = useState<string | null>(null)
  const load = useCallback(async () => { const next = await call('pads'); if (next) setView(next) }, [call])
  useEffect(() => { void load() }, [load, data])
  useEffect(() => {
    const stop = window.retrohub.onPads((news) => {
      if ('state' in news) return pushState(news.state)
      if ('problem' in news) return setProblem(news.problem)
      setProblem(''); setPads(news.pads); keepStates(news.pads.map((p) => p.id)); void load()
    })
    void call('followPads', true)
    return () => { stop(); void call('followPads', false) }
  }, [call, load])
  if (!view) return null

  const connected: Shown[] = (pads ?? []).map((p) => ({ key: padKey(p), name: p.name || FAMILY_NAMES[familyOf(p)], family: familyOf(p), known: p.known, info: p }))
  const shown = [...connected, ...view.seen.filter((s) => !connected.some((p) => p.key === s.key)).map((s) => ({ ...s, info: null }))]
  const idOf = (p: Shown): string => (p.info ? `${p.key}#${p.info.id}` : p.key)
  const pad = shown.find((p) => idOf(p) === chosen) ?? shown.find((p) => p.key === chosen?.split('#')[0]) ?? shown[0]
  return (
    <>
      {problem && <p className="warning" role="alert">{problem}</p>}
      <section className="shelf">
        <SectionBar icon={<Gamepad2 size={18} />} title="Manettes" />
        {!pads && !problem && <p className="empty-line quiet">Recherche des manettes…</p>}
        {pads && !shown.length && <p className="empty-line quiet">Aucune manette. Branchez-la en USB, ou associez-la dans les réglages Bluetooth de Windows : elle apparaîtra ici toute seule.</p>}
        <ul className="pad-list" aria-label="Manettes">{shown.map((p) => <li key={idOf(p)}><button aria-pressed={p === pad} onClick={() => setChosen(idOf(p))}>
          <Gamepad2 size={26} /><span className="grow"><b>{p.name}</b><span className="quiet">{FAMILY_NAMES[p.family]}</span></span>
          <span className={`pad-state${p.info ? ' is-on' : ''}`}>{p.info ? <>{p.info.wireless ? <Bluetooth size={13} /> : <Cable size={13} />}Connectée</> : 'Débranchée'}</span></button></li>)}</ul>
      </section>
      {pad && <PadPage key={pad.key} pad={pad} view={view} reload={load} />}
      <Preferences view={view} shown={shown} />
    </>
  )
}

function PadPage({ pad, view, reload }: { pad: Shown; view: PadsView; reload: () => Promise<void> }): ReactNode {
  const { call } = useStore()
  const { info } = pad
  const usable = [...new Set(view.emulators.flatMap((e) => e.targets))].map((id) => targetById(id)!)
  const [targetId, setTarget] = useState<string | null>(null)
  const target = usable.find((t) => t.id === targetId) ?? usable[0]
  const names = (t: PadTarget): string => view.emulators.filter((e) => e.targets.includes(t.id)).map((e) => e.name).join(', ')
  const others = view.emulators.filter((e) => !e.targets.length)
  const [learning, setLearning] = useState(false)
  const layout = view.layouts[pad.key] ?? null
  return (
    <>
      <section className="shelf">
        <SectionBar icon={<Vibrate size={18} />} title="Essai en direct">
          {layout && <button className="button small" onClick={() => void call('setPadLayout', pad.key, null).then(reload)}><RotateCcw size={15} />Place d’origine</button>}
          {info && <button className="button small" onClick={() => setLearning(true)}><Crosshair size={15} />{layout ? 'Refaire la place des boutons' : 'Indiquer la place des boutons'}</button>}
          {info ? <button className="button small" disabled={!view.prefs.rumble} title={view.prefs.rumble ? undefined : 'La vibration est coupée dans les préférences, plus bas.'} onClick={() => void call('rumblePad', info.id)}><Vibrate size={15} />Faire vibrer</button>
            : <button className="button small" onClick={() => void call('forgetPad', pad.key).then(reload)}><Trash2 size={15} />Oublier cette manette</button>}
        </SectionBar>
        {info ? <div className="pad-test">{info.known ? <PadPicture pad={info} family={pad.family} /> : <RawPicture pad={info} />}
          <dl><dt>Type</dt><dd>{FAMILY_NAMES[pad.family]}</dd><dt>Liaison</dt><dd>{info.wireless ? 'Sans fil' : 'Câble'}</dd>{info.battery >= 0 && <><dt>Batterie</dt><dd>{info.battery} %</dd></>}<dt>Détecteur de mouvement</dt><dd>{info.motion ? 'Oui' : 'Non'}</dd><dt>Modèle</dt><dd>{pad.key}</dd></dl></div>
          : <p className="empty-line quiet">Branchez cette manette pour l’essayer. Ses profils restent modifiables.</p>}
        {info && !info.known && !layout && <p className="empty-line quiet">Windows ne sait pas où sont les boutons de cette manette. Indiquez leur place une seule fois : elle servira ensuite sur toutes les consoles.</p>}
        {layout && <p className="empty-line quiet">Vous avez indiqué la place des boutons de cette manette. Toutes les consoles la suivent, sauf là où vous avez choisi un profil.</p>}
        {learning && info && <Learn pad={pad} onClose={() => setLearning(false)} onDone={(found) => { setLearning(false); void call('setPadLayout', pad.key, found).then(reload) }} />}
      </section>
      <section className="shelf">
        <SectionBar icon={<SlidersHorizontal size={18} />} title="Commandes dans les jeux">
          {target && <select aria-label="Manette émulée" value={target.id} onChange={(e) => setTarget(e.target.value)}>{usable.map((t) => <option key={t.id} value={t.id}>{t.name} ({names(t)})</option>)}</select>}
        </SectionBar>
        {target && info && <Chain pad={pad} target={target} view={view} />}
        {target ? <Mapping key={target.id} pad={pad} target={target} view={view} reload={reload} /> : <p className="empty-line quiet">Aucun émulateur dont RETRO HUB sait régler les manettes. Ajoutez-en un dans la page Émulateurs.</p>}
        {([[true, 'reconnaissent eux-mêmes les manettes courantes. RETRO HUB n’y change rien.'], [false, 'ne peuvent pas être réglés par RETRO HUB : leurs manettes se choisissent dans l’émulateur.']] as const).map(([self, text]) => { const those = others.filter((e) => e.self === self); return those.length > 0 && <p key={text} className="empty-line quiet">{those.map((e) => e.name).join(', ')} : ces émulateurs {text}</p> })}
      </section>
    </>
  )
}

const lower = (label: string): string => label[0]!.toLowerCase() + label.slice(1)
const SOURCES: Record<PointerSource, string> = { stick: 'Au joystick', mouse: 'À la souris', gyro: 'En bougeant la manette' }

type Light = 'yes' | 'no' | 'wait'
const LIGHTS = { yes: CircleCheck, no: CircleAlert, wait: CircleDashed }
const WORDS: Record<Light, string> = { yes: 'Oui', no: 'Non', wait: 'Pas encore' }

/** Du câble au jeu : cinq étapes, pour voir tout de suite laquelle bloque. */
function Chain({ pad, target, view }: { pad: Shown; target: PadTarget; view: PadsView }): ReactNode {
  const { call, data } = useStore()
  const [list, setList] = useState<PadStatus[] | null>(null)
  const [at, setAt] = useState<number | null>(null)
  const load = useCallback(async () => { const next = await call('padStatus', pad.key, target.id); if (next) setList(next) }, [call, pad.key, target.id])
  useEffect(() => { void load() }, [load, view, data])
  const status = list?.find((s) => s.emulatorId === at) ?? list?.find((s) => view.emulators.find((e) => e.id === s.emulatorId)?.targets.includes(target.id)) ?? list?.[0]
  if (!status) return null
  const { check } = status, ready = pad.known || !!view.layouts[pad.key], loaded = status.using === 'profile' || status.using === 'default' || status.using === 'emulator'
  const steps: [string, Light, string][] = [
    ['Détectée par Windows', 'yes', 'Branchée et lue en ce moment.'],
    ['Reconnue par RETRO HUB', ready ? 'yes' : 'no', ready ? (view.layouts[pad.key] ? 'Place des boutons indiquée par vous.' : `${FAMILY_NAMES[pad.family]}, place des boutons connue.`) : 'Place des boutons inconnue : utilisez « Indiquer la place des boutons ».'],
    ['Configuration prête', loaded ? 'yes' : 'no', status.using === 'profile' ? `Profil « ${status.profileName} ».` : status.note],
    ['Reliée à l’émulateur', !check ? 'wait' : check.state === 'written' || check.state === 'kept' ? 'yes' : 'no', !check ? `Lancez un jeu avec ${status.name} : l’écriture sera vérifiée à ce moment-là.` : check.state === 'written' ? `${check.lines} réglages écrits puis relus au lancement de « ${check.game} ».` : check.state === 'kept' ? `« ${check.game} » a été lancé avec les réglages de ${status.name}.` : check.problem],
    ['Commandes reçues par le jeu', check?.answer ?? 'wait', !check ? 'À vérifier dans un jeu.' : check.answer === 'yes' ? 'Vous l’avez confirmé dans un jeu.' : check.answer === 'no' ? `Le jeu ne réagit pas. ${status.using === 'emulator' ? 'Choisissez « Correspondance de RETRO HUB » ou un profil ci-dessous à la place des réglages de l’émulateur.' : `Fermez ${status.name}, puis relancez le jeu avec la manette déjà branchée.`}` : `Seul le jeu le montre : a-t-il réagi quand vous avez joué à « ${check.game} » ?`]
  ]
  const stuck = steps.findIndex(([, light]) => light === 'no')
  return <div className="pad-chain"><div className="option"><span><b><ListChecks size={16} /> De la manette au jeu</b><span className="quiet">{stuck >= 0 ? `Bloqué à l’étape ${stuck + 1} : ${lower(steps[stuck]![0])}.` : steps[4]![1] === 'yes' ? 'Tout fonctionne.' : 'Aucun blocage connu.'}</span></span>
    {list!.length > 1 && <select aria-label="Émulateur vérifié" value={status.emulatorId} onChange={(e) => setAt(Number(e.target.value))}>{list!.map((s) => <option key={s.emulatorId} value={s.emulatorId}>{s.name}</option>)}</select>}</div>
    <ol aria-label="Étapes de la manette">{steps.map(([title, light, text], i) => { const Icon = LIGHTS[light]; return <li key={title} className={`is-${light}`} data-light={light}><Icon size={19} aria-label={WORDS[light]} /><span><b>{title}</b><span className="quiet">{text}</span></span>
      {i === 4 && check && (check.state === 'written' || check.state === 'kept') && <span className="answers">{(['yes', 'no'] as const).map((a) => <button key={a} className="button small" aria-pressed={check.answer === a} onClick={() => void call('answerPadCheck', status.emulatorId, pad.key, check.answer === a ? null : a).then(load)}>{a === 'yes' ? 'Oui, il réagit' : 'Non'}</button>)}</span>}</li> })}</ol></div>
}

const PLACES: [string, string][] = [
  ['south', 'le bouton du bas, parmi les quatre de droite'], ['east', 'le bouton de droite, parmi les quatre'], ['west', 'le bouton de gauche, parmi les quatre'], ['north', 'le bouton du haut, parmi les quatre'],
  ['up', 'la croix, vers le haut'], ['down', 'la croix, vers le bas'], ['left', 'la croix, vers la gauche'], ['right', 'la croix, vers la droite'],
  ['lb', 'le bouton du dessus à gauche (L1)'], ['rb', 'le bouton du dessus à droite (R1)'], ['lt', 'la gâchette gauche (L2)'], ['rt', 'la gâchette droite (R2)'], ['back', 'Select'], ['start', 'Start'], ['l3', 'le joystick gauche, en l’enfonçant'], ['r3', 'le joystick droit, en l’enfonçant'],
  ['ls+x', 'le joystick gauche, à fond vers la droite'], ['ls+y', 'le joystick gauche, à fond vers le bas'], ['rs+x', 'le joystick droit, à fond vers la droite'], ['rs+y', 'le joystick droit, à fond vers le bas']
]
/** Apprend la place des boutons d'une manette, une fois pour toutes les consoles. */
function Learn({ pad, onClose, onDone }: { pad: Shown; onClose: () => void; onDone: (layout: PadLayout) => void }): ReactNode {
  const id = pad.info!.id
  const [step, setStep] = useState(0)
  const found = useRef<Record<string, string>>({})
  const [place, text] = PLACES[step] ?? ['', '']
  const finish = useCallback((): void => {
    const layout: PadLayout = { binds: {}, sticks: {}, invert: {} }
    for (const [name] of PLACES) if (!name.includes('+') && found.current[name]) layout.binds[name] = found.current[name]!
    for (const side of ['ls', 'rs'] as const) {
      const x = /^a(\d+)([+-])$/.exec(found.current[`${side}+x`] ?? ''), y = /^a(\d+)([+-])$/.exec(found.current[`${side}+y`] ?? '')
      if (x && y && x[1] !== y[1]) { layout.sticks[side] = `p${x[1]}.${y[1]}`; const flip = `${x[2] === '-' ? 'x' : ''}${y[2] === '-' ? 'y' : ''}` as Invert; if (flip) layout.invert[side] = flip }
    }
    onDone(layout)
  }, [onDone])
  const next = useRef<(input: string | null) => void>(() => {})
  next.current = (input) => { if (input) found.current[place] = input; else delete found.current[place]; if (step + 1 < PLACES.length) setStep(step + 1); else finish() }
  useEffect(() => {
    // Toujours lue en numéros bruts : c'est justement la place des boutons qui est en cause.
    const first = liveState(id); let rest = new Set(first ? pressed(first, false) : []), done = false
    return watchStates(() => {
      const state = liveState(id)
      if (!state || done) return
      const now = pressed(state, false); rest = new Set([...rest].filter((input) => now.includes(input)))
      const fresh = now.filter((input) => !rest.has(input)), input = place.includes('+') ? fresh.find((i) => i.startsWith('a')) : fresh.find((i) => !i.startsWith('a')) ?? fresh[0]
      if (input) { done = true; next.current(input) }
    })
  }, [id, place])
  return <Modal narrow title="Place des boutons" onClose={onClose} footer={<><button className="button" onClick={onClose}>Annuler</button><button className="button" disabled={!step} onClick={() => setStep(step - 1)}>Revenir</button><button className="button" onClick={() => next.current(null)}>Ma manette ne l’a pas</button></>}>
    <p className="quiet">Étape {step + 1} sur {PLACES.length}. Relâchez tout entre deux étapes.</p><p className="learn" aria-live="polite">Actionnez <b>{text}</b>.</p><progress max={PLACES.length} value={step} /></Modal>
}

function Mapping({ pad, target, view, reload }: { pad: Shown; target: PadTarget; view: PadsView; reload: () => Promise<void> }): ReactNode {
  const { call, toast } = useStore()
  const [naming, setNaming] = useState<{ id: number | null; name: string; data: PadData } | null>(null)
  const [deleting, setDeleting] = useState(false)
  const mine = view.profiles.filter((p) => fitsTarget(p, target) && p.family === pad.family)
  const layout = view.layouts[pad.key] ?? null, proposed = (): PadData => padDefaults(target, pad.family, pad.known, layout)
  // Le choix fait pour cet émulateur passe avant celui de la console.
  const usable = (saved: PadChoice | undefined): PadChoice | null => (saved === undefined || (typeof saved === 'number' && !mine.some((p) => p.id === saved)) ? null : saved)
  const own = usable(view.choices[choiceKey(target.id, pad.key)]), common = usable(view.choices[choiceKey(consoleScope(target), pad.key)])
  const makers = view.emulators.filter((e) => e.targets.some((t) => fitsTarget({ target: t }, target))), alone = makers.every((e) => e.targets.includes(target.id))
  const [narrow, setNarrow] = useState(own !== null && common !== own)
  const wide = !narrow
  const choice: PadChoice = (wide ? null : own) ?? common ?? own ?? 'auto'
  const profile = mine.find((p) => p.id === choice) ?? null
  // Copie tenue à jour tout de suite : deux réglages rapides ne doivent pas s'effacer l'un l'autre.
  const [data, setData] = useState<PadData>(() => profile?.data ?? proposed())
  const pending = useRef(0)
  const source = JSON.stringify([profile?.data ?? null, layout])
  useEffect(() => { if (!pending.current) setData(profile?.data ?? proposed()) }, [source, profile?.id, target, pad.family, pad.known])
  const latest = useRef(data)
  latest.current = data

  const choose = async (next: PadChoice): Promise<void> => {
    // Un choix pour toute la console remplace celui de l'émulateur affiché, sinon il resterait sans effet.
    if (wide && own !== null) await call('setPadChoice', target.id, pad.key, 'auto', false)
    await call('setPadChoice', target.id, pad.key, next, wide); await reload()
  }
  const change = (patch: Partial<PadData>): void => {
    if (!profile) return
    const next = { ...latest.current, ...patch }
    latest.current = next; setData(next); pending.current++
    void call('savePadProfile', profile.id, { target: profile.target, family: pad.family, name: profile.name, data: next }, pad.key).then(async () => { pending.current--; await reload() })
  }
  const freeName = (base: string): string => { let name = base; for (let n = 2; mine.some((p) => p.name.toLowerCase() === name.toLowerCase()); n++) name = `${base} ${n}`; return name }
  const editable = profile !== null
  const groups = [...new Set(target.controls.map((c) => c.group))]
  const sticks = target.controls.filter((c) => c.kind === 'stick' && !(c.id === 'pointer' && data.pointer !== 'stick'))
  return (
    <>
      <div className="option"><span><b>Configuration pour cette manette</b><span className="quiet">{choice === 'auto' ? 'Garde les réglages de l’émulateur s’il connaît déjà la manette ; sinon, emploie la correspondance ci-dessous.' : choice === 'emulator' ? 'RETRO HUB ne touche pas à la manette dans cet émulateur.' : 'Ce profil est appliqué à chaque lancement, puis l’émulateur retrouve ses réglages.'}</span></span>
        <select aria-label="Configuration" value={String(choice)} onChange={(e) => void choose(e.target.value === 'auto' || e.target.value === 'emulator' ? e.target.value : Number(e.target.value))}>
          <option value="auto">{!wide && common !== null ? 'Comme pour la console' : 'Automatique'}</option><option value="emulator">Celle de l’émulateur</option>{mine.length > 0 && <optgroup label="Mes profils">{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>}</select></div>
      {!alone && <label className="option"><span><b>S’applique à</b><span className="quiet">Un choix fait pour un jeu, dans son menu de lancement, passe toujours avant.</span></span>
        <select aria-label="S’applique à" value={wide ? 'wide' : 'own'} onChange={(e) => setNarrow(e.target.value === 'own')}><option value="wide">Tous les émulateurs de cette console</option><option value="own">{view.emulators.filter((e) => e.targets.includes(target.id)).map((e) => e.name).join(', ')} seulement</option></select></label>}
      <div className="pad-tools">
        <button className="button small" onClick={() => setNaming({ id: null, name: freeName('Mon profil'), data: proposed() })}><Plus size={15} />Nouveau profil</button>
        {profile && <><button className="button small" onClick={() => setNaming({ id: profile.id, name: profile.name, data })}><Pencil size={15} />Renommer</button>
          <button className="button small" onClick={() => setNaming({ id: null, name: freeName(`${profile.name} (copie)`), data })}><Copy size={15} />Dupliquer</button>
          <button className="button small" onClick={() => change(proposed())}><RotateCcw size={15} />Réinitialiser</button>
          <button className="button small" onClick={() => setDeleting(true)}><Trash2 size={15} />Supprimer</button></>}
        <span className="push" />
        {profile && <button className="button small" onClick={() => void call('exportPadProfiles', [profile.id]).then((path) => { if (path) toast({ kind: 'info', text: 'Profil exporté.' }) })}><Upload size={15} />Exporter</button>}
        <button className="button small" onClick={() => void call('importPadProfiles').then((n) => { if (typeof n === 'number') { toast({ kind: 'info', text: n ? `${n} profil(s) importé(s).` : 'Ces profils sont déjà là.' }); void reload() } })}><Download size={15} />Importer</button>
      </div>
      {target.note && <p className="empty-line quiet">{target.note}</p>}
      {choice !== 'emulator' && <>
        {!editable && <p className="empty-line quiet">{pad.known || layout ? 'Correspondance proposée. Créez un profil pour la modifier.' : 'Aucune correspondance connue : créez un profil.'}</p>}
        <div className="pad-groups">{groups.map((group) => <section key={group} aria-label={group}><h3 className="subhead">{group}</h3><ul>{target.controls.filter((c) => c.group === group).map((c) => c.id === 'pointer' && data.pointer !== 'stick' ? null
          : <Row key={c.id} control={c} pad={pad} target={target} binds={data.binds[c.id] ?? []} editable={editable} onChange={(list, invert) => change({ binds: { ...latest.current.binds, [c.id]: list }, ...(invert !== undefined && { invert: { ...latest.current.invert, [c.id]: invert } }) })} />)}</ul></section>)}</div>
        {target.pointer && <div className="option"><span><b>Viser avec la Wiimote</b><span className="quiet">{data.pointer === 'gyro' && pad.info && !pad.info.motion ? 'Cette manette n’a pas de détecteur de mouvement.' : 'Comment le curseur de la Wii se déplace.'}</span></span>
          <select aria-label="Viser avec la Wiimote" disabled={!editable} value={data.pointer} onChange={(e) => change({ pointer: e.target.value as PointerSource })}>{Object.entries(SOURCES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></div>}
        {target.pointer && data.pointer === 'stick' && <div className="option"><b>Vitesse du pointeur</b><Slider label="Vitesse du pointeur" value={data.speed} min={20} max={300} step={10} unit=" %" disabled={!editable} onCommit={(speed) => change({ speed })} /></div>}
        {target.controls.some((c) => c.id === 'stylus') && <div className="option"><span><b>Vitesse du stylet</b><span className="quiet">Le joystick déplace la souris dans la fenêtre du jeu, sur l’écran tactile ; le bouton touche l’écran.</span></span><Slider label="Vitesse du stylet" value={data.speed} min={20} max={300} step={10} unit=" %" disabled={!editable} onCommit={(speed) => change({ speed })} /></div>}
        {target.dead && sticks.filter((c) => !c.own).slice(0, target.dead === 'one' ? 1 : undefined).map((c) => <div key={c.id} className="option"><span><b>Zone morte{target.dead === 'one' ? ' des joysticks' : ` : ${lower(c.label)}`}</b></span><Slider label={`Zone morte ${c.label}`} value={data.dead[c.id] ?? target.deadDefault} min={0} max={50} unit=" %" disabled={!editable} onCommit={(v) => change({ dead: { ...latest.current.dead, [c.id]: v } })} /></div>)}
        {sticks.filter((c) => target.invert || c.own).map((c) => { const at = data.invert[c.id] ?? ''; const flip = (axis: 'x' | 'y'): void => change({ invert: { ...latest.current.invert, [c.id]: (['x', 'y'] as const).filter((a) => (a === axis) !== at.includes(a)).join('') as Invert } })
          return <div key={c.id} className="option"><b>Inverser : {lower(c.label)}</b>{(['x', 'y'] as const).map((axis) => <label key={axis} className="check"><input type="checkbox" aria-label={`Inverser ${c.label} ${axis === 'x' ? 'horizontal' : 'vertical'}`} disabled={!editable} checked={at.includes(axis)} onChange={() => flip(axis)} />{axis === 'x' ? 'Gauche / droite' : 'Haut / bas'}</label>)}</div> })}
      </>}
      {naming && <NameDialog naming={naming} onClose={() => setNaming(null)} onSave={async (name) => {
        const id = await call('savePadProfile', naming.id, { target: naming.id === null ? target.id : profile!.target, family: pad.family, name, data: naming.data }, null)
        if (id !== undefined) { if (naming.id === null) await choose(id); setNaming(null); await reload() }
      }} />}
      {deleting && profile && <Confirm title="Supprimer le profil" text={`« ${profile.name} » sera supprimé. Les jeux qui l’emploient reviendront au choix automatique.`} action="Supprimer" onConfirm={() => void call('deletePadProfile', profile.id).then(reload)} onClose={() => setDeleting(false)} />}
    </>
  )
}

function NameDialog({ naming, onClose, onSave }: { naming: { id: number | null; name: string }; onClose: () => void; onSave: (name: string) => Promise<void> }): ReactNode {
  const [name, setName] = useState(naming.name)
  const save = (): void => { if (name.trim()) void onSave(name.trim()) }
  return <Modal narrow title={naming.id === null ? 'Nouveau profil de manette' : 'Renommer le profil'} onClose={onClose} footer={<><button className="button" onClick={onClose}>Annuler</button><button className="button primary" disabled={!name.trim()} onClick={save}>Enregistrer</button></>}>
    <Field label="Nom du profil"><input autoFocus maxLength={40} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save() }} /></Field></Modal>
}

/** Une commande du jeu et les boutons physiques qui la déclenchent. */
function Row({ control, pad, target, binds, editable, onChange }: { control: PadControl; pad: Shown; target: PadTarget; binds: string[]; editable: boolean; onChange: (binds: string[], invert?: Invert) => void }): ReactNode {
  const [waiting, setWaiting] = useState<'button' | 'right' | 'down' | null>(null)
  const id = pad.info?.id
  const apply = useRef(onChange)
  apply.current = onChange
  const list = useRef(binds)
  list.current = binds
  useEffect(() => {
    if (!waiting || id === undefined) return
    const first = liveState(id)
    // Une entrée déjà active au départ ne compte qu'après avoir été relâchée.
    let rest = new Set(first ? pressed(first, pad.known) : [])
    let across: { axis: string; flip: boolean } | null = null
    let step = waiting
    const look = (state: PadState): void => {
      const now = pressed(state, pad.known), fresh = now.find((input) => !rest.has(input))
      rest = new Set([...rest].filter((input) => now.includes(input)))
      if (!fresh) return
      if (step === 'button') { setWaiting(null); apply.current([...new Set([...list.current, fresh])].slice(-mostFor(target, control))); return }
      const axis = /^a(\d+)([+-])$/.exec(fresh)
      if (!axis) return
      if (step === 'right') { across = { axis: axis[1]!, flip: axis[2] === '-' }; step = 'down'; rest = new Set(now); setWaiting('down'); return }
      if (axis[1] === across!.axis) return
      setWaiting(null)
      apply.current([`p${across!.axis}.${axis[1]}`], target.invert || control.own ? `${across!.flip ? 'x' : ''}${axis[2] === '-' ? 'y' : ''}` as Invert : undefined)
    }
    const stop = watchStates(() => { const state = liveState(id); if (state) look(state) })
    const cancel = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.stopPropagation(); setWaiting(null) } }
    window.addEventListener('keydown', cancel, true)
    const timer = setTimeout(() => setWaiting(null), 12_000)
    return () => { stop(); window.removeEventListener('keydown', cancel, true); clearTimeout(timer) }
    // « waiting » passe de droite à bas sans relancer l'écoute.
  }, [waiting !== null, id, pad.known, target])

  if (control.kind === 'stick' && pad.known) return <li><span>{control.label}</span>
    <select aria-label={control.label} disabled={!editable} value={binds[0] ?? ''} onChange={(e) => onChange(e.target.value ? [e.target.value] : [])}><option value="">Aucun</option>{['ls', 'rs', ...(target.stickFromPad ? ['dpad'] : [])].map((s) => <option key={s} value={s}>{inputLabel(pad.family, s)}</option>)}</select></li>
  return <li><span>{control.label}</span><span className="tags">
    {binds.map((input) => <span key={input} className="bind">{control.kind === 'stick' ? <span className="tag">{inputLabel(pad.family, input)}</span> : <InputTag id={id} family={pad.family} input={input} />}
      {editable && <button className="icon-button" aria-label={`${control.label} : enlever ${inputLabel(pad.family, input)}`} onClick={() => onChange(binds.filter((b) => b !== input))}><X size={13} /></button>}</span>)}
    {!binds.length && !waiting && <span className="quiet">Aucun</span>}
    {editable && <button className={`button small key${waiting ? ' is-recording' : ''}`} disabled={id === undefined} title={id === undefined ? 'Branchez la manette' : undefined} aria-label={`Régler ${control.label}`} onClick={() => setWaiting(waiting ? null : control.kind === 'stick' ? 'right' : 'button')}>
      {waiting === 'button' ? 'Appuyez…' : waiting === 'right' ? 'Poussez à droite…' : waiting === 'down' ? 'Poussez en bas…' : binds.length && mostFor(target, control) > 1 && control.kind === 'button' ? 'Ajouter' : 'Changer'}</button>}</span></li>
}

function Preferences({ view, shown }: { view: PadsView; shown: Shown[] }): ReactNode {
  const { call } = useStore()
  const { prefs } = view
  const set = (patch: Partial<PadPrefs>): void => void call('updateSettings', { pads: patch })
  const toggle = (key: 'rumble' | 'pauseOnLoss' | 'pointerSync' | 'hideCursor', title: string, hint: string): ReactNode => <label className="option"><span><b>{title}</b><span className="quiet">{hint}</span></span><input type="checkbox" className="toggle" role="switch" checked={prefs[key]} onChange={(e) => set({ [key]: e.target.checked })} /></label>
  return <section className="shelf"><SectionBar icon={<SlidersHorizontal size={18} />} title="Préférences" />
    <label className="option"><span><b>Manette à employer</b><span className="quiet">Joueur 1, quand plusieurs manettes sont branchées.</span></span>
      <select value={prefs.preferred} onChange={(e) => set({ preferred: e.target.value })}><option value="">La première trouvée</option>{[...new Map(shown.map((p) => [p.key, p.name])).entries()].map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>
    {[0, 1, 2].map((i) => <label key={i} className="option"><span><b>Joueur {i + 2}</b>{i === 0 && <span className="quiet">Dans Dolphin et Eden jusqu’à quatre joueurs ; dans PCSX2, DuckStation, Mesen et Snes9x jusqu’à deux.</span>}</span>
      <select aria-label={`Manette du joueur ${i + 2}`} value={prefs.others[i]} onChange={(e) => set({ others: prefs.others.map((o, n) => (n === i ? e.target.value : o)) })}><option value="">La manette suivante</option><option value="-">Personne</option>{[...new Map(shown.map((p) => [p.key, p.name])).entries()].map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>)}
    {toggle('rumble', 'Vibration des manettes', 'Dans Dolphin, Eden, PCSX2 et DuckStation, au prochain lancement. Les autres émulateurs n’ont pas ce réglage : ils ne vibrent que dans de rares jeux.')}
    {toggle('pauseOnLoss', 'Mettre le jeu en pause si la manette se débranche', 'Il reprend quand elle revient.')}
    {toggle('pointerSync', 'Aligner le curseur de la Wii sur la souris', 'Dans Dolphin, quand la Wiimote est jouée à la souris.')}
    {toggle('hideCursor', 'Cacher la flèche de Windows dans Dolphin', 'Il ne reste que le curseur du jeu.')}
  </section>
}
