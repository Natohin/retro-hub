# Guide d'utilisation

## 1. Ajouter des jeux

Avec le bouton **+** en haut de la fenêtre :

- **Ajouter des fichiers** : un ou plusieurs jeux précis.
- **Surveiller un dossier** : tout le dossier et ses sous-dossiers, repris à chaque scan.
- **Scanner mes dossiers** : le dossier `games` et tous les dossiers surveillés.

Vous pouvez aussi déposer des fichiers ou dossiers dans la fenêtre.

La console est reconnue par l'extension, puis par l'en-tête du fichier, puis par le nom du dossier. Pour les formats ambigus (`.chd`, `.7z`, arcade en `.zip`), rangez les jeux dans un dossier portant le nom de la console : `games\ps2`, `games\dreamcast`, `games\arcade`. Une image disque non identifiée apparaît dans **Consoles > Les classer**.

Une jaquette est reprise automatiquement si une image du même nom se trouve à côté du jeu, ou dans un sous-dossier `covers`, `images`, `boxart` ou `jaquettes`.

## 2. Configurer un émulateur

1. Installez l'émulateur depuis son site officiel.
2. Ouvrez **Émulateurs**, puis **Ajouter un émulateur** ou **Détecter**.
3. Vérifiez les consoles et les arguments, cliquez sur **Tester la configuration**, puis enregistrez.

Le test vérifie l'exécutable, les arguments et les cœurs ; il ne garantit pas qu'un jeu donné fonctionne. **RetroArch** demande un cœur (`.dll`) pour chaque console.

| Repère | Remplacé par |
| --- | --- |
| `{rom}` | chemin complet du jeu |
| `{romName}` | nom sans extension (MAME) |
| `{romFile}` | nom avec extension |
| `{romDir}` | dossier du jeu |
| `{core}` | cœur RetroArch de la console |
| `{emulatorDir}` | dossier de l'émulateur |

Chaque console a un émulateur par défaut ; un jeu peut en utiliser un autre dans ses paramètres.

## 3. Jouer

Cliquez sur une jaquette pour ouvrir le jeu, puis sur **Jouer**. Un double-clic le lance aussi. Un petit menu propose d'abord le volume, l'affichage et le profil (voir « Réglages et profils de jeu ») ; il se désactive dans **Paramètres**. Le temps de jeu correspond à la durée d'ouverture de l'émulateur. Vous pouvez fermer RETRO HUB pendant une partie : le jeu continue. Son temps est compté jusqu'au bout si vous rouvrez RETRO HUB avant de quitter le jeu ; sinon, il s'arrête à la fermeture de RETRO HUB.

`Échap` ferme le jeu sélectionné. Les autres raccourcis se modifient dans **Paramètres > Raccourcis**.

## 4. Sauvegardes

RETRO HUB cherche les sauvegardes portant le nom du jeu, à côté du jeu et dans les dossiers de sauvegardes indiqués pour l'émulateur (**Émulateurs > Modifier**). Pour une carte mémoire ou un dossier commun à plusieurs jeux (PS2, GameCube, PSP, 3DS, Switch…), ouvrez le jeu, cliquez sur **Sauvegardes**, puis **Associer un fichier** ou **un dossier**.

**Nintendo 3DS et Switch** : les émulateurs rangent ces sauvegardes par numéro de jeu, dans leur dossier `sdmc` (3DS) ou `nand\user\save` (Eden). RETRO HUB lit ce numéro dans le jeu 3DS, et entre crochets dans le nom du fichier Switch. Si l'émulateur n'avait jamais servi au moment de son ajout, indiquez ensuite ce dossier dans **Émulateurs > Modifier**. Les états instantanés (« savestates ») 3DS ne sont pas copiés.

- **Copier maintenant** crée une copie vérifiée, gardée jusqu'à ce que vous la supprimiez.
- Une **copie automatique** est faite après chaque partie si la sauvegarde a changé. Les plus anciennes sont élaguées (10 par jeu et par profil, réglable).
- **Restaurer** montre les fichiers concernés, demande confirmation et copie d'abord l'état actuel : une restauration peut donc toujours être annulée. Les fichiers créés depuis la copie ne sont pas supprimés.

Attention : restaurer une carte mémoire commune ramène en arrière tous les jeux qu'elle contient.

## 5. Profils, catégories, statistiques

Le rond en haut à droite change de profil. Chacun a ses favoris, son historique, ses catégories et son apparence. Les sauvegardes des émulateurs, elles, restent communes à tous les profils.

Créez vos catégories dans **Paramètres > Général**, puis rangez un jeu depuis ses paramètres. Chaque catégorie remplie devient une étagère de l'accueil.

## 6. Apparence

