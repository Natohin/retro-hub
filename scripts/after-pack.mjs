// Écrit la liste exacte des fichiers du programme. Le désinstallateur n'efface que ceux-là :
// le modèle standard viderait tout le dossier, avec les jeux et sauvegardes qui s'y trouveraient.
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'

export default function afterPack({ appOutDir, packager }) {
  const entries = readdirSync(appOutDir, { recursive: true, withFileTypes: true }).map((e) => ({ dir: e.isDirectory(), path: relative(appOutDir, join(e.parentPath, e.name)) }))
  // Ajoutés par electron-builder après cette étape.
  const files = [...new Set([...entries.filter((e) => !e.dir).map((e) => e.path), 'resources\\elevate.exe', 'resources\\app-update.yml', 'uninstallerIcon.ico'])]
  const folders = entries.filter((e) => e.dir).map((e) => e.path).sort((a, b) => b.length - a.length)
  const quote = (path) => `"$INSTDIR\\${path.replaceAll('$', '$$$$')}"`
  const target = join(packager.projectDir, 'release', 'installer-files.nsh')
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, `\uFEFF!macro removeProgramFiles\n${files.map((f) => `  Delete ${quote(f)}`).join('\n')}\n${folders.map((f) => `  RMDir ${quote(f)}`).join('\n')}\n!macroend\n`)
}
