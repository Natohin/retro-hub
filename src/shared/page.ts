import { lastPlayed, levelOf, type ProfileCard } from './card'
import { formatDuration } from './library'
import type { Platform } from './types'

const escape = (value: string): string => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const played = (seconds: number): string => (seconds >= 60 ? formatDuration(seconds) : seconds ? '< 1 min' : '0 min')
const day = (at: number): string => new Date(at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })

/** Ce qui est montré en ligne : seulement les jeux déjà joués et ceux de la vitrine. */
export function publicCard(card: ProfileCard, hideStats = false): ProfileCard {
  // Rien n'est seulement masqué : ce qui est privé ne part pas.
  if (hideStats) return { ...card, uid: '', seconds: 0, plays: 0, recentSeconds: 0, owned: 0, games: card.showcase.map((i) => ({ ...card.games[i]!, seconds: 0, plays: 0, lastPlayedAt: null })), showcase: card.showcase.map((_, i) => i) }
  const kept = card.games.map((_, i) => i).filter((i) => card.games[i]!.plays > 0 || card.showcase.includes(i))
  return { ...card, uid: '', games: kept.map((i) => card.games[i]!), showcase: card.showcase.map((i) => kept.indexOf(i)) }
}

/** Page autonome : aucun script, aucun appel extérieur, tout texte est échappé. */
export function renderPage(card: ProfileCard, platforms: Platform[], address: string, hideStats = false): string {
  const console_ = (id: string | null): string => platforms.find((p) => p.id === id)?.name ?? 'Autre console'
  const color = (id: string | null): string => platforms.find((p) => p.id === id)?.color ?? '#5a677f'
  const name = escape(card.name)
  const last = lastPlayed(card)
  const { level, next } = levelOf(card.seconds)
  const summary = hideStats ? `Profil RETRO HUB de ${name}` : escape(`Niveau ${level} · ${played(card.seconds)} de jeu · ${card.plays} partie(s)${last ? ` · Dernier jeu : ${last.title}` : ''}`)
  const art = (g: ProfileCard['games'][number]): string => g.cover ? `<img class="art" src="${escape(g.cover)}" alt="">` : `<span class="art blank" style="--c:${escape(color(g.platformId))}">${escape(g.title)}</span>`
  const byConsole = [...Map.groupBy(card.games.filter((g) => g.seconds), (g) => g.platformId)].map(([id, games]) => ({ id, seconds: games.reduce((n, g) => n + g.seconds, 0) })).sort((a, b) => b.seconds - a.seconds)
  const most = byConsole[0]?.seconds ?? 1
  const figure = (value: string | number, label: string): string => `<div><b>${escape(String(value))}</b><span>${label}</span></div>`
  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<meta name="robots" content="noindex"><meta name="referrer" content="no-referrer"><title>${name} sur RETRO HUB</title>
<meta name="description" content="${summary}"><meta property="og:title" content="${name} sur RETRO HUB"><meta property="og:description" content="${summary}"><meta property="og:type" content="profile">${card.avatar ? `<meta property="og:image" content="${escape(address)}photo.jpg">` : ''}<meta name="theme-color" content="${escape(card.color)}">
<style>
:root{--tint:${escape(card.color)};color-scheme:dark}*{box-sizing:border-box;margin:0}body{background:#0a0d14;color:#e9edf6;font:16px/1.5 "Segoe UI",system-ui,sans-serif;padding:24px 16px}
main{max-width:1040px;margin:auto;display:grid;gap:18px}h1{font-size:32px;line-height:1.2}h2{font-size:18px;padding:12px 18px;background:#1a2131;border-radius:6px 6px 0 0}h1,p,li b{overflow-wrap:anywhere}
.head{display:flex;flex-wrap:wrap;align-items:center;gap:22px;padding:28px 24px;border-radius:8px;background:linear-gradient(100deg,color-mix(in srgb,var(--tint) 55%,#0a0d14),#141a27) center/cover}
.photo{width:112px;height:112px;border-radius:10px;object-fit:cover;display:grid;place-items:center;font-size:44px;font-weight:700;background:var(--tint);box-shadow:0 0 0 3px color-mix(in srgb,var(--tint) 70%,#fff)}
.who{flex:1 1 260px;min-width:0;display:grid;gap:6px;text-shadow:0 1px 4px #000a}.bio{white-space:pre-line;max-width:64ch}.level{padding:10px 16px;border-radius:8px;background:#0a0d14b8;text-align:center}.level b{font-size:24px}.level small{display:block;color:#b9c2d6}
section{background:#121826;border-radius:6px}.figures{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px;background:none}.figures div{background:#1a2131;border-radius:6px;padding:14px 18px}.figures b{display:block;font-size:22px}.figures span,.quiet{color:#a5afc5;font-size:14px}
.show{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:16px;padding:18px}.show .art{width:100%;height:190px}.show p{margin-top:8px;font-weight:600;line-height:1.3}
.art{display:block;object-fit:contain;border-radius:5px;background:#0a0d14}.blank{background:var(--c);padding:8px;font-weight:700;overflow:hidden;color:#fff;text-shadow:0 1px 3px #000c}
ul{list-style:none;padding:6px 18px}li{display:flex;align-items:center;gap:16px;padding:10px 0;border-top:1px solid #222b3e}li:first-child{border:0}li .art{flex:none;width:52px;height:62px}li .blank{font-size:0}li>div{flex:1;min-width:0}li b,li .quiet{display:block}li>b{white-space:nowrap}
.bar{height:8px;border-radius:4px;background:#222b3e;margin-top:6px}.bar i{display:block;height:100%;border-radius:4px;background:var(--c)}footer{color:#a5afc5;font-size:14px;text-align:center}.empty{padding:18px}
</style></head><body><main>
<header class="head"${card.banner ? ` style="background-image:linear-gradient(90deg,#0a0d14e6,#0a0d1488 70%,#0a0d1444),url(&quot;${escape(card.banner)}&quot;)"` : ''}>
${card.avatar ? `<img class="photo" src="${escape(card.avatar)}" alt="">` : `<span class="photo">${escape([...card.name][0] ?? '?').toUpperCase()}</span>`}
<div class="who"><h1>${name}</h1>${card.bio ? `<p class="bio">${escape(card.bio)}</p>` : ''}${hideStats ? '' : `<p>${last ? `Dernière partie : ${escape(last.title)}, le ${day(last.at)}` : 'Aucune partie pour l’instant'}</p>`}</div>
${hideStats ? '' : `<p class="level">Niveau <b>${level}</b><small>encore ${played(next)} pour le suivant</small></p>`}</header>
${hideStats ? '' : `<section class="figures">${figure(played(card.seconds), 'de jeu')}${figure(played(card.recentSeconds), 'ces deux dernières semaines')}${figure(card.plays, 'partie(s)')}${figure(card.owned, 'jeux dans sa bibliothèque')}</section>`}
${card.showcase.length ? `<section><h2>Vitrine</h2><div class="show">${card.showcase.map((i) => card.games[i]!).map((g) => `<div>${art(g)}<p>${escape(g.title)}</p>${hideStats ? '' : `<span class="quiet">${played(g.seconds)}</span>`}</div>`).join('')}</div></section>` : ''}
${hideStats ? '' : `<section><h2>Jeux joués</h2>${card.games.some((g) => g.plays) ? `<ul>${card.games.filter((g) => g.plays).map((g) => `<li>${art(g)}<div><b>${escape(g.title)}</b><span class="quiet">${escape(console_(g.platformId))}${g.lastPlayedAt ? `, dernière partie le ${day(g.lastPlayedAt)}` : ''}</span></div><b>${played(g.seconds)}</b></li>`).join('')}</ul>` : '<p class="empty quiet">Aucune partie pour l’instant.</p>'}</section>`}
${byConsole.length ? `<section><h2>Consoles</h2><ul>${byConsole.map((c) => `<li><div><b>${escape(console_(c.id))}</b><div class="bar" style="--c:${escape(color(c.id))}"><i style="width:${Math.max(2, Math.round(c.seconds / most * 100))}%"></i></div></div><b>${played(c.seconds)}</b></li>`).join('')}</ul></section>` : ''}
<footer>Mis à jour le ${day(card.issuedAt)} par RETRO HUB</footer>
</main></body></html>
`
}
