# Architecture

**Electron + TypeScript + React + SQLite.** Tauri serait plus léger mais demande Rust ; .NET et Python rendent une interface très personnalisée plus longue à réaliser ou à distribuer. SQLite est celui de Node.js (`node:sqlite`), sans module natif à compiler.

| Emplacement | Rôle |
| --- | --- |
| `src/shared` | Types, contrat entre processus (`api.ts`), consoles, modèles d'émulateurs, filtres et tris |
| `src/main/core` | Logique sans Electron, donc testable : base, détection, scan, lancement, configuration |
| `src/main/handlers.ts` | Validation des demandes de l'interface et boîtes de dialogue |
| `src/main/index.ts` | Démarrage, fenêtre, sécurité |
| `src/main/live.ts`, `src/renderer/overlay.tsx` | Partie en cours et menu affiché par-dessus le jeu |
| `src/native/partie.cs` | Programme compagnon : volume par application, pause, touches, manette. Compilé par `scripts/native.mjs` avec le compilateur C# de Windows |
| `src/main/plugin-host.ts` | Exécution isolée des plugins |
| `src/preload` | Ponts vers l'interface (`index.ts`) et vers les plugins (`plugin.ts`) |
| `src/renderer` | Interface |

L'interface est isolée (sandbox, aucune API Node, navigation bloquée). Les émulateurs sont lancés sans interpréteur de commandes : un nom de fichier ne peut pas injecter d'argument.

Pour modifier la base, ajoutez une entrée à la fin de `MIGRATIONS` dans `database.ts`. Une copie de la base est faite avant chaque mise à niveau.

`saves.ts` gère les copies : chaque fichier est comparé par empreinte SHA-256, l'empreinte de l'ensemble est gardée en base, et rien n'est restauré si l'une d'elles ne correspond plus.

## Réglages des émulateurs

`src/shared/tuning-drivers.ts` décrit chaque émulateur : ses fichiers, ses options, ses préréglages et ses raccourcis. Une option n'y entre que si son nom et ses valeurs ont été vérifiés dans le code source de l'émulateur. Pour en ajouter une, ou un émulateur, complétez ce catalogue.

`tuning.ts` calcule les valeurs (global, émulateur, jeu, profil), modifie seulement les lignes concernées au lancement, puis rend les anciennes. Le journal `database/reglages-en-cours.json` permet de le faire après une coupure. Une ligne changée entre-temps par l'utilisateur est laissée telle quelle ; celles qu'une action du menu a pu changer (`touches`) sont toujours rendues.

DeSmuME lit `%LOCALAPPDATA%\DeSmuME` au lieu de son dossier quand il tourne depuis un dossier temporaire : ne l'essayez pas depuis `%TEMP%`.

## Manettes

`src/native/manettes.cs` lit les manettes avec SDL 3 (`src/native/sdl`, version officielle) et envoie leur état ligne par ligne. `RETROHUB_PADS` le remplace pendant les tests (`tests/fakes`).

- `src/shared/pads.ts` : manettes émulées, commandes, correspondances de départ, profils. Aucun nom d'émulateur dans l'interface.
- `src/main/core/pad-writers.ts` : une entrée de `PAD_WRITERS` par émulateur traduit un profil en lignes de son fichier. Les noms et numéros viennent du code source de chaque émulateur. Pour en ajouter un, ajoutez une entrée.
- `src/main/core/pads.ts` : choix de la manette et du profil, suivi pendant la partie. Les lignes passent par `tuning.ts`, qui les rend à la fin.
- `src/shared/pointer.ts` : angles de la Wiimote qui annulent le calcul de la bibliothèque KPAD de Nintendo.

`npm run essai` prépare dans `release/essai` une version à copier, avec son propre dossier de données. Elle n'est ni installée ni publiée.

## Modding

- `patches.ts` : un format de patch est une entrée de `FORMATS` (reconnaître, décrire, appliquer). `archive.ts` lit les ZIP et refuse les chemins qui sortent du dossier.
- `mods.ts` : tout est vérifié avant la première écriture. Chaque fichier posé est noté en base **avant** d'être écrit, avec la copie de l'original ; un échec ou une coupure est annulé, au besoin au démarrage suivant.

`installed.ts` lit les mods et codes que l'utilisateur a déjà mis dans Eden et Lime3DS. Rien n'est copié en base : l'émulateur reste la seule source.

## Plugins

Chaque plugin tourne dans son propre processus Chromium en bac à sable, sans Node.js, avec une session en mémoire dont le réseau est coupé. Il ne parle qu'à `PluginManager.dispatch`, où chaque autorisation est vérifiée. L'accord de l'utilisateur est lié à l'empreinte des fichiers, et ce sont ces fichiers, déjà en mémoire, qui sont exécutés.

## Installateur

Le modèle standard d'electron-builder vide tout le dossier d'installation à la désinstallation et à chaque mise à jour. `scripts/installer.nsh` le remplace par la liste exacte des fichiers du programme, écrite par `scripts/after-pack.mjs`. Ne retirez pas cette protection : RETRO HUB peut être installé dans le dossier qui contient les données. `npm run test:installer` la vérifie.

## Publier une mise à jour

Augmentez `version` dans `package.json`, écrivez `documentation/notes/<version>.txt`, lancez `scripts\build.cmd installer`, faites passer les tests, puis lancez `npm run publier` : le code et une « release » contenant l'installateur et `latest.json` partent sur GitHub, où RETRO HUB cherche ses mises à jour. `npm run test:update` vérifie le remplacement réel. L'installateur n'est pas signé : cela demande un certificat payant.

## Ajouter une console sans recompiler

`config/platforms/gamegear.json`, puis redémarrez :

```json
{ "id": "gamegear", "name": "Game Gear", "short": "GG", "maker": "Sega", "color": "#3f7fbf",
  "extensions": ["gg"], "sharedExtensions": [], "folders": ["game gear"], "archives": true }
```

## Ajouter un modèle d'émulateur sans recompiler

`config/emulators/exemple.json`. `executables` contient des expressions régulières :

```json
{ "id": "exemple", "name": "Exemple", "executables": ["^exemple\\.exe$"], "args": "{rom}", "platforms": ["gamegear"] }
```

## Ajouter un thème sans recompiler

`config/themes/exemple.json`. Les couleurs absentes reprennent celles du thème par défaut :

```json
{ "id": "exemple", "name": "Exemple", "colors": { "bg": "#101010", "bar": "#202020", "card": "#181818", "raised": "#2c2c2c",
  "line": "#3a3a3a", "text": "#f0f0f0", "muted": "#a8a8a8", "accent": "#ffb040", "solid": "#8a5a12" } }
```

## Feuille de route

1. **Base fonctionnelle** : faite.
2. **Personnalisation** : faite. Profils, sauvegardes, statistiques, thèmes, catégories, raccourcis.
3. **Modding Studio** : faite. Patches, packs de fichiers, profils, dépendances, retour à l'original.
4. **Extensions et optimisation** : faite. Plugins isolés, entretien de la base, mises à jour, installateur.