**Paramètres > Apparence** : thèmes, création d'un thème avec aperçu immédiat, image de fond, grille ou liste, animations et étagères de l'accueil.

## 7. Modding Studio

Ouvrez **Modding**, choisissez un jeu, puis **Ajouter un mod** (`.ips`, `.bps`, `.ups` ou `.zip`) ou **Ajouter un dossier**. Rien ne change avant **Appliquer ce profil**.

| Type | Effet |
| --- | --- |
| Patch | Appliqué à une **copie** du jeu. L'original n'est jamais modifié ; l'émulateur reçoit la copie. |
| Fichiers (textures…) | Posés dans le dossier que vous indiquez. Chaque fichier remplacé est d'abord copié, puis remis en place par **Revenir à l'original**. |

- Un **profil de mods** est une liste ordonnée de mods activés. Un jeu peut en avoir plusieurs, un seul est appliqué.
- **Vérifier la compatibilité** contrôle la version du jeu, les dépendances, l'ordre et les conflits. Le format IPS ne permet pas de contrôler la version du jeu.
- **Créer un patch** compare votre jeu à une version que vous avez modifiée et produit un `.bps`.
- Un jeu en `.zip` est accepté s'il est seul dans l'archive. Les formats `.chd`, `.7z`, `.cue`, `.rvz` ne peuvent pas être patchés, et la limite est de 512 Mo.
- Une copie modifiée peut avoir ses propres sauvegardes, rangées dans `mods\builds`. Elles sont conservées et incluses dans les copies de sécurité.

Un mod peut contenir `retrohub-mod.json` : `{ "id": "pack-hd", "name": "Pack HD", "version": "1.0", "author": "…", "description": "…", "requires": [{ "id": "base", "version": "1.0" }], "conflicts": ["autre"] }`. Les archives contenant un programme sont refusées.

### Mods et codes déjà dans vos émulateurs

La page **Modding** montre aussi, sous **Déjà dans…**, ce que vous aviez installé vous-même dans Eden et Lime3DS. L'interrupteur l'active ou le désactive pour le prochain lancement ; les fichiers restent dans l'émulateur, qui doit être fermé.

| Émulateur | Trouvé | Ce que fait l'interrupteur |
| --- | --- | --- |
| Eden | Dossiers de `load\<numéro du jeu>` et fichiers `cheat_…` | La même liste que la fenêtre des extensions d'Eden. Un dossier de codes s'active en entier |
| Lime3DS | Codes de `cheats`, un par un | Le repère `*lime3ds_enabled` du code |
| Lime3DS | Mod de `load\mods\<numéro du jeu>` | Le dossier est renommé en `.desactive`, car Lime3DS n'a pas d'autre moyen |

Les mêmes interrupteurs sont dans le menu qui s'ouvre avant de lancer le jeu.

Un élément signalé en rouge est présent mais ignoré par l'émulateur. **Ranger et activer** corrige l'emplacement quand il est certain. Les autres émulateurs ne sont pas encore lus.

## 8. Plugins

**Plugins > Installer un dossier** ou **un ZIP**. Un plugin installé reste désactivé jusqu'à ce que vous acceptiez ses autorisations. Il n'a accès ni à vos fichiers ni à Internet. S'il se bloque, plante, fait trois erreurs de suite ou si ses fichiers changent, il est désactivé et la raison est affichée.

Deux exemples sont dans `documentation\plugins-exemples`.

## 9. Maintenance et mises à jour

**Paramètres > Maintenance** vérifie et optimise la base, et en enregistre une copie.

Au démarrage, RETRO HUB regarde si une version plus récente est publiée sur son GitHub et la propose dans un message. **Mettre à jour maintenant** la télécharge, l'installe et rouvre RETRO HUB, sans passer par GitHub ; **Plus tard** garde un bandeau en haut de la page. Rien n'est téléchargé ni installé sans votre accord ; décochez **Rechercher au démarrage** pour qu'il ne contacte pas GitHub. Vous pouvez indiquer une autre **source**, un dossier ou une adresse `https://` contenant `latest.json` et l'installateur. L'installateur téléchargé est comparé à l'empreinte annoncée, puis lancé seulement quand vous le demandez. Cette empreinte détecte un fichier abîmé, pas une source malveillante : n'indiquez qu'une source de confiance.

## 10. Déplacer ses dossiers

Déplacez le dossier dans l'Explorateur, puis indiquez sa nouvelle place dans **Paramètres** (**Changer** ou **Dossier déplacé**). Titres, favoris et temps de jeu sont conservés.

RETRO HUB ne supprime jamais un fichier de jeu : **Retirer de la bibliothèque** n'enlève que la fiche.

## Ajout automatique et jaquettes

