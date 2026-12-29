import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { FolderWatcher } from '../../src/main/core/watcher'
import { tempDir } from './temp'

let watcher: FolderWatcher
afterEach(() => watcher.close())
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))

it('prévient une fois les écritures terminées, dossiers déplacés compris', async () => {
  const dir = tempDir()
  const seen = vi.fn(async () => {})
  watcher = new FolderWatcher(seen, (path) => path.endsWith('.gba'), 150)
  watcher.follow([dir, join(dir, 'absent')])
  const file = join(dir, 'jeu.gba')
  for (let i = 0; i < 5; i++) { writeFileSync(file, 'x'.repeat(i + 1)); await pause(60) }
  expect(seen).not.toHaveBeenCalled()
  await vi.waitFor(() => expect(seen).toHaveBeenCalledTimes(1), 3000)
  expect(seen).toHaveBeenCalledWith([dir])
  writeFileSync(join(dir, 'partie.sav'), 'x')
  await pause(500)
  expect(seen).toHaveBeenCalledTimes(1)
  const other = join(tempDir(), 'lot.v1'); mkdirSync(other); writeFileSync(join(other, 'b.gba'), 'x')
  renameSync(other, join(dir, 'lot.v1'))
  await vi.waitFor(() => expect(seen).toHaveBeenCalledTimes(2), 3000)
  watcher.follow([])
  writeFileSync(join(dir, 'c.gba'), 'x')
  await pause(500)
  expect(seen).toHaveBeenCalledTimes(2)
})
