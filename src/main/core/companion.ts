import { spawn, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

const NAME = /^partie-[0-9a-f]{12}\.exe$/

/**
 * Copie le compagnon hors du programme : il survit à RETRO HUB pendant une partie,
 * et un fichier en cours d'utilisation empêcherait une mise à jour de s'installer.
 */
export function placeCompanion(source: string, folder: string): string | null {
  try {
    const data = readFileSync(source)
    const name = `partie-${createHash('sha256').update(data).digest('hex').slice(0, 12)}.exe`
    mkdirSync(folder, { recursive: true })
    const target = join(folder, name)
    if (!existsSync(target) || !readFileSync(target).equals(data)) writeFileSync(target, data)
    for (const old of readdirSync(folder)) if (NAME.test(old) && old !== name) try { rmSync(join(folder, old)) } catch { /* une ancienne partie l'utilise encore */ }
    return target
  } catch { return null }
}

/** Dialogue avec le compagnon d'une partie (src/native/partie.cs). */
export class Companion {
  private readonly child: ChildProcess
  private waiting: { answer: string; done: (value: string | null) => void }[] = []
  ready = false

  /** « original » : volume que Windows gardait avant la partie, s'il est déjà connu. */
  constructor(exe: string, pid: number, original: number | null, private readonly onLine: (verb: string, value: string) => void) {
    this.child = spawn(exe, [String(pid), ...(original === null ? [] : [String(original)])], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, detached: true })
    this.child.unref()
    this.child.on('error', () => this.end())
    this.child.on('exit', () => this.end())
    this.child.stdin!.on('error', () => {})
    createInterface({ input: this.child.stdout! }).on('line', (line) => {
      const [, verb = '', value = ''] = /^(\S+) ?(.*)$/.exec(line) ?? []
      if (verb === 'ready') this.ready = true
      const index = this.waiting.findIndex((w) => w.answer === verb)
      if (index >= 0) this.waiting.splice(index, 1)[0]!.done(value)
      this.onLine(verb, value)
    })
  }

  private end(): void {
    this.ready = false
    for (const { done } of this.waiting.splice(0)) done(null)
  }
  tell(order: string): void { if (this.child.exitCode === null && this.child.stdin!.writable) this.child.stdin!.write(`${order}\n`) }
  /** Envoie un ordre et attend la réponse qui commence par « answer » ; null si rien ne vient. */
  ask(order: string, answer: string): Promise<string | null> {
    if (!this.ready) return Promise.resolve(null)
    return new Promise((resolve) => {
      const item = { answer, done: (value: string | null) => { clearTimeout(timer); resolve(value) } }
      const timer = setTimeout(() => { this.waiting = this.waiting.filter((w) => w !== item); resolve(null) }, 3000)
      this.waiting.push(item)
      this.tell(order)
    })
  }
}