- **Jeux** : tout jeu copié dans `games` ou dans un dossier surveillé (**Paramètres > Général**) apparaît en quelques secondes, même s'il a été ajouté pendant que RETRO HUB était fermé.
- **Tout l'ordinateur** : à chaque démarrage, RETRO HUB cherche aussi sur tous les disques (**Paramètres > Général > Automatismes**). Un fichier n'est ajouté que si son contenu est bien celui d'un jeu. Windows, les caches et les fichiers des programmes installés sont ignorés, tout comme les exemplaires en double. Le format `.cia`, qui s'installe dans l'émulateur, et l'arcade ne sont pas cherchés ainsi.
- **Jeux compressés** : un jeu en `.zip`, `.7z` ou `.rar` s'affiche tout de suite. Si son émulateur n'ouvre pas les archives, il est décompressé au premier lancement dans `games\<console>`. L'archive d'origine reste en place ; vous pouvez la supprimer ensuite pour gagner de la place.
- **Émulateurs** : un émulateur connu, extrait dans `emulators` ou dans un dossier surveillé (**Émulateurs > Dossiers surveillés**), est ajouté avec ses consoles. Il ne remplace jamais votre émulateur par défaut. Une archive `.zip` ou `.7z` doit d'abord être extraite. RetroArch demande encore de choisir ses cœurs.
- **Jaquettes** : elles viennent de la base publique libretro-thumbnails, d'après le nom du jeu. Seuls la console et le nom de l'image sont transmis. Sans correspondance exacte, aucune image n'est mise : corrigez le titre puis cliquez sur **Chercher la jaquette**, ou choisissez une image. Une jaquette enlevée ne revient pas seule. Les jeux Switch et d'arcade ne sont pas couverts.
- Ces deux automatismes se désactivent dans **Paramètres > Général > Automatismes**.

## Réglages et profils de jeu

**Émulateurs > Réglages** montre les vraies options de chaque émulateur, lues dans son propre fichier. Chaque changement est enregistré aussitôt. La fiche d'un jeu a son bouton **Profils**.

Le réglage le plus précis l'emporte : tous les jeux, puis l'émulateur, puis le jeu, puis le profil choisi. Chaque jeu a quatre profils de départ (Mes réglages, Performance, Équilibré, Qualité), que vous pouvez modifier, renommer, dupliquer ou supprimer.

Les réglages d'un jeu sont écrits dans le fichier de l'émulateur au lancement, puis vos valeurs d'origine y sont remises à la fin, même après une coupure de courant (au prochain démarrage de RETRO HUB). Un réglage que vous changez vous-même dans l'émulateur pendant la partie est conservé.

**Pendant le jeu**, `Ctrl+Maj+M` ou Select + Start ouvre un menu : volume, plein écran, actions immédiates, pause, quitter. Les réglages sous **Au prochain lancement** demandent de relancer le jeu. Le volume changé ici est temporaire, sauf si vous choisissez de le garder. Ces raccourcis se changent dans les réglages de tous les jeux.

Le volume agit sur l'émulateur seul, dans le mélangeur de Windows. Le volume général du PC ne change pas.

| Émulateur | Réglages au lancement | Commandes immédiates, en plus du volume et de la pause |
| --- | --- | --- |
| Eden | Oui | Plein écran, filtre, précision graphique, mode téléviseur, limite de vitesse, performances |
| Lime3DS | Oui | Plein écran, disposition, inversion des écrans, limite de vitesse, relief 3D, textures |
| DeSmuME | Oui | Plein écran, disposition, inversion, moteur 3D, limite de vitesse, images par seconde |
| melonDS | Oui | Plein écran, inversion des écrans, avance rapide |
| mGBA | Oui | Plein écran, avance rapide |
| Dolphin | Oui | Plein écran |
| No$GBA, RetroArch et les autres | Non : à régler dans l'émulateur | Aucune |

Limites connues :

- Une limite d'images par seconde n'est proposée que si l'émulateur en a une.
- Si deux jeux tournent ensemble sur le même émulateur, seul le premier reçoit ses réglages ; une notification vous le dit.
- La pause fige l'émulateur entier. Une partie en ligne peut alors se déconnecter.
- Un émulateur lancé en administrateur ne reçoit pas les commandes immédiates : Windows l'interdit.

## Manettes

L'onglet **Manettes** montre les manettes branchées (USB ou Bluetooth), leur batterie, et leurs boutons en direct. **Commandes dans les jeux** montre ce que fait chaque bouton, pour chaque manette émulée.

Au lancement d'un jeu, RETRO HUB reconnaît la manette et écrit ses touches dans le fichier de l'émulateur, puis remet les vôtres à la fin. Le choix se fait dans cet ordre :

