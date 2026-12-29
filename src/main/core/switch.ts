import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { basename, join } from 'node:path'

/** Numéro du jeu, tel qu'il est écrit entre crochets dans le nom du fichier. */
export const switchTitleId = (path: string): string | null => /\[(01[0-9a-f]{14})\]/i.exec(basename(path))?.[1]?.toUpperCase() ?? null

/** Mises à jour et extensions : leur numéro diffère de celui du jeu dans ses 13 derniers bits. Elles ne se lancent pas seules. */
export const isSwitchAddOn = (path: string): boolean => {
  // Morceau de mod portant l'extension d'un jeu.
  if (basename(path).toLowerCase() === 'exefs.nsp') return true
  const id = switchTitleId(path)
  return id !== null && (parseInt(id.slice(-4), 16) & 0x1fff) !== 0
}

/** Sauvegarde d'un jeu : nand/user/save/0000000000000000/<utilisateur>/<numéro>. */
export async function switchSaveFolders(root: string, path: string): Promise<string[]> {
  const id = switchTitleId(path)
  const users = join(root, '0'.repeat(16))
  if (!id || !existsSync(users)) return []
  return (await readdir(users, { withFileTypes: true })).filter((e) => e.isDirectory())
    .map((e) => join(users, e.name, id)).filter((folder) => existsSync(folder))
}
