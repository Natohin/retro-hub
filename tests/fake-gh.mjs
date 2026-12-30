// Faux outil GitHub : même langage que « gh api », état gardé dans le fichier GH_ETAT. Aucun accès à internet.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'

const file = process.env.GH_ETAT
const s = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { repo: null, pages: false, head: null, commits: {}, trees: {}, blobs: {}, calls: 0 }
const [, , , , method, target] = process.argv
const input = process.argv.includes('--input') ? JSON.parse(readFileSync(0, 'utf8')) : null
const end = (value) => { s.calls++; writeFileSync(`${file}.tmp`, JSON.stringify(s)); renameSync(`${file}.tmp`, file); process.stdout.write(JSON.stringify(value)); process.exit(0) }
const refuse = (code) => { process.stderr.write(`gh: refus (HTTP ${code})`); process.exit(1) }
const id = (value) => createHash('sha1').update(JSON.stringify(value) + Math.random()).digest('hex')
const add = (kind, value) => { const sha = id(value); s[kind][sha] = value; return sha }
const path = target.split('?')[0].replace('repos/Essai/retro-hub-profil', 'R')

if (path === 'user') end({ login: 'Essai', id: 42 })
if (path === 'user/repos') { s.repo = { ...input, default_branch: 'main' }; end(s.repo) }
if (!s.repo) refuse(404)
if (path === 'R') end(s.repo)
if (path === 'R/contents/.nojekyll') {
  if (method === 'GET') s.head && s.trees[s.commits[s.head].tree]['.nojekyll'] !== undefined ? end({}) : refuse(404)
  s.head = add('commits', { ...input, tree: add('trees', { '.nojekyll': '' }) }); end({})
}
if (path === 'R/pages') { if (method === 'POST') { if (!s.head) refuse(422); s.pages = true } s.pages ? end({ html_url: 'https://essai.github.io/retro-hub-profil/' }) : refuse(404) }
if (path === 'R/git/ref/heads/main') end({ object: { sha: s.head } })
if (path === 'R/git/refs/heads/main') { if (!input.force) refuse(422); s.head = input.sha; end({}) }
if (path === 'R/git/blobs') end({ sha: add('blobs', input.content) })
if (path === 'R/git/commits') end({ sha: add('commits', input) })
if (path === 'R/git/trees') {
  const tree = { ...s.trees[input.base_tree] }
  for (const e of input.tree) if (e.sha === null) delete tree[e.path]; else tree[e.path] = e.content ?? `blob:${s.blobs[e.sha]}`
  end({ sha: add('trees', tree) })
}
if (path.startsWith('R/git/commits/')) end({ tree: { sha: s.commits[path.slice(14)].tree } })
if (path.startsWith('R/git/trees/')) end({ tree: Object.keys(s.trees[path.slice(12)]).map((p) => ({ path: p, type: 'blob' })) })
refuse(500)
