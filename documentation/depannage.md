# Dépannage

| Problème | Solution |
| --- | --- |
| Un jeu n'est pas ajouté | Son format est inconnu ou ambigu. Rangez-le dans un dossier au nom de sa console, ou utilisez **Ajouter des fichiers**. |
| Un jeu retiré ne revient pas | C'est voulu. **Paramètres > Les autoriser à nouveau**, puis scannez. |
| « Fichier introuvable » | Rebranchez le disque ou lancez un scan : un fichier déplacé dans un dossier surveillé est retrouvé par son nom et sa taille. |
| « Aucun émulateur n'est configuré » | Ajoutez un émulateur et cochez cette console. |
| L'émulateur se ferme aussitôt | Ouvrez-le seul avec **Ouvrir**. Vérifiez ensuite les arguments, le BIOS éventuel et le format du jeu. |
| Le temps de jeu est trop court | Certains émulateurs rendent la main à une instance déjà ouverte. Fermez-la avant de lancer le jeu. |
| Aucune sauvegarde trouvée | Indiquez le dossier de sauvegardes de l'émulateur, ou associez le fichier au jeu. La recherche se fait sur le nom du fichier du jeu. |
| Un jeu 3DS s'ouvre sur un écran vide | Le jeu est sans doute chiffré : RETRO HUB l'indique dans les notifications. Lime3DS ne peut pas lire cette copie. RETRO HUB ne déchiffre rien. |
| Une archive .zip n'est pas ajoutée | Les émulateurs de cette console (3DS, GameCube, PS1…) n'ouvrent pas les archives : extrayez le jeu d'abord. |
| « Cette copie a été modifiée » ou « abîmée » | Un fichier du dossier `saves\copies` a changé. RETRO HUB refuse de le restaurer ; choisissez une autre copie. |
| Restauration interrompue | Fermez l'émulateur et recommencez. L'état précédent est dans la copie « Avant restauration ». |
| Changement de profil refusé | Fermez d'abord le jeu en cours. |
| Revenir à l'ancienne base après une mise à niveau | Fermez RETRO HUB, puis remplacez `database\retrohub.db` par la copie `retrohub-avant-v…`. |
| « Ce patch vise une autre version du jeu » | Le patch attend une autre région ou révision. **Identifier le jeu** donne l'empreinte de la vôtre. |
| « Le jeu original ou sa copie modifiée a changé » | Ouvrez **Modding** et appliquez à nouveau le profil. |
| Un mod ne peut pas être retiré, fichier occupé | Fermez l'émulateur, puis cliquez à nouveau sur **Revenir à l'original**. |
| Un plugin s'est désactivé | La raison est affichée sous son nom et dans la cloche. |
| La manette ne répond pas dans un jeu | Branchez-la avant de lancer le jeu et essayez-la dans **Manettes**. Regardez ensuite les cinq étapes de cet onglet : la première qui n'est pas verte dit où ça bloque. |
| Deux manettes apparaissent pour une seule | Steam ou DS4Windows en crée une copie. Fermez-le, ou choisissez la bonne dans **Manettes > Préférences**. |
| Le curseur de la Wii est décalé | Menu en jeu, puis **Caler le curseur**. |
| Mauvaise console | Corrigez-la dans **Paramètres du jeu**. |
| Compilation impossible, fichier occupé | Fermez RETRO HUB et recommencez. |
| Windows signale un éditeur inconnu | L'application n'est pas signée ; c'est attendu pour une version compilée chez vous. |

Les erreurs sont détaillées dans `logs\retrohub.log`. Une configuration illisible est conservée sous le nom `config\retrohub.json.invalide-…` et remplacée par les réglages par défaut.
