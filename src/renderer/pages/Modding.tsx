import { ArrowDown, ArrowUp, CircleCheck, CircleX, FilePlus2, FolderOpen, FolderPlus, Gamepad2, History, Info, Layers, Pencil, Plus, RotateCcw, Trash2, TriangleAlert, Wand2, Wrench } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { fold, formatSize, sortGames } from '@shared/library'
import type { Game, InstalledMods, Mod, ModCheck, ModDraft, ModdingState, ModProfile, RomInfo } from '@shared/types'
import { Cover } from '../components/GameCard'
import { formatDate } from '../components/GameSavesDialog'
import { Confirm, Field, Modal } from '../components/Modal'
import { SectionBar } from '../components/Shelf'
import { useStore } from '../store'

const KIND = { patch: 'Patch', files: 'Fichiers' }
const ICON = { ok: <CircleCheck size={16} />, warning: <TriangleAlert size={16} />, error: <CircleX size={16} /> }

export function Modding(): ReactNode {
  const { data, selected, select, platformName } = useStore()
  const [query, setQuery] = useState('')
  const words = fold(query).split(/\s+/).filter(Boolean)
  const mods = (game: Game): number => (data.modCounts[game.id] ?? 0) + (data.installedCounts[game.id] ?? 0)
  const games = sortGames(data.games, 'title').filter((g) => words.every((w) => fold(`${g.title} ${platformName(g.platformId)}`).includes(w)))
    .sort((a, b) => Number(mods(b) > 0) - Number(mods(a) > 0))
  if (data.games.length === 0) return <><SectionBar icon={<Wrench size={18} />} title="Modding Studio" /><div className="empty small"><p>Ajoutez d’abord des jeux à votre bibliothèque.</p></div></>
  return (
    <div className="studio">
      <aside>
        <input type="search" className="studio-search" placeholder="Chercher un jeu" aria-label="Chercher un jeu à modifier" value={query} onChange={(e) => setQuery(e.target.value)} />
        <ul className="studio-games">{games.slice(0, 200).map((g) => <li key={g.id}><button aria-current={selected?.id === g.id || undefined} onClick={() => select(g.id)}>
          <span className="row-cover"><Cover game={g} /></span><span className="grow"><b>{g.title}</b><span className="quiet">{platformName(g.platformId)}{mods(g) ? `, ${mods(g)} ${data.installedCounts[g.id] ? 'mod(s) et code(s)' : 'mod(s)'}` : ''}</span></span>
          {data.moddedGameIds.includes(g.id) && <Wand2 size={15} aria-label="Modifié" />}</button></li>)}</ul>
        {games.length > 200 && <p className="quiet block">Précisez la recherche pour voir les {games.length - 200} autres jeux.</p>}
      </aside>
      <div>{selected ? <Workbench key={selected.id} game={selected} /> : <div className="empty small"><h1>Choisissez un jeu à modifier</h1>
        <p>Les patches IPS, BPS et UPS s’appliquent à une copie : votre jeu original n’est jamais modifié. Les mods en fichiers, comme les packs de textures, sont installés avec une copie de chaque fichier remplacé.</p></div>}</div>
    </div>
  )
}

