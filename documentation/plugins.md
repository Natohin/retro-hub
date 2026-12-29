# Écrire un plugin

Un plugin est un dossier (ou un ZIP) contenant `plugin.json` et du JavaScript. Partez de `plugins-exemples/jeu-au-hasard`.

```json
{ "api": 1, "id": "mon-plugin", "name": "Mon plugin", "version": "1.0.0", "author": "Moi", "description": "…",
  "main": "main.js", "permissions": ["library:read"], "requires": [{ "id": "autre-plugin", "version": "1.2" }],
  "commands": [{ "id": "bonjour", "title": "Dire bonjour" }] }
```

`main.js` est un module ; il peut importer d'autres fichiers `.js` du dossier. L'objet `retrohub` est disponible partout :

| Fonction | Autorisation |
| --- | --- |
| `retrohub.command(id, fonction)` : appelée par le bouton ; le texte renvoyé est affiché | aucune |
| `await retrohub.games()` : liste des jeux, sans les chemins | `library:read` |
| `await retrohub.updateGame(id, { title, year, publisher, genre, description })` | `library:write` |
| `retrohub.on('game-started' ou 'game-finished', fonction)` | `events` |
| `await retrohub.notify(titre, texte)` : cinq par minute | `notifications` |
| `await retrohub.storage.get(clé)` et `.set(clé, valeur)` : 1 Mo en tout | `storage` |

Limites : 200 fichiers et 10 Mo, extensions `.js`, `.mjs`, `.json`, `.md` et `.txt`. Une commande ou un événement qui dure plus de 30 secondes est considéré comme bloqué. Il n'y a ni réseau, ni fichiers, ni fenêtre.
