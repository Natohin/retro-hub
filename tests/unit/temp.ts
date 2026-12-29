import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach } from 'vitest'
import { Library } from '../../src/main/core/database'

const cleanups: (() => void)[] = []
afterEach(() => { cleanups.splice(0).reverse().forEach((clean) => clean()) })

export function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'retrohub-test-'))
  cleanups.push(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))
  return dir
}
export function tempLibrary(dir: string): Library {
  const library = new Library(join(dir, 'test.db'))
  cleanups.push(() => library.close())
  return library
}