function Workbench({ game }: { game: Game }): ReactNode {
  const { data, call, toast } = useStore()
  const [state, setState] = useState<ModdingState | null>(null)
  const [profileId, setProfileId] = useState<number | null>(null)
  const [checks, setChecks] = useState<ModCheck[] | null>(null)
  const [draft, setDraft] = useState<ModDraft | null>(null)
  const [editing, setEditing] = useState<Mod | null>(null)
  const [naming, setNaming] = useState<{ id: number | null; name: string } | null>(null)
  const [deleting, setDeleting] = useState<{ kind: 'mod'; item: Mod } | { kind: 'profile'; item: ModProfile } | null>(null)
  const [info, setInfo] = useState<RomInfo | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const next = await call('modding', game.id)
    if (!next) return
    setState(next)
    setProfileId((old) => (next.profiles.some((p) => p.id === old) ? old : next.activeProfile ?? next.profiles[0]?.id ?? null))
  }, [call, game.id])
  // `data` change après chaque opération.
  useEffect(() => { void load() }, [data, load])
  if (!state) return null

  const profile = state.profiles.find((p) => p.id === profileId) ?? null
  const active = state.profiles.find((p) => p.id === state.activeProfile) ?? null
  const mod = (id: number): Mod | undefined => state.mods.find((m) => m.id === id)
  const ordered = [...(profile?.modIds ?? []).flatMap((id) => mod(id) ?? []), ...state.mods.filter((m) => !profile?.modIds.includes(m.id))]
  const applied = active?.id === profile?.id && !state.dirty

  const saveItems = async (modIds: number[]): Promise<void> => { if (profile) { setChecks(null); await call('saveModProfile', game.id, profile.id, profile.name, modIds) } }
  const toggle = (id: number): Promise<void> => saveItems(profile!.modIds.includes(id) ? profile!.modIds.filter((m) => m !== id) : [...profile!.modIds, id])
  const move = (index: number, by: number): Promise<void> => {
    const ids = [...profile!.modIds]
    ;[ids[index], ids[index + by]] = [ids[index + by]!, ids[index]!]
    return saveItems(ids)
  }
  const apply = async (id: number | null): Promise<void> => {
    setBusy(true)
    const notes = await call('applyMods', game.id, id)
    setBusy(false)
    if (!notes) return
    setChecks(null)
    toast({ kind: 'info', text: [id === null ? 'Le jeu original est rétabli.' : 'Profil appliqué. Le prochain lancement utilisera ces mods.', ...notes].join(' ') })
  }
  const inspect = async (folder: boolean): Promise<void> => { const found = await call('inspectMod', folder); if (found) setDraft(found) }
  const added = async (id: number): Promise<void> => {
    setDraft(null)
    // Le premier mod crée son profil : on peut l'appliquer tout de suite.
    if (!profile) { const created = await call('saveModProfile', game.id, null, 'Mes mods', [id]); if (created) setProfileId(created) } else await saveItems([...profile.modIds, id])
  }

  return (
    <>
      <SectionBar icon={<Wrench size={18} />} title={game.title}>
        <button className="button small" onClick={() => void inspect(false)}><FilePlus2 size={15} />Ajouter un mod</button>
        <button className="button small" onClick={() => void inspect(true)}><FolderPlus size={15} />Ajouter un dossier</button>
      </SectionBar>
      <div className={`mod-status${active ? ' is-modded' : ''}`}>
        <p className="grow">{active ? <>Profil <b>{active.name}</b> appliqué.{state.dirty && <span className="warning"> Il a changé depuis : appliquez-le à nouveau.</span>}</> : 'Aucun mod ajouté par RETRO HUB n’est appliqué.'}</p>
        {active && <button className="button small" disabled={busy} onClick={() => void apply(null)}><RotateCcw size={15} />Revenir à l’original</button>}
      </div>

      <Installed game={game} />

      <section className="shelf">
        <SectionBar icon={<Layers size={18} />} title="Profil de mods">
          {state.profiles.length > 0 && <select aria-label="Profil de mods" value={profileId ?? ''} onChange={(e) => { setProfileId(Number(e.target.value)); setChecks(null) }}>{state.profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
          {profile && <><button className="icon-button" aria-label="Renommer le profil de mods" title="Renommer" onClick={() => setNaming({ id: profile.id, name: profile.name })}><Pencil size={15} /></button>
            <button className="icon-button" aria-label="Supprimer le profil de mods" title="Supprimer" onClick={() => setDeleting({ kind: 'profile', item: profile })}><Trash2 size={16} /></button></>}
          <button className="button small" onClick={() => setNaming({ id: null, name: '' })}><Plus size={15} />Nouveau profil</button>
        </SectionBar>
        {state.mods.length === 0 ? <p className="quiet block">Aucun mod pour ce jeu. Ajoutez un patch .ips, .bps ou .ups, une archive .zip ou un dossier.</p>
          : <ul className="lines">{ordered.map((m) => {
            const index = profile?.modIds.indexOf(m.id) ?? -1
            return <li key={m.id} className={index < 0 ? 'is-off' : ''}>
              <input type="checkbox" aria-label={`Activer ${m.name} ${m.version}`} disabled={!profile} checked={index >= 0} onChange={() => void toggle(m.id)} />
              <div className="grow"><b>{m.name} <span className="quiet">{m.version}</span></b>
                <span className="quiet">{[`${KIND[m.kind]} : ${m.detail}`, formatSize(m.size), m.author].filter(Boolean).join(', ')}</span>
                {m.requires.length > 0 && <span className="quiet">Demande : {m.requires.map((r) => `${r.key}${r.minVersion ? ` ${r.minVersion}+` : ''}`).join(', ')}</span>}
                {m.targetDir && <span className="mono quiet">{m.targetDir}</span>}</div>
              {index >= 0 && <><button className="icon-button" disabled={index === 0} aria-label={`Monter ${m.name}`} title="Appliquer plus tôt" onClick={() => void move(index, -1)}><ArrowUp size={16} /></button>
                <button className="icon-button" disabled={index === profile!.modIds.length - 1} aria-label={`Descendre ${m.name}`} title="Appliquer plus tard" onClick={() => void move(index, 1)}><ArrowDown size={16} /></button></>}
              <button className="icon-button" aria-label={`Modifier ${m.name}`} title="Modifier la fiche" onClick={() => setEditing(m)}><Pencil size={15} /></button>
              <button className="icon-button" aria-label={`Supprimer ${m.name}`} title="Supprimer" onClick={() => setDeleting({ kind: 'mod', item: m })}><Trash2 size={16} /></button>
            </li>
          })}</ul>}
        {checks && <ul className="checks block">{checks.map((c, i) => <li key={i} className={c.level === 'error' ? 'bad' : c.level}>{ICON[c.level]}<b>{c.label}</b><span>{c.detail}</span></li>)}</ul>}
        {profile && <div className="actions block">
          <button className="button primary" disabled={busy || applied} onClick={() => void apply(profile.id)}><Wand2 size={16} />{applied ? 'Déjà appliqué' : 'Appliquer ce profil'}</button>
          <button className="button" onClick={async () => setChecks((await call('checkMods', game.id, profile.modIds)) ?? null)}>Vérifier la compatibilité</button></div>}
      </section>

      <section className="shelf">
        <SectionBar icon={<Info size={18} />} title="Outils" />
        <div className="actions block">
          <button className="button small" onClick={async () => setInfo((await call('romInfo', game.id)) ?? null)}>Identifier le jeu</button>
          <button className="button small" onClick={async () => { const path = await call('createPatch', game.id); if (path) toast({ kind: 'info', text: `Patch créé et vérifié : ${path}` }) }}>Créer un patch…</button>
          <span className="quiet">Compare le jeu à une version que vous avez modifiée.</span></div>
        {info && <table><tbody><tr><th>Fichier</th><td className="mono">{info.file}</td></tr><tr><th>Taille</th><td>{info.size.toLocaleString('fr-FR')} octets</td></tr><tr><th>CRC32</th><td className="mono">{info.crc32}</td></tr><tr><th>SHA-1</th><td className="mono">{info.sha1}</td></tr>
          {info.modified && <tr><th>Copie utilisée</th><td className="mono">{info.modified}</td></tr>}</tbody></table>}
      </section>
      {state.history.length > 0 && <section className="shelf"><SectionBar icon={<History size={18} />} title="Historique" />
        <table><tbody>{state.history.map((h) => <tr key={h.id}><td>{formatDate(h.at)}</td><td>{h.action}</td><td className="quiet">{h.detail}</td></tr>)}</tbody></table></section>}

      {draft && <ModForm title="Ajouter un mod" game={game} draft={draft} others={state.mods} onClose={() => setDraft(null)} onSaved={(id) => void added(id)} />}
      {editing && <ModForm title="Modifier la fiche du mod" game={game} mod={editing} others={state.mods.filter((m) => m.id !== editing.id)} onClose={() => setEditing(null)} onSaved={() => setEditing(null)} />}
      {naming && <Modal narrow title={naming.id === null ? 'Nouveau profil de mods' : 'Renommer le profil'} onClose={() => setNaming(null)} footer={<><button className="button" onClick={() => setNaming(null)}>Annuler</button>
        <button className="button primary" disabled={!naming.name.trim()} onClick={async () => {
          const saved = await call('saveModProfile', game.id, naming.id, naming.name, naming.id === null ? [] : profile!.modIds)
          if (saved) { setProfileId(saved); setNaming(null) }
        }}>Enregistrer</button></>}><Field label="Nom du profil de mods"><input autoFocus maxLength={60} value={naming.name} onChange={(e) => setNaming({ ...naming, name: e.target.value })} /></Field></Modal>}
      {deleting && <Confirm title={`Supprimer « ${deleting.item.name} » ?`} action="Supprimer" onClose={() => setDeleting(null)}
        text={deleting.kind === 'mod' ? 'La copie du mod gardée par RETRO HUB est effacée. Votre fichier d’origine et le jeu ne changent pas.' : 'Seul le profil est supprimé, les mods restent dans la liste.'}
        onConfirm={() => void (deleting.kind === 'mod' ? call('deleteMod', game.id, deleting.item.id) : call('deleteModProfile', game.id, deleting.item.id))} />}
    </>
  )
}

/** Mods et codes que l'utilisateur avait déjà mis dans son émulateur. */
function Installed({ game }: { game: Game }): ReactNode {
  const { data, call, toast } = useStore()
  const [found, setFound] = useState<InstalledMods | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { void call('installedMods', game.id).then((f) => setFound(f ?? null)) }, [data, call, game.id])
  if (!found?.items.length) return null
  const run = async (work: Promise<true | undefined>, text: string): Promise<void> => { setBusy(true); if (await work) toast({ kind: 'info', text }); setBusy(false) }
  return (
    <section className="shelf">
      <SectionBar icon={<Gamepad2 size={18} />} title={`Déjà dans ${found.emulatorName}`}>
        <button className="button small" onClick={() => void call('openInstalledMods', game.id)}><FolderOpen size={15} />Ouvrir le dossier</button></SectionBar>
      <ul className="lines">{found.items.map((m) => <li key={m.id} className={m.enabled ? '' : 'is-off'}>
        <div className="grow"><b>{m.name} <span className="quiet">{m.kind === 'code' ? 'Code de triche' : 'Mod'}</span></b><span className="quiet">{m.detail}</span>{m.problem && <span className="warning">{m.problem}</span>}</div>
        {m.fixable && <button className="button small" disabled={busy} onClick={() => void run(call('fixInstalledMod', game.id, m.id), 'Codes rangés au bon endroit. Eden les chargera au prochain lancement.')}>Ranger et activer</button>}
        {!m.problem && <input type="checkbox" role="switch" className="toggle" aria-label={`Activer ${m.name}`} disabled={busy} checked={m.enabled} onChange={() => void run(call('setInstalledMod', game.id, m.id, !m.enabled), `${m.name} : ${m.enabled ? 'désactivé' : 'activé'} au prochain lancement.`)} />}
      </li>)}</ul>
      <p className="quiet block">Ils restent dans les dossiers de l’émulateur. Un changement compte à partir du prochain lancement du jeu.</p>
    </section>
  )
}