1. la configuration choisie pour ce jeu, dans le menu de lancement ;
2. celle choisie pour cet émulateur, puis pour cette console, dans l'onglet Manettes ;
3. en **Automatique** : vos réglages déjà faits dans l'émulateur pour cette manette, sinon la correspondance de RETRO HUB.

**Nouveau profil** permet de changer chaque bouton, les joysticks, les zones mortes et les axes. Un profil s'exporte dans un fichier `.rhpads`.

Le choix fait pour un jeu suit son numéro : il est retrouvé si le jeu est ajouté plus tard ou sur un autre PC, après import du profil.

**Cinq étapes** disent où un problème se trouve : manette vue par Windows, reconnue, configuration chargée, liée à l'émulateur, commandes reçues dans le jeu. Aucun émulateur ne dit s'il reçoit les commandes : la dernière étape reste « à confirmer » jusqu'à votre réponse.

**Manette inconnue** : indiquez une fois la place de ses boutons. Elle marche ensuite pour toutes les consoles.

**Plusieurs joueurs** : la deuxième manette branchée devient celle du joueur 2, et ainsi de suite. Dans Dolphin et Eden jusqu'à quatre joueurs ; dans PCSX2, DuckStation, Mesen et Snes9x jusqu'à deux.

**Écran tactile** (DS, 3DS) : le joystick droit déplace le stylet et la gâchette droite appuie sur l'écran. Pour la 3DS, c'est à activer dans un profil.

Si la manette se débranche pendant le jeu, la partie est mise en pause. Rebranchez la même et reprenez. Une autre manette demande de relancer le jeu : les émulateurs ne relisent pas leurs touches en cours de partie.

| Émulateur | Manettes réglées par RETRO HUB |
| --- | --- |
| Dolphin, melonDS (0.9 et 1.x), mGBA, Lime3DS, Azahar, Citra, PCSX2, DuckStation | Toutes celles que Windows voit |
| Eden | Toutes, sauf celles qu'il lit avec son propre pilote : à choisir dans Eden |
| PPSSPP | Xbox, PS4, PS5, Switch Pro |
| DeSmuME, No$GBA, Mesen, Snes9x | Toutes, par leurs numéros de boutons Windows |
| RetroArch, Flycast, Stella | Aucune : ils reconnaissent eux-mêmes les manettes courantes |
| Project64, MAME, redream, Kega Fusion | Aucune : à régler dans l'émulateur |

No$GBA, PCSX2, DuckStation et Mesen doivent avoir été ouverts une fois avant.

**Vibration des manettes**, dans les préférences de l'onglet, coupe la vibration dans Dolphin, Eden, PCSX2 et DuckStation dès le lancement suivant. Les autres émulateurs n'ont pas ce réglage.

### Curseur de la Wii

Le curseur du jeu suit la souris de Windows, quelle que soit la taille de la fenêtre. Sans manette, la souris et le clavier suffisent ; avec une manette, choisissez **Viser avec la Wiimote** : la souris, un joystick ou les mouvements de la manette.

Certains jeux déforment eux-mêmes la position. S'il reste un écart, ouvrez le menu en jeu, puis **Caler le curseur** et suivez les deux étapes. Le calage est gardé pour ce jeu.

## Profil et amis

- **Profil** montre vos jeux, vos temps de jeu, votre activité et votre niveau, calculé sur le temps joué. **Modifier mon profil** change le nom, la photo, la bannière, la présentation et la vitrine (6 jeux au maximum).
- **Mon lien** crée une page publique de votre profil, à ouvrir dans n'importe quel navigateur, et la tient à jour après vos parties. Elle montre votre nom, vos images, votre présentation, vos temps de jeu, les jeux déjà joués et la vitrine. Elle est hébergée dans le dépôt `retro-hub-profil` de votre compte GitHub et demande [GitHub CLI](https://cli.github.com), connecté avec `gh auth login`. **Ne pas publier mes statistiques** garde vos temps de jeu et vos jeux joués sur votre PC : la page ne montre que votre nom, vos images, votre présentation et la vitrine. **Arrêter le partage** retire la page.
- **Enregistrer ma carte** crée un fichier `.rhcarte` à envoyer à un ami. Il contient votre nom, vos images, votre présentation, la liste de vos jeux avec leurs temps et leurs dates. Il ne contient ni jeu, ni sauvegarde, ni chemin de votre PC.
- **Ajouter un ami** lit la carte reçue. Vous pouvez aussi la déposer dans la fenêtre. Une carte est une photo à un instant donné : pour actualiser un ami, ajoutez sa nouvelle carte, elle remplace l'ancienne.
- Chaque profil de RETRO HUB a sa propre liste d'amis. Rien n'est envoyé sur internet par l'application.
