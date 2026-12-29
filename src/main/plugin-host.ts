import { extname } from 'node:path'
import { randomUUID } from 'node:crypto'
import { session, WebContentsView } from 'electron'
import type { PluginHost, PluginRuntime } from './core/plugins'

const START_TIMEOUT = 10_000
const ANSWER_TIMEOUT = 30_000
const MAX_CALLS_PER_SECOND = 500
const CSP = "default-src 'none'; script-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'"

interface Answer { id: number; ok: boolean; value?: unknown; message?: string }

/**
 * Un processus par plugin, dans le bac à sable de Chromium : ni Node.js, ni fichiers, ni réseau.
 * Les fichiers viennent de la mémoire : ce qui s'exécute est exactement ce qui a été vérifié.
 */
export class SandboxHost implements PluginHost {
  /** Sans cette référence, le ramasse-miettes peut détruire la vue ou sa session en plein démarrage. */
  private readonly alive = new Set<object>()

  constructor(private readonly preload: string) {}

  async start(...[id, main, files, call, onFault, onError]: Parameters<PluginHost['start']>): Promise<PluginRuntime> {
    // Session en mémoire, jamais partagée avec l'interface ni avec un autre plugin.
    const private_ = session.fromPartition(`plugin-${id}-${randomUUID()}`)
    const origin = `rh-plugin://${id}`
    private_.setPermissionRequestHandler((_wc, _p, done) => done(false))
    private_.setPermissionCheckHandler(() => false)
    private_.webRequest.onBeforeRequest((request, done) => done({ cancel: !request.url.startsWith(`${origin}/`) }))
    // WebRTC échappe à webRequest : il ne lui reste qu'un proxy qui n'existe pas.
    await private_.setProxy({ mode: 'fixed_servers', proxyRules: 'http://127.0.0.1:1', proxyBypassRules: '<-loopback>' })
    private_.on('will-download', (event) => event.preventDefault())
    private_.protocol.handle('rh-plugin', (request) => {
      const { hostname, pathname } = new URL(request.url)
      const name = decodeURIComponent(pathname.slice(1))
      const headers = (type: string): Record<string, string> => ({ 'content-type': `${type}; charset=utf-8`, 'content-security-policy': CSP, 'x-content-type-options': 'nosniff', 'x-dns-prefetch-control': 'off' })
      if (hostname === id && name === '') return new Response(`<!doctype html><script type="module" src="/${encodeURI(main)}"></script>`, { headers: headers('text/html') })
      const data = hostname === id ? files.get(name) : undefined
      const type = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' }[extname(name)]
      return data && type ? new Response(new Uint8Array(data), { headers: headers(type) }) : new Response(null, { status: 404 })
    })

    const view = new WebContentsView({
      webPreferences: { preload: this.preload, session: private_, sandbox: true, contextIsolation: true, nodeIntegration: false, webgl: false, backgroundThrottling: false, disableDialogs: true }
    })
    const contents = view.webContents
    const kept = { view, session: private_ }
    this.alive.add(kept)
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    contents.on('will-navigate', (event) => event.preventDefault())
    contents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')

    let stopped = false
    let starting = true
    let startError = ''
    let nextId = 1
    let second = 0
    let calls = 0
    const waiting = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }>()
    const stop = (reason = 'Plugin arrêté.'): void => {
      if (stopped) return
      stopped = true
      for (const w of waiting.values()) { clearTimeout(w.timer); w.reject(new Error(reason)) }
      waiting.clear()
      this.alive.delete(kept)
      // Un script bloqué dans une boucle n'obéirait pas à une fermeture normale.
      if (!contents.isDestroyed()) { contents.forcefullyCrashRenderer(); contents.close() }
    }
    const fault = (message: string): void => { if (!stopped) { stop(`${message} Il a été désactivé.`); onFault(message) } }
    const request = (kind: 'command' | 'event', name: string, payload?: unknown): Promise<unknown> => new Promise((resolve, reject) => {
      if (stopped) { reject(new Error('Plugin arrêté')); return }
      const request_ = nextId++
      waiting.set(request_, { resolve, reject, timer: setTimeout(() => fault('Il ne répond plus.'), ANSWER_TIMEOUT) })
      contents.send('plugin:request', { id: request_, kind, name, payload })
    })

    contents.ipc.on('plugin:answer', (_event, answer: Answer) => {
      const entry = waiting.get(answer?.id)
      if (!entry) return
      waiting.delete(answer.id)
      clearTimeout(entry.timer)
      if (answer.ok) entry.resolve(answer.value)
      else entry.reject(new Error(String(answer.message)))
    })
    contents.ipc.handle('plugin:call', async (_event, method: unknown, args: unknown) => {
      const now = Math.floor(Date.now() / 1000)
      if (now !== second) { second = now; calls = 0 }
      if (++calls > MAX_CALLS_PER_SECOND) { fault('Il envoie trop de demandes.'); return { ok: false, message: 'Trop de demandes' } }
      try { return { ok: true, value: await call(String(method), Array.isArray(args) ? args : []) } } catch (error) { return { ok: false, message: (error as Error).message } }
    })
    contents.on('render-process-gone', () => fault('Il s’est arrêté brutalement.'))
    contents.on('console-message', (event) => {
      if (event.level !== 'error') return
      const uncaught = event.message.startsWith('Uncaught')
      if (starting && (uncaught || event.message.startsWith('Failed to load'))) startError ||= event.message
      else if (!starting && uncaught) onError(event.message)
    })

    let timer: NodeJS.Timeout | undefined
    try {
      await Promise.race([
        contents.loadURL(`${origin}/`),
        new Promise((_resolve, reject) => { timer = setTimeout(() => reject(new Error('Il ne répond pas au démarrage.')), START_TIMEOUT) })
      ])
      if (startError) throw new Error(startError)
    } catch (error) {
      stop()
      throw error
    } finally { clearTimeout(timer) }
    starting = false
    return {
      stop: () => stop(),
      run: (command) => request('command', command),
      emit: (event, payload) => { request('event', event, payload).catch((error: Error) => { if (!stopped) onError(error.message) }) }
    }
  }
}
