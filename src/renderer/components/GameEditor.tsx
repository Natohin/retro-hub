import { FolderOpen, ImageDown, ImagePlus, Trash2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { distinct } from '@shared/library'
import type { Game, GameEdit } from '@shared/types'
import { useStore } from '../store'
import { Cover } from './GameCard'
import { Confirm, Field, Modal } from './Modal'

export function GameEditor({ game }: { game: Game }): ReactNode {
  const { data, edit, select, call, toast } = useStore()
  const [form, setForm] = useState<GameEdit>(() => ({
    title: game.title, platformId: game.platformId, region: game.region, year: game.year, publisher: game.publisher, genre: game.genre,
    description: game.description, emulatorId: game.emulatorId, launchArgs: game.launchArgs
  }))
  const [categories, setCategories] = useState(game.categoryIds)
  const [removing, setRemoving] = useState(false)
  const [searching, setSearching] = useState(false)
  const set = (patch: Partial<GameEdit>): void => setForm({ ...form, ...patch })
  const compatible = data.emulators.filter((e) => e.id === form.emulatorId || e.platforms.some((p) => p.platformId === form.platformId))
  // `call` renvoie undefined en cas d'échec : la fenêtre reste alors ouverte avec la saisie.
  const save = async (): Promise<void> => {
    if (!(await call('updateGame', game.id, form))) return
    await call('setGameCategories', game.id, categories)
    edit(null)
  }

  return (
    <Modal title="Paramètres du jeu" onClose={() => edit(null)} footer={<>
      <button className="button danger push" onClick={() => setRemoving(true)}><Trash2 size={16} />Retirer de la bibliothèque</button>
      <button className="button" onClick={() => edit(null)}>Annuler</button>
      <button className="button primary" onClick={() => void save()}>Enregistrer</button>
    </>}>
      <div className="editor">
        <div className="editor-cover">
          <div className="panel-cover"><Cover game={game} /></div>
          <button className="button" disabled={searching} onClick={async () => {
            setSearching(true)
            const found = await call('findCovers', game.id)
            setSearching(false)
            if (found === 0) toast({ kind: 'info', text: 'Aucune jaquette à ce nom. Corrigez le titre, enregistrez, puis réessayez, ou choisissez une image.' })
          }}><ImageDown size={16} />{searching ? 'Recherche…' : 'Chercher la jaquette'}</button>
          <button className="button" onClick={() => void call('chooseCover', game.id)}><ImagePlus size={16} />Choisir une jaquette</button>
          {game.hasCover && <button className="button" onClick={() => void call('clearCover', game.id)}>Enlever la jaquette</button>}
          <button className="button" onClick={() => void call('revealGame', game.id)}><FolderOpen size={16} />Voir le fichier</button>
        </div>
        <div className="form">
          <Field label="Titre"><input value={form.title} maxLength={200} onChange={(e) => set({ title: e.target.value })} /></Field>
          <div className="columns">
            <Field label="Console">
              <select value={form.platformId ?? ''} onChange={(e) => set({ platformId: e.target.value || null, emulatorId: null })}>
                <option value="">À classer</option>
                {data.platforms.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="Année"><input type="number" min={1950} max={2100} value={form.year ?? ''} onChange={(e) => set({ year: e.target.value ? Math.trunc(Number(e.target.value)) : null })} /></Field>
            <Field label="Éditeur"><input list="publishers" value={form.publisher} onChange={(e) => set({ publisher: e.target.value })} /></Field>
            <Field label="Genre"><input list="genres" value={form.genre} onChange={(e) => set({ genre: e.target.value })} /></Field>
          </div>
          <datalist id="publishers">{distinct(data.games.map((g) => g.publisher)).map((v) => <option key={v} value={v} />)}</datalist>
          <datalist id="genres">{distinct(data.games.map((g) => g.genre)).map((v) => <option key={v} value={v} />)}</datalist>
          {data.categories.length > 0 && <fieldset><legend>Catégories</legend><div className="tags flat">{data.categories.map((c) => {
            const on = categories.includes(c.id)
            return <button type="button" key={c.id} className={`tag${on ? ' is-on' : ''}`} aria-pressed={on} onClick={() => setCategories(on ? categories.filter((id) => id !== c.id) : [...categories, c.id])}>{c.name}</button>
          })}</div></fieldset>}
          <Field label="Description"><textarea rows={4} value={form.description} onChange={(e) => set({ description: e.target.value })} /></Field>
          <div className="columns">
            <Field label="Émulateur pour ce jeu">
              <select value={form.emulatorId ?? ''} onChange={(e) => set({ emulatorId: e.target.value ? Number(e.target.value) : null })}>
                <option value="">Celui de la console</option>
                {compatible.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>
            </Field>
            <Field label="Région"><input value={form.region} maxLength={40} onChange={(e) => set({ region: e.target.value })} /></Field>
          </div>
          <Field label="Arguments propres à ce jeu" hint="Laissez vide pour utiliser ceux de l’émulateur. Doit contenir {rom}.">
            <input className="mono" value={form.launchArgs} onChange={(e) => set({ launchArgs: e.target.value })} />
          </Field>
          <p className="path mono">{game.path}</p>
        </div>
      </div>
      {removing && <Confirm title="Retirer ce jeu ?" action="Retirer" onClose={() => setRemoving(false)}
        text={`« ${game.title} » disparaîtra de la bibliothèque avec son temps de jeu, ses informations et ses mods. Le fichier du jeu et ses sauvegardes restent sur votre disque.`}
        onConfirm={() => { edit(null); select(null); void call('removeGame', game.id) }} />}
    </Modal>
  )
}
