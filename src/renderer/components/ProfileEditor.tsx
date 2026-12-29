import { ImagePlus, Trash2 } from 'lucide-react'
import { useState, type CSSProperties, type ReactNode } from 'react'
import { MAX_BIO, MAX_SHOWCASE } from '@shared/card'
import { sortGames } from '@shared/library'
import { useStore } from '../store'
import { Cover } from './GameCard'
import { Field, Modal } from './Modal'
import { Avatar, pictureOf } from './TopBar'

/** Recadre au centre et réduit : l'image d'origine n'est jamais modifiée. */
async function crop(source: string, width: number, height: number, background: string): Promise<string> {
  const image = new Image()
  image.src = source
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = width; canvas.height = height
  const context = canvas.getContext('2d')!
  context.fillStyle = background
  context.fillRect(0, 0, width, height)
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight)
  const [w, h] = [image.naturalWidth * scale, image.naturalHeight * scale]
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, (width - w) / 2, (height - h) / 2, w, h)
  return canvas.toDataURL('image/jpeg', 0.85)
}

export function ProfileEditor({ onClose }: { onClose: () => void }): ReactNode {
  const { data, profile, call, toast } = useStore()
  const [name, setName] = useState(profile.name)
  const [bio, setBio] = useState(profile.bio)
  const [color, setColor] = useState(profile.color)
  const [showcase, setShowcase] = useState(profile.showcase.filter((id) => data.games.some((g) => g.id === id)))
  // undefined : image inchangée.
  const [avatar, setAvatar] = useState<string | null | undefined>()
  const [banner, setBanner] = useState<string | null | undefined>()
  const face = avatar === undefined ? pictureOf(profile, 'avatar') : avatar
  const back = banner === undefined ? pictureOf(profile, 'banner') : banner
  const choose = async (width: number, height: number, set: (v: string) => void): Promise<void> => {
    const source = await call('pickPicture')
    if (!source) return
    try { set(await crop(source, width, height, color)) } catch { toast({ kind: 'error', text: 'Cette image ne peut pas être lue. Essayez un fichier PNG, JPG ou WebP.' }) }
  }
  const toggle = (id: number): void => setShowcase((list) => (list.includes(id) ? list.filter((x) => x !== id) : list.length < MAX_SHOWCASE ? [...list, id] : list))
  const save = async (): Promise<void> => { if (await call('customizeProfile', { name, color, bio, showcase, ...(avatar !== undefined && { avatar }), ...(banner !== undefined && { banner }) })) onClose() }
  return (
    <Modal title="Modifier mon profil" onClose={onClose} footer={<><button className="button" onClick={onClose}>Annuler</button><button className="button primary" disabled={!name.trim()} onClick={() => void save()}>Enregistrer</button></>}>
      <div className="form profile-form" style={{ '--tint': color } as CSSProperties}>
        <div className="profile-preview" style={back ? { backgroundImage: `url("${back}")` } : undefined}><Avatar name={name || '?'} color={color} picture={face} /></div>
        <div className="actions">
          <button className="button small" onClick={() => void choose(256, 256, setAvatar)}><ImagePlus size={15} />Choisir une photo</button>
          {face && <button className="button small" onClick={() => setAvatar(null)}><Trash2 size={15} />Enlever la photo</button>}
          <button className="button small" onClick={() => void choose(1400, 400, setBanner)}><ImagePlus size={15} />Choisir une bannière</button>
          {back && <button className="button small" onClick={() => setBanner(null)}><Trash2 size={15} />Enlever la bannière</button>}
        </div>
        <div className="name-color"><Field label="Nom"><input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Couleur"><input type="color" value={color} onChange={(e) => setColor(e.target.value)} /></Field></div>
        <Field label="Présentation" hint={`${bio.length} sur ${MAX_BIO}`}><textarea rows={3} maxLength={MAX_BIO} value={bio} onChange={(e) => setBio(e.target.value)} /></Field>
        {data.games.length > 0 && <fieldset><legend>Vitrine : vos jeux préférés ({showcase.length} sur {MAX_SHOWCASE})</legend>
          <div className="showcase-picks">{sortGames(data.games, 'title').map((g) => <button key={g.id} type="button" title={g.title} aria-label={g.title} aria-pressed={showcase.includes(g.id)} disabled={!showcase.includes(g.id) && showcase.length >= MAX_SHOWCASE} onClick={() => toggle(g.id)}><Cover game={g} /></button>)}</div></fieldset>}
      </div>
    </Modal>
  )
}