function ModForm({ title, game, draft, mod, others, onClose, onSaved }: {
  title: string; game: Game; draft?: ModDraft; mod?: Mod; others: Mod[]; onClose: () => void; onSaved: (id: number) => void
}): ReactNode {
  const { call } = useStore()
  const source = (draft ?? mod)!
  const [form, setForm] = useState({ name: source.name, version: source.version, author: source.author, description: source.description, requires: source.requires })
  const [target, setTarget] = useState('')
  const [busy, setBusy] = useState(false)
  const keys = [...new Map(others.filter((o) => o.key !== source.key).map((o) => [o.key, o])).values()]
  const save = async (): Promise<void> => {
    setBusy(true)
    if (draft) { const id = await call('addMod', game.id, { ...draft, ...form }, target); if (id) onSaved(id) }
    else if (await call('updateMod', game.id, mod!.id, form)) onSaved(mod!.id)
    setBusy(false)
  }
  return (
    <Modal title={title} onClose={onClose} footer={<><button className="button" onClick={onClose}>Annuler</button>
      <button className="button primary" disabled={busy || !form.name.trim() || !form.version.trim() || (draft?.kind === 'files' && !target)} onClick={() => void save()}>{draft ? 'Ajouter' : 'Enregistrer'}</button></>}>
      <div className="form">
        <p className="quiet">{KIND[source.kind]} : {source.detail}. {source.files} fichier(s), {formatSize(source.size)}.</p>
        <div className="columns"><Field label="Nom du mod"><input value={form.name} maxLength={120} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Version du mod"><input value={form.version} maxLength={30} onChange={(e) => setForm({ ...form, version: e.target.value })} /></Field></div>
        <Field label="Auteur"><input value={form.author} maxLength={200} onChange={(e) => setForm({ ...form, author: e.target.value })} /></Field>
        <Field label="Description du mod"><textarea rows={3} maxLength={2000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
        {draft?.kind === 'files' && <Field label="Dossier d’installation" hint="Celui où l’émulateur attend ces fichiers. Les fichiers remplacés sont copiés puis remis en place quand vous désactivez le mod.">
          <div className="with-button"><input className="mono" readOnly value={target} /><button type="button" className="button" onClick={async () => { const dir = await call('pickModTarget', game.id); if (dir) setTarget(dir) }}>Parcourir</button></div></Field>}
        <fieldset><legend>Dépendances</legend>
          {form.requires.map((r, i) => <div key={i} className="with-button need"><input readOnly aria-label="Mod demandé" value={r.key} /><input aria-label={`Version minimale de ${r.key}`} placeholder="Version minimale" value={r.minVersion} maxLength={30} onChange={(e) => setForm({ ...form, requires: form.requires.map((o, j) => (j === i ? { ...o, minVersion: e.target.value } : o)) })} />
            <button type="button" className="icon-button" aria-label={`Enlever la dépendance ${r.key}`} onClick={() => setForm({ ...form, requires: form.requires.filter((_, j) => j !== i) })}><Trash2 size={15} /></button></div>)}
          {keys.some((k) => !form.requires.some((r) => r.key === k.key)) ? <select aria-label="Ajouter une dépendance" value="" onChange={(e) => setForm({ ...form, requires: [...form.requires, { key: e.target.value, minVersion: '' }] })}>
            <option value="">Ajouter une dépendance…</option>{keys.filter((k) => !form.requires.some((r) => r.key === k.key)).map((k) => <option key={k.key} value={k.key}>{k.name}</option>)}</select> : form.requires.length === 0 && <small>Aucun autre mod dont celui-ci pourrait dépendre.</small>}
        </fieldset>
      </div>
    </Modal>
  )
}
