// Seul pont entre un plugin isolé et RETRO HUB. Les autorisations sont vérifiées de l'autre côté.
import { contextBridge, ipcRenderer } from 'electron'

type Handler = (payload?: unknown) => unknown
const commands = new Map<string, Handler>()
const listeners = new Map<string, Handler[]>()

async function call(method: string, ...args: unknown[]): Promise<unknown> {
  const answer = (await ipcRenderer.invoke('plugin:call', method, args)) as { ok: boolean; value?: unknown; message?: string }
  if (!answer.ok) throw new Error(answer.message)
  return answer.value
}

ipcRenderer.on('plugin:request', async (_event, request: { id: number; kind: 'command' | 'event'; name: string; payload?: unknown }) => {
  try {
    if (request.kind === 'event') {
      for (const listener of listeners.get(request.name) ?? []) await listener(request.payload)
      ipcRenderer.send('plugin:answer', { id: request.id, ok: true })
      return
    }
    const command = commands.get(request.name)
    if (!command) throw new Error(`commande « ${request.name} » non définie`)
    const value = await command()
    ipcRenderer.send('plugin:answer', { id: request.id, ok: true, value: typeof value === 'string' ? value : undefined })
  } catch (error) {
    ipcRenderer.send('plugin:answer', { id: request.id, ok: false, message: String((error as Error)?.message ?? error) })
  }
})

// Première barrière ; la vraie coupure du réseau est faite dans plugin-host.ts.
contextBridge.executeInMainWorld({ func: () => { for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'WebTransport']) Reflect.deleteProperty(globalThis, name) } })

contextBridge.exposeInMainWorld('retrohub', {
  api: 1,
  games: () => call('games'),
  updateGame: (id: number, changes: unknown) => call('updateGame', id, changes),
  notify: (title: string, body?: string) => call('notify', title, body ?? ''),
  storage: { get: (key: string) => call('storageGet', key), set: (key: string, value: unknown) => call('storageSet', key, value) },
  command: (id: string, run: Handler) => { commands.set(String(id), run) },
  on: (event: string, listener: Handler) => { listeners.set(String(event), [...(listeners.get(String(event)) ?? []), listener]) }
})
