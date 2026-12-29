import { appendFileSync, existsSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'

let file: string | null = null

export function openLog(home: string): void {
  file = join(home, 'logs', 'retrohub.log')
  if (existsSync(file) && statSync(file).size > 1_000_000) renameSync(file, `${file}.1`)
}

export function log(message: string, error?: unknown): void {
  const detail = error instanceof Error ? ` ${error.stack ?? error.message}` : error === undefined ? '' : ` ${String(error)}`
  const line = `${new Date().toISOString()} ${message}${detail}\n`
  // Un journal inaccessible ne doit jamais faire tomber l'application.
  try { if (file) appendFileSync(file, line) } catch { /* ignoré */ }
}
