import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { UserError } from './errors'

/** Dépôt public, séparé du code, qui ne contient que les pages de profil. */
export const SHARE_REPO = 'retro-hub-profil'
const MARK = 'Page de profil RETRO HUB'
const README = '# Page de profil RETRO HUB\n\nCe dépôt est rempli par RETRO HUB. Il ne contient que les profils partagés volontairement.\n'

type Json = Record<string, unknown>
export type Api = (method: string, path: string, body?: Json) => Promise<Json>
class HttpError extends Error { constructor(readonly status: number, message: string) { super(message) } }

/** Passe par l'outil officiel de GitHub, déjà connecté : RETRO HUB ne voit ni ne garde aucun mot de passe. */
export const githubApi: Api = (method, path, body) => new Promise((resolve, reject) => {
  const test = process.env.RETROHUB_GH
  // Dossier RETRO HUB de test : jamais de publication réelle.
  if (process.env.RETROHUB_HOME && !test) return reject(new UserError('SHARE_FAILED', 'Le partage est coupé pendant les essais.'))
  const installed = join(process.env.ProgramFiles ?? 'C:\\Program Files', 'GitHub CLI', 'gh.exe')
  const [tool, ...first] = test ? test.split('|') : [existsSync(installed) ? installed : 'gh']
  const child = spawn(tool!, [...first, 'api', '--method', method, path, ...(body ? ['--input', '-'] : [])], { windowsHide: true, timeout: 90_000, env: { ...process.env, GH_PROMPT_DISABLED: '1' } })
  let out = ''
  let problem = ''
  child.stdout.setEncoding('utf8').on('data', (d: string) => { out += d })
  child.stderr.setEncoding('utf8').on('data', (d: string) => { problem += d })
  child.once('error', () => reject(new UserError('NO_GITHUB', 'Le lien a besoin de l’outil gratuit GitHub CLI (cli.github.com), connecté à votre compte GitHub.')))
  child.once('close', (code) => {
    if (code === 0) { try { resolve(out.trim() ? JSON.parse(out) as Json : {}) } catch { reject(new Error('Réponse illisible de GitHub.')) } return }
    if (code === 4 || /gh auth login/i.test(problem)) return reject(new UserError('NO_GITHUB', 'GitHub CLI n’est pas connecté. Lancez « gh auth login » dans un terminal, puis réessayez.'))
    reject(new HttpError(Number(/HTTP (\d{3})/.exec(problem)?.[1] ?? 0), problem.trim().slice(0, 300)))
  })
  child.stdin.on('error', () => {})
  child.stdin.end(body ? JSON.stringify(body) : undefined)
})

export interface SharedFile { name: string; data: string | Buffer }

export class ProfileSharer {
  private queue: Promise<unknown> = Promise.resolve()
  constructor(private readonly api: Api = githubApi, private readonly pause = 2000) {}

