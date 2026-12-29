/** Version de l'interface proposée aux plugins. À augmenter seulement si un ancien plugin cesserait de fonctionner. */
export const PLUGIN_API = 1

export const PERMISSIONS = {
  'library:read': ['Lire la liste des jeux', 'Titres, consoles, temps de jeu et favoris du profil actif. Jamais l’emplacement des fichiers.'],
  'library:write': ['Modifier les fiches des jeux', 'Titre, année, éditeur, genre et description. Ne peut ni retirer un jeu ni toucher à un fichier.'],
  events: ['Savoir quand vous jouez', 'Prévenu au début et à la fin de chaque partie.'],
  notifications: ['Afficher des notifications', 'Dans la cloche de RETRO HUB.'],
  storage: ['Garder ses propres données', 'Jusqu’à 1 Mo dans la base de RETRO HUB, effacé avec le plugin.']
} as const satisfies Record<string, readonly [string, string]>
export type Permission = keyof typeof PERMISSIONS

export interface PluginManifest {
  id: string
  name: string
  version: string
  author: string
  description: string
  main: string
  permissions: Permission[]
  requires: { id: string; version: string }[]
  commands: { id: string; title: string }[]
}

export interface PluginInfo extends PluginManifest {
  enabled: boolean
  running: boolean
  /** Identifie exactement les fichiers vus par l'utilisateur au moment où il accepte. */
  fingerprint: string
  /** Raison de la dernière désactivation automatique. */
  error: string
  /** Dépendances absentes, trop anciennes ou désactivées. */
  missing: string[]
}
/** Dossier présent dans plugins/ mais inutilisable. */
export interface BrokenPlugin { folder: string; problem: string }
export interface PluginList { plugins: PluginInfo[]; broken: BrokenPlugin[] }

export interface PluginDraft extends PluginManifest {
  source: string
  /** Version déjà installée, qui serait remplacée. */
  installed: string | null
}
