# RETRO HUB

Bibliothèque de jeux rétro pour Windows : vos jeux, classés par console, lancés avec vos propres émulateurs, avec copies de sécurité de vos sauvegardes, réglages et profils par émulateur et par jeu, menu en jeu, Modding Studio et plugins isolés. RETRO HUB ne fournit ni jeu, ni BIOS, ni émulateur, et n'en télécharge pas.

## Installer

Téléchargez `RETRO-HUB-Setup-….exe` dans la [dernière version](https://github.com/Natohin/retro-hub/releases/latest), puis lancez-le. Windows signale un éditeur inconnu, car l'installateur n'est pas signé.

## Lancer

Utilisez le raccourci **RETRO HUB** du Bureau, ou double-cliquez sur `RETRO HUB.exe` dans ce dossier. `Lancer RETRO HUB.cmd` ouvre la dernière version compilée dans `release`.

Pour un autre PC : `release\RETRO-HUB-Setup-4.10.0.exe`. Windows signale un éditeur inconnu, car l'installateur n'est pas signé. Désinstaller retire seulement les fichiers du programme : jeux, sauvegardes, base et réglages restent.

| Besoin | Commande |
| --- | --- |
| Développer (rechargement à chaud) | `scripts\dev.cmd` |
| Tester et compiler dans `release\win-unpacked` | `scripts\build.cmd` |
| Créer aussi l'installateur | `scripts\build.cmd installer` |
| Publier la version sur GitHub (après les tests) | `npm run publier` |
| Tests unitaires | `npm test` |
| Tests de la vraie application | `npm run test:e2e` |
| Test de l'installateur (après compilation) | `npm run test:installer` |

Node.js 24 ou plus récent est nécessaire pour développer et compiler, pas pour utiliser la version compilée.

## Dossiers

| Dossier | Contenu |
| --- | --- |
| `games`, `saves` | Vos jeux et vos copies de sécurité (déplaçables, voir Paramètres) |
| `emulators` | Vos émulateurs, si vous voulez les garder ici |
| `database` | Base SQLite et jaquettes choisies |
| `config` | Réglages, thèmes, fonds, consoles et modèles d'émulateurs ajoutés |
| `logs` | Journaux |
| `mods` | Mods importés, copies modifiées des jeux et fichiers d'origine remplacés |
| `plugins` | Plugins installés |
| `src`, `tests`, `scripts`, `assets`, `documentation` | Code du projet |

Pour sauvegarder RETRO HUB, fermez-le puis copiez `database`, `config`, `saves`, `mods` et `plugins`.

## Documentation

- [Guide d'utilisation](documentation/guide-utilisation.md)
- [Dépannage](documentation/depannage.md)
- [Écrire un plugin](documentation/plugins.md)
- [Architecture, extensions et feuille de route](documentation/architecture.md)

Licence MIT.