  /** Publie le dossier d'un profil et rend son adresse. */
  publish(slug: string, files: (address: string) => SharedFile[]): Promise<string> { return this.exclusive(() => this.put(slug, files)) }
  /** Retire le dossier d'un profil. */
  withdraw(slug: string): Promise<void> {
    return this.exclusive(async () => {
      const { repo, branch } = await this.open(false) ?? {}
      if (repo && branch) await this.commit(repo, branch, await this.me(), async (base) => {
        const tree = await this.api('GET', `${repo}/git/trees/${base}?recursive=1`)
        return (tree.tree as { path: string; type: string }[]).filter((f) => f.type === 'blob' && f.path.startsWith(`${slug}/`)).map((f) => ({ path: f.path, mode: '100644', type: 'blob', sha: null }))
      })
    })
  }

  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(work, work).catch((error: unknown) => {
      if (error instanceof HttpError) throw new UserError('SHARE_FAILED', error.status ? `GitHub a refusé la mise à jour du profil (${error.status}).` : 'GitHub ne répond pas. Vérifiez votre connexion internet.')
      throw error
    })
    this.queue = result.catch(() => {})
    return result
  }

  private async optional(path: string): Promise<Json | null> {
    try { return await this.api('GET', path) } catch (error) { if (error instanceof HttpError && error.status === 404) return null; throw error }
  }
  /** Adresse anonyme de GitHub : la vraie adresse e-mail n'apparaît jamais dans le dépôt. */
  private async me(): Promise<{ login: string; author: Json }> {
    const { login, id } = await this.api('GET', 'user')
    return { login: String(login), author: { name: String(login), email: `${String(id)}+${String(login)}@users.noreply.github.com` } }
  }

  private async open(create: boolean): Promise<{ repo: string; branch: string } | null> {
    const { login, author } = await this.me()
    const repo = `repos/${login}/${SHARE_REPO}`
    let info = await this.optional(repo)
    if (!info && !create) return null
    if (info && info.description !== MARK) throw new UserError('SHARE_FAILED', `Un dépôt « ${SHARE_REPO} » qui n’a pas été créé par RETRO HUB existe déjà sur votre GitHub.`)
    info ??= await this.api('POST', 'user/repos', { name: SHARE_REPO, description: MARK, private: false, has_issues: false, has_wiki: false, has_projects: false })
    const branch = String(info.default_branch ?? 'main')
    if (create && !await this.optional(`${repo}/contents/.nojekyll`)) {
      await this.api('PUT', `${repo}/contents/.nojekyll`, { message: 'Profil RETRO HUB', content: '', branch, author, committer: author })
    }
    return { repo, branch }
  }

  /** Un seul enregistrement, sans passé : les anciennes statistiques ne s'empilent pas dans l'historique. */
  private async commit(repo: string, branch: string, { author }: { author: Json }, entries: (base: string) => Promise<Json[]>): Promise<void> {
    const head = await this.api('GET', `${repo}/git/ref/heads/${branch}`)
    const current = await this.api('GET', `${repo}/git/commits/${(head.object as Json).sha as string}`)
    const base = (current.tree as Json).sha as string
    const tree = await entries(base)
    if (!tree.length) return
    const made = await this.api('POST', `${repo}/git/trees`, { base_tree: base, tree })
    const commit = await this.api('POST', `${repo}/git/commits`, { message: 'Profil RETRO HUB', tree: made.sha, parents: [], author, committer: author })
    await this.api('PATCH', `${repo}/git/refs/heads/${branch}`, { sha: commit.sha, force: true })
  }

  private async put(slug: string, files: (address: string) => SharedFile[]): Promise<string> {
    const me = await this.me()
    const { repo, branch } = (await this.open(true))!
    let site = await this.optional(`${repo}/pages`)
    for (let attempt = 0; !site; attempt++) {
      // Un dépôt tout neuf met parfois quelques secondes à accepter la création de son site.
      try { site = await this.api('POST', `${repo}/pages`, { source: { branch, path: '/' } }) } catch (error) {
        if (attempt >= 3) throw error
        await new Promise((done) => setTimeout(done, this.pause))
        site = await this.optional(`${repo}/pages`)
      }
    }
    const address = `${String(site.html_url ?? `https://${me.login.toLowerCase()}.github.io/${SHARE_REPO}/`).replace(/^http:/, 'https:').replace(/\/?$/, '/')}${slug}/`
    await this.commit(repo, branch, me, async () => {
      const tree: Json[] = [{ path: 'README.md', mode: '100644', type: 'blob', content: README }]
      for (const { name, data } of files(address)) {
        const path = `${slug}/${name}`
        if (typeof data === 'string') tree.push({ path, mode: '100644', type: 'blob', content: data })
        else tree.push({ path, mode: '100644', type: 'blob', sha: (await this.api('POST', `${repo}/git/blobs`, { content: data.toString('base64'), encoding: 'base64' })).sha })
      }
      return tree
    })
    return address
  }
}
