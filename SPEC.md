# Listo ! (ex-Neuf) — spec

Jeu de quiz à deux sur un seul téléphone : 9 réponses « prévues » par question, 1 réponse piège à −5.

## Règles actées (décisions de l'utilisateur)
- Chaque question : 9 réponses prévues valant 1, 2 ou 5 points (selon leur difficulté), plus 1 réponse interdite à −5. Seules les 9 prévues rapportent des points ; une réponse valide mais non prévue vaut 0.
- Un joueur répond à voix haute, l'autre tient le téléphone et valide en touchant les réponses. Pas de reconnaissance vocale. Le piège touché fait −5 et le tour continue.
- 60 s par question (réglable). 5 questions chacun, en alternance, score des deux joueurs affiché après chaque question. Multi-catégories possible.
- Équité : pas de barème identique par question, mais sur une manche l'écart entre les **points possibles** des deux joueurs doit rester ≤ 10 % (implémenté dans `pickRound`).
- Questions déjà vues : peuvent revenir, mais les moins vues sont tirées en priorité.
- V1 : retirer une question du panel ; stats par catégorie et par joueur ; note de difficulté facultative par joueur, que chacun peut donner à une question posée à l'autre seulement.
- V2 : profil et handicap par joueur.
- Contenu : surtout intemporel, plus des questions d'actualité vérifiées en ligne et renouvelées de temps en temps.

## Sons (Web Audio, générés, aucun fichier)
Bip court à chaque seconde de 10 à 4 ; bip différent (plus aigu, plus long) à 3, 2, 1 ; sirène descendante à 0 ; explosion sur la bombe. Activables/coupables depuis l'accueil.

## Livraison actuelle
`node build.js` produit `dist/neuf.html` : fichier unique hors ligne (données intégrées), à ouvrir dans Chrome sur Android.

## Difficulté adaptative (v0.5, remplace le bonus de points de la v0.4)
Choix de l'utilisateur : adaptation « dans l'absolu » (un joueur fort sur un thème reçoit des questions plus dures sur ce thème), pas un bonus relatif à l'autre joueur. Points toujours bruts.
- **Difficulté d'une question** : estimation a priori depuis ses points (hypothèses, à corriger par l'usage : une réponse à 1 pt trouvée ~75 % du temps, 2 pts ~45 %, 5 pts ~15 %), puis corrigée par les résultats réels sur la question (a priori = 2 parties) et les notes facile/normale/dure (une note = ½ partie). Convertie en rang 0..1 dans sa catégorie.
- **Niveau d'un joueur par thème** : taux de réussite lissé (parties récentes plus pondérées, lissage vers son taux global).
- **Difficulté idéale** = 0,5 pour un taux de 40 % (moyenne a priori de la banque : 0,398), +2 par point de taux, bornée 0..1.
- **Progressif** : la difficulté visée glisse de 0,5 vers l'idéal, proportionnellement à la confiance (0 → 1 entre 0 et 15 questions jouées par le joueur) et au réglage (Légère 40 %, Normale 70 % par défaut, Forte 100 %, Désactivée).
- **Tirage** : minimise l'écart difficulté/visée pour chaque joueur, sous contrainte écart des points possibles ≤ 10 %.
- Stats : colonne « Niveau visé » (★☆☆ / ★★☆ / ★★★) par joueur et par thème. Remise à zéro dans Données.
- Simulation (`/tmp`, non versionnée) : après 20 questions, joueur fort en arts → difficulté moyenne tirée 0,70 / 0,85 / 0,98 selon Légère / Normale / Forte ; joueur faible → 0,40 / 0,32 / 0,24 ; 0 manche > 10 %.
- Limite v0.5 : ~26 questions par thème (levée en v0.6 : ~150 par catégorie, 8 à 35 par sous-catégorie).

## Sous-catégories et profil hiérarchique (v0.6)
- Taxonomie à 2 niveaux (`taxonomy.json`) : 8 catégories, 70 sous-catégories, quotas de génération validés par l'utilisatrice (sport 165, science 140, divertissement 135, histoire 130, géo 130, arts 110, divers 100, gastro 90). Le football devient une sous-catégorie de Sport (migration des stats et du profil).
- Accueil : puces de catégorie (tout cocher) et ▾ pour choisir des sous-catégories ; sélection vide = tout.
- Niveau d'un joueur : global → catégorie (a priori = milieu entre global et 0,4) → sous-catégorie. Un joueur très fort en basket est poussé en tennis (même catégorie) mais à peine en philosophie.
- Difficulté d'une question : rang dans sa sous-catégorie (dans sa catégorie si moins de 8 questions).
- Champ `lvl` (facile / moyenne / dure), cible 40/20/40.

## Mode en ligne (v0.9)
- Choix de l'utilisatrice : même pièce (réponses à voix haute), validation par le joueur suivant sur son téléphone, connexion pair à pair avec code de salle (pas de compte).
- Technique : PeerJS 1.5.5 (MIT, `peerjs.min.js` embarqué) ; signalisation par le service cloud gratuit de PeerJS (0.peerjs.com, sans garantie de disponibilité) puis liaison WebRTC directe. Sur certains réseaux mobiles la liaison directe peut échouer.
- L'hôte (téléphone qui crée la partie) garde profils, questions, stats et l'état de la partie ; il envoie à chaque téléphone ce qu'il doit voir. Celui qui répond ne reçoit pas le texte des réponses non trouvées (rangées floutées, triées par points, sans ordre alphabétique pour ne pas donner d'indice) ; la bombe n'apparaît que si elle est touchée. Le validateur voit tout ; s'il est déconnecté, l'hôte valide à sa place. Sons du chrono sur le téléphone du validateur seulement.
- Profil voyageur (v0.9.2, choix de l'utilisatrice) : chaque téléphone qui rejoint joue avec SES profils locaux ; l'hôte reçoit le profil (niveau) pour adapter les questions, le garde en mémoire sans jamais l'enregistrer, et renvoie après chaque question le résultat à tous les téléphones : chacun apprend la difficulté de la question et la marque « déjà vue » ; seul le téléphone du joueur crédite le résultat à son profil. Les notes de difficulté sont aussi enregistrées sur le téléphone du joueur. Un résultat émis pendant une déconnexion est perdu pour ce téléphone.
- Salon : chacun choisit son profil (profils de l'hôte, nouvel invité, nouveau profil) ; l'hôte ordonne les joueurs et lance avec les réglages de son accueil. Fin : classement, revanche ou retour au salon. Reconnexion possible avec le même code.
- Test : 3 navigateurs avec un PeerServer local (`?peer=127.0.0.1:9000`) : partie complète, aucune fuite des réponses vers celui qui répond, notes et stats enregistrées sur l'hôte. Non testé sur de vrais téléphones ni avec le service cloud (inaccessible depuis l'environnement de développement).

## Parties de 2 à 6 joueurs (v0.8)
- Choix de l'utilisatrice : 2 à 6 joueurs, chacun son tour dans l'ordre affiché (A, B, C, A, B, C…), le joueur suivant tient le téléphone et valide.
- Accueil : liste ordonnée des joueurs (↑ pour monter, ✕ pour retirer, « Ajouter un joueur »), profils enregistrés ou invités (« Invité 1 », « Invité 2 »…, non enregistrés, supprimés quand ils quittent la partie).
- Tirage `pickRoundN` : P×n questions, contrainte (max − min) / max des points possibles ≤ 10 % ; simulation sur la banque entière : 0 dépassement sur 20 manches pour 2, 3, 4 et 6 joueurs ; ~0,3 s pour 6×5 sur ordinateur (plus lent sur téléphone). Avec 1 question par joueur, l'écart peut dépasser 10 % (affiché au bilan).
- Bilan : classement avec médailles, points, possibles, réussite. Stats : on coche les profils à comparer (joueurs en cours par défaut), tableau défilant ; les étoiles indiquent le niveau visé par thème.

## Profils nommés et sauvegarde (v0.7)
- Chaque joueur a un profil enregistré (`store.people[id]` : nom, stats, sous-stats, profil de niveau) ; les notes de difficulté sont rattachées à la personne. À l'accueil on choisit qui joue à gauche et à droite (liste + « Nouveau joueur », bouton ⇄). Avant la v0.7 le profil suivait la case : migration automatique (case gauche → 1er joueur, case droite → 2e).
- Nombre de profils enregistrés illimité (« ＋ Nouveau profil… ») et un profil « Invité » non enregistré, remis à zéro chaque fois qu’on le choisit (adaptation neutre).
- Signalements (v0.9.1) : après chaque question, « Noter · signaler · retirer » (hors ligne) ou « ⚑ Signaler » (en ligne, tous les joueurs ; stockés sur l’hôte avec le nom de l’auteur). Types exclusifs : question ambiguë, réponse attendue fausse, bonne réponse manquante, points mal répartis, bombe fausse/contestable/pas tentante, autre ; précisions libres ; bombe de remplacement (hors ligne et hôte). Données › Signalements : liste, copier le texte (à coller dans la conversation), ou ouvrir une issue GitHub pré-remplie (dépôt public).
- Données : renommer / supprimer un joueur (pas s'il est en jeu), sauvegarde complète datée et restauration, demande de stockage persistant (`navigator.storage.persist`).
- Tout reste dans le stockage local de Chrome pour l'adresse du site : effacé si on vide les « données des sites », non partagé entre téléphones (d'où la sauvegarde).

## Banque de questions (v3)
1 223 questions = 240 anciennes reclassées (`gen2/reclass.json`) + 983 nouvelles (1 000 générées par lot `gen2/<lot>.json`, relues par un relecteur indépendant `gen2/<lot>.reviewed.json` + journal `.review.md`, moins 17 doublons inter-lots listés dans `gen2/dedup.json`). Fusion : `node merge2.js`.
- Répartition : facile 483, moyenne 276, dure 464 ; chaque sous-catégorie a ≥ 8 questions.
- `verified:true` : 49 seulement (les 9 réponses et la bombe confirmées par une source consultée). Wikipédia et la plupart des sites étaient bloqués : vérification par extraits de recherche web uniquement. 6 questions marquées vérifiées par les relecteurs sur des recoupements partiels ont été repassées à `false`.
- Équilibrage : 1 580 manches simulées (toutes catégories et sous-catégories) : 0 au-delà de 10 %.
- Pour une 2e passe de vérification : autoriser fr.wikipedia.org dans l'environnement (depuis un PC) puis relancer REVIEW2.md sur les questions `verified:false`.

## Banque de questions (v2, historique)
240 questions : 15 d'essai + 225 générées (25 par catégorie) puis relues par un relecteur indépendant (journaux `gen/*.review.md`). Les relecteurs n'avaient pas accès à Wikipédia depuis cette session : seules 7 questions sont `verified:true` (sourcées). `merge.js` fusionne les lots relus.

## Limite assumée de l'équilibrage
Le ≤ 10 % porte sur le total de points possibles, pas sur la connaissance de chacun (NBA contre littérature). Seul le profil par joueur (V2) peut compenser cela, à partir des stats et notes collectées en V1.

## Données (`questions.json`)
`id, cat, q, answers[9]{t,p}, forbidden{t}, evergreen, verified, source, note`.
Principes de rédaction :
- L'ensemble des réponses valides peut dépasser 11 (décision de l'utilisateur) : une réponse valide non prévue vaut 0, c'est le concept.
- La bombe doit être une **vraie erreur**, incontestable (pas une variante de recette ni un cas limite), **et tentante** : une réponse qu'on pourrait vraiment dire dans la précipitation (ex. zodiaque → « Dragon », signe chinois ; pas « Ophiuchus », juste mais auquel personne ne pense).
- Points 1/2/5 = difficulté réelle de la réponse. Une question facile n'a pas besoin de réponse à 5 points.

## Affichage
Question affichée avant le lancement du chrono. Bonnes réponses par ordre alphabétique, bombe toujours en bas.

## Corrections par les joueurs
Écran résultat → « Corriger cette question » : bombe de remplacement (appliquée tout de suite sur le téléphone) + remarque libre. Incluses dans l'export JSON (avec la bombe d'origine et le texte de la question), pour reporter les corrections dans la base.
Le jeu d'essai (15 questions) est **non vérifié** (`verified:false`).

## Stockage
`localStorage` : joueurs, questions vues, retirées, notes, stats. Export JSON depuis l'écran Données, pour que la base soit réajustée depuis vos notes.

## Distribution gratuite
- PWA hébergeable gratuitement (ex. GitHub Pages), installable sur Android depuis Chrome, hors ligne via `sw.js`.
- Play Store (plus tard) : frais d'inscription uniques de 25 USD ([Play Console Help](https://support.google.com/googleplay/android-developer/answer/6112435)), donc pas « gratuit ».
- Compte personnel créé après le 13/11/2023 : test fermé avec ≥ 12 testeurs pendant 14 jours avant production ([Play Console Help](https://support.google.com/googleplay/android-developer/answer/14151465)).
- Emballage d'une PWA en app Android : Trusted Web Activity via Bubblewrap ou PWABuilder ([web.dev](https://web.dev/articles/using-a-pwa-in-your-android-app)).
- À vérifier avant toute publication : la vérification des développeurs Android ([Android Developer Console Help](https://support.google.com/android-developer-console/answer/16561738)), dont je n'ai lu que le titre.

## À faire
1. 2e passe de vérification avec Wikipédia (1 174 questions non sourcées).
2. Questions d'actualité, à renouveler.
3. Choisir l'hébergement et tester l'installation sur Android.

## v0.9.3 — Compte rendu pour Claude (notes + signalements de chacun)

- `store.journal['qid|auteur'] = {qid, by, rate?, kinds?, comment?, bomb?, at, sent}` : chaque note de difficulté et chaque signalement est journalisé **avec le nom de son auteur** (hors ligne : le joueur noté sur la ligne ; signalement hors ligne : les joueurs de la partie ; en ligne : le profil de l'appareil qui note/signale). Les anciens `fixes` sont repris une fois comme « (signalement antérieur) ».
- Fin de partie (un téléphone et en ligne, sur chaque appareil) : carte « 📮 Retours pour Claude » → bouton « 📋 Copier le compte rendu de la partie » (questions jouées, score de chacun, notes nominatives, signalements).
- Données › « 📮 Retours pour Claude » : badge « N à envoyer », 3 étapes (Copier → coller dans la conversation avec Claude → « C’est envoyé »). Seules les nouveautés non envoyées sont copiées ; « Recopier tout l’historique » reste possible ; ticket GitHub (public) en option.

## v0.9.4 — Retrait de questions jugées trop savantes

- Supprimées à la demande (appartenance à un groupe de classification que le grand public ne maîtrise pas) : animaux-013 (passereaux), animaux-015 (cervidés), animaux-016 (mustélidés). Base : 1220 questions.

## v0.9.5 — Son de fin de temps

- Le « gong » descendant (dents de scie + carré) est remplacé par un carillon de 3 notes descendantes (mi–do–sol, timbre doux).

## v0.9.6 — Choix du son de fin du temps

- Accueil › réglages (si le son est activé) : « Son de fin du temps » = 🔔 Ding (cloche unique, par défaut) ou 📢 Buzzer (jeu télé : 2 ondes carrées graves désaccordées, tenues 0,85 s). Le choix est joué en aperçu, enregistré dans `prefs.endSnd`, et propre à chaque téléphone (aussi en ligne).

## v0.9.7 — Diagnostic de connexion en ligne

- Le message d’échec côté invité dit à quelle étape ça bloque : `[diag : serveur]` (service de mise en relation injoignable), `[diag : code]` / `[diag : hôte]` (partie inconnue ou hôte en veille), `[diag : liaison …]` (hôte trouvé mais liaison directe WebRTC échouée : réseaux différents / Wi-Fi isolant ; conseil : partage de connexion de l’hôte). Délai d’attente porté de 12 à 20 s ; échec ICE détecté immédiatement.

## v0.9.8 — Jeu en ligne : flash, ordre des réponses, questions déjà vues

- Flash noir : `view()` testait `classList.contains("online play")` (deux classes dans une chaîne → toujours faux), donc chaque validation reconstruisait l’écran et rejouait l’animation d’entrée de la carte. Le test vérifie maintenant chaque classe.
- Liste de celui qui répond / observe : ordre fixe, identique à celle du validateur ; une réponse validée se dévoile à sa place ; la bombe touchée s’ajoute en dernier.
- Tirage en ligne : chaque invité envoie ses « déjà vues » à la connexion ; l’hôte tire en évitant les questions vues sur n’importe quel téléphone connecté.
- Constat : le tirage était déjà aléatoire (deux téléphones neufs : 0 question commune sur 10 en adaptatif désactivé, 0,4 en adaptatif normal, mesuré sur 6 tirages).

## v0.9.9 — Son de fin du temps en ligne

- Bug : l’hôte clôt le tour dès la fin du chrono et l’écran de bilan arrêtait le compte à rebours local du validateur avant qu’il atteigne 0 → son souvent absent. Désormais le bilan porte `timeUp` et le son (ding ou buzzer, réglage de chaque téléphone) est joué une seule fois, chez celui qui répond et chez le validateur, au compte à rebours local ou à l’arrivée du bilan, selon ce qui arrive en premier.

## v0.10.0 — Réponses-personnes triées par nom de famille

- 255 questions dont les réponses sont des personnes (réelles ou personnages) portent `person: true` ; leurs réponses sont triées par `nameKey()` (app.js) : nom de famille = dernier mot, avec ses particules (« Le Pen », « Van Aert », « Di María », « La Fontaine »), particules « de/d’ » et « von (der) » retirées (Gaulle, Karajan), noms composés connus (Mendès France, García Márquez…), titres retirés (Madame de Sévigné → Sévigné), noms à la chinoise et souverains/surnoms (Louis XIV, Philippe le Bel, Billy the Kid) gardés entiers.
- Non marquées, donc triées par prénom selon l’usage : rois, reines, papes, saints, personnages médiévaux (ex. Anne de Bretagne sous A).

## v0.11.0 — 139 questions très faciles

- Ajout de 139 questions « très faciles » (ids `<sub>-tfNN`, culture du quotidien, public français) : générées par catégorie selon gen3/BRIEF3.md, relues indépendamment (gen3/REVIEW3.md, comptes rendus gen3/*.review.md), puis relues une à une avant fusion (gen3/merge3.js). Barème : ≥ 6 réponses à 1 pt, ≤ 1 à 5 pts. Base : 1359 questions (facile 622, moyenne 275, dure 462). Les questions jamais vues étant tirées en priorité, elles arrivent dès les prochaines parties.

## v0.11.1 — Écran de jeu sans défilement

- Écran de jeu (`#app.play`, hors ligne et en ligne) compacté et proportionné à la hauteur visible (`dvh`, `clamp`) : liste des 9 réponses + bombe + « Terminer » visibles sans défiler. Mesuré : validateur en ligne, bouton Terminer en bas à 536 px sur un écran de 560 px, 562/640, 691/750.

## v0.12.0 — Mode animateur

- Accueil › « 🎤 Mode animateur » : un seul téléphone ; l’animateur (qui ne joue pas) lit la question, lance le chrono et coche les réponses dites par le groupe, qui répond en même temps. Réglages : nombre de questions (1-50, `prefs.animN`), « Toutes » ou « Plutôt faciles » (`prefs.animLvl`, lvl = facile) ; catégories et chrono de l’accueil. Possibilité de passer une question.
- Pas de points ni de classement. Aucun profil modifié (ni stats, ni niveau, ni `qres`) : seulement `seen` (+1) et, si le groupe note, `ratings[qid]._anim` (affine la difficulté estimée de la question). Signalement / retrait comme en partie normale ; compte rendu « mode animateur » copiable en fin de partie.

## v0.12.1 — Retours du 13/12/2026

- physchim-008 (lois de physique) et moyen-age-009 (saints du Moyen Âge) : moyenne → dure (notées « Dure », 2 réponses à 5 pts). sci-g002 (os) : facile, confirmée par la note « Facile ».

## v0.13.0 — Accueil sans défilement

- Accueil réorganisé pour tenir sur un écran : en-tête compact ; « ＋ Ajouter » dans l’en-tête Joueurs ; catégories en grille 3×3 aux libellés courts (`CAT_SHORT` : Culture pop = Divertissement, Géo = Géographie / Économie, Société = Sociales et divers ; nom complet en infobulle) avec ▾ intégré ; réglages repliés dans « ⚙️ Réglages » (résumé : questions/joueur · chrono · adaptatif ; état ouvert conservé) ; barre d’icônes En ligne · Animateur · Stats · Données · Son. Variante plus serrée si hauteur ≤ 700 px.
- Mesuré sans défilement : 360×640 jusqu’à 4 joueurs, 390×750 jusqu’à 6, 375×560 jusqu’à 3. Défilement léger au-delà (ex. 6 joueurs en 360×640 : +31 px) et quand on ouvre sous-catégories ou réglages.

## v0.14.0 (32) — Choix du mode imposé, animateur sans fin

- **Accueil** : trois cases en haut, aucune présélectionnée : 📱 1 téléphone · 🌐 En ligne · 🎤 Animateur. Toucher une case active le mode ; la retoucher le désélectionne. Le mode reste en mémoire pendant la session (retour d'une partie, Stats, Données), mais pas après rechargement.
- **« ▶ Lancer la partie »** (ex-« Lancer la manche ») : grisé tant qu'aucun mode n'est choisi (libellé complété par « · choisis un mode »). Il est aussi grisé si les questions manquent : en 1 téléphone, s'il en faut plus que le stock (nb joueurs × questions par joueur) ; en ligne ou en animateur, s'il n'y en a aucune.
- **Ce que la page affiche selon le mode** :
  - *1 téléphone* : Joueurs, Catégories, Réglages (questions par joueur, chrono, difficulté adaptative, son de fin) ;
  - *En ligne* : Catégories et les mêmes réglages. Les joueurs choisissent leur profil dans le salon. « Lancer la partie » ouvre l'écran Créer / Rejoindre ;
  - *Animateur* : Catégories, Réglages (difficulté Toutes / Plutôt faciles, chrono, son). Pas de nombre de questions.
- La barre du bas ne garde que Stats, Données et Son.
- **Animateur à l'infini** : l'écran de préparation est supprimé. Les questions sont tirées une à une parmi les catégories et la difficulté choisies, les moins jouées d'abord (« déjà vues » sur ce téléphone), au hasard à égalité, sans répétition dans la partie.
  - L'en-tête affiche « Question n » et le total des réponses trouvées.
  - « Passer » tire une autre question sans compter.
  - Sur l'écran de lecture et sur le bilan de chaque question : « 🏁 Terminer la partie ».
  - Si le stock est épuisé, la partie se termine avec un message.
  - « Nouvelle partie animateur » relance directement.
- Quand il y a 5 joueurs ou plus, les lignes de joueurs sont compactées.

## v0.14.1 (33) — Titre au-dessus des modes

- Au-dessus des trois cases, un titre : « 👇 Choisis un mode de jeu » tant qu'aucun mode n'est choisi, puis « Mode de jeu ».
- Pour que l'accueil continue de tenir sans défiler :
  - les cases de mode sont un peu plus basses ;
  - le sous-titre du logo est masqué une fois un mode choisi ;
  - les lignes de joueurs sont compactées dès 4 joueurs ;
  - sur les écrans de 600 px de haut ou moins, le logo est réduit et les lignes de joueurs sont toujours compactes.

## v0.14.2 (34) — Titre au-dessus des catégories

- Le titre « Catégories » qui était dans la carte est remplacé par un titre au-dessus de la carte, du même style que celui des modes : « CHOISIS LES CATÉGORIES ».
- À droite de ce titre, le compteur « n / total q. ». En mode animateur, il tient compte du niveau choisi.
- « Toutes » reste présélectionné.

## v0.14.3 (35) — Accueil aéré selon la place disponible

- Six espaces invisibles (`.sp`, hauteur `--hg`) séparent les sections de l'accueil :
  - logo et titre des modes ;
  - modes et joueurs ;
  - joueurs et catégories ;
  - catégories et réglages ;
  - réglages et bouton ;
  - bouton et barre du bas.
- `fitHome()` mesure la place libre sous la barre du bas, avec une marge de 6 px. Il la répartit entre ces espaces, à 16 px au plus chacun et 0 s'il n'y a pas de place. La page n'est donc jamais rallongée par cet espacement.
- Le calcul est refait à chaque affichage de l'accueil et à chaque redimensionnement. Quand une catégorie ou les réglages sont ouverts, l'espacement est gelé : la page peut alors dépasser.

## v0.14.4 (36) — Réglages ouverts par défaut, modes un peu plus bas

- **Réglages ouverts par défaut** tant que l'utilisateur n'y a pas touché, à condition que tout l'accueil tienne à l'écran. Sinon, ils sont repliés automatiquement. Le test est refait à chaque affichage de l'accueil, car le nombre de joueurs et le mode changent la hauteur. Dès que l'utilisateur ouvre ou replie lui-même les réglages, son choix est respecté jusqu'au rechargement.
- **Encart compact.**
  - Ligne 1 : deux compteurs côte à côte, « 5 q./joueur » et « 60 s ». En animateur, la ligne devient Toutes / Plutôt faciles et le chrono.
  - Ligne 2 : « Adaptatif ? » avec Non / Léger / Normal / Fort.
  - Ligne 3 : « Son de fin » avec Ding / Buzzer.
  - Une fois ouvert, le résumé fait place à « ▲ replier ».
- **Choix du mode descendu** : l'espace au-dessus vaut 4 px plus deux fois l'espacement adaptatif. Il compte double dans la répartition de `fitHome()`.

## v0.14.5 (37) — Retours du 22/12/2026

- Reclassées en **dure** (notées « Dure » par les deux joueurs, 1 à 4 réponses sur 9 trouvées) : rugby-007 (Coupe d'Europe de rugby), philo-005 (philosophes britanniques), chanson-fr-007 (chansons de Gainsbourg), mecanique-009 (vainqueurs du Mans), langue-011 (pléonasmes).
- beaux-arts-001 (peintres espagnols) : facile → moyenne (deux « Dure », 2/9, mais 5 réponses à 1 pt : un cran seulement).
- gastro-g004 (formes de pâtes) : moyenne → facile (deux « Facile », 7/9).
- pol-fr-007 : signalement sur place Vendôme et palais du Luxembourg. Les deux réponses sont justes (ministère de la Justice ; Sénat) : précisé dans la note de la question, sans changement des réponses.
- langue-011 : avis partagés (Aurel « nul », Apo aime) ; question gardée, à retirer seulement sur demande.

## v0.15.0 (38) — 300 questions, tirage par grandes catégories, bilan sans défilement

- **300 nouvelles questions** (ids `<sub>-nNN`, base : 1 659) : arts et littérature faciles (55), sport (75 : football, basket, tennis, rugby, F1), sciences (63), histoire récente et géopolitique (52), société hors mode et luxe (55). Niveaux : 186 faciles, 107 moyennes, 7 dures. Vérification automatique : 9 réponses, pas de doublon de réponse, bombe distincte des réponses, pas de question trop proche d'une question existante (similarité des mots). Questions datées (« en 2025 »…) marquées `evergreen: false`.
- **Tirage guidé** (`pickCats` + `pickRoundN`) : la manche reçoit n grandes catégories, toutes différentes si les catégories choisies le permettent (sinon réparties au plus juste ; case « toutes catégories » en dernier recours). Chaque joueur reçoit une question de chacune de ces catégories : tout le monde a les mêmes grandes catégories. Ordre décalé : au même tour, les joueurs n'ont pas la même catégorie (`hands[k][(i + k) % n]`). Même règle en ligne. Mode animateur : tour des grandes catégories (aucune ne revient avant que les autres disponibles soient passées).
- **Bilan d'une question** : tient dans la hauteur visible (mesuré en 360×740, 360×640, 390×750, 375×560 à 2 joueurs) : score et verdict sur une ligne, réponses compactes, note de la question sur 2 lignes (1 ligne si hauteur ≤ 600 px), touchée pour la déplier.
- **Noter / signaler** : plus de redessin de l'écran (ni flash noir, ni retour en haut) quand on note, signale ou retire. Deux blocs distincts : « ⭐ Difficulté ressentie — enregistrée dès que tu touches un choix » (confirmation « ✔ Note enregistrée, rien d'autre à faire ») et « ⚑ Signaler un problème — seulement si la question ou une réponse pose problème ». Le bouton « Envoyer le signalement » reste grisé tant qu'il n'y a rien à signaler.

## v0.15.1 (39) — On peut encore cocher après la fin du chrono

- À 0 s, la question ne se clôt plus d'elle-même : le chrono affiche ⏰, un message « Temps écoulé : coche encore ce qui a été dit à temps, puis valide » apparaît et le bouton devient « ✔ Valider les réponses ». La question se termine seulement sur ce bouton (ou quand les 9 sont trouvées).
- Valable pour le mode un téléphone, le mode animateur et le mode en ligne (le valideur garde la main ; les autres voient le message).

## v0.15.2 (40) — Retours du 23/12/2026

- basket-009 (Chicago Bulls) : Dwyane Wade passe à 5 pts (une seule saison à Chicago, 2016-2017) ; note précisée.
- football-n09 (entraîneurs) : Alex Ferguson passe à 2 pts.
- basket-n03 (basketteuses françaises) : jugée dure par les deux joueurs, passe en « dure » ; Endéné Miyem et Gabby Williams passent à 2 pts.
- basket-009 : notes partagées (Normale / Dure), niveau gardé en « moyenne ».

## v0.15.3 (41) — Retours du 23/12/2026 (2e partie)

- rugby-n08 (gestes du rugby) : réponses refaites autour des actions évidentes (essai, plaquage, mêlée, touche, passe, transformation à 1 pt ; drop, raffut à 2 ; cadrage-débordement à 5) ; bombe « Dribble » (discutable : le dribble au pied existe au rugby) remplacée par « Corner » ; niveau facile.
- basket-012 (entraîneurs titrés NBA) : équipe(s) du titre indiquée(s) pour chaque réponse et dans la note.
- basket-n08 (Miami Heat) : Udonis Haslem passe à 5 pts.

## v0.15.4 (42) — Analyse de la sauvegarde du 23/12/2026

- Sauvegarde reçue : 69 questions jouées (1 fois chacune), 40 notes. Aurel a joué les places « Invité 1 » et « Aurel » le 23/12.
- Constats : l'ordre des niveaux est juste (réussite moyenne facile 0,46 / moyenne 0,28 / dure 0,11, en part des points possibles) mais les questions réussissent moins que l'estimation par les points (0,35 observé contre 0,44 estimé ; corrélation 0,39) ; les notes concordent avec les résultats (Dure 0,13, Normale 0,41, Facile 0,45) ; fort effet joueur × thème (sport d'Aurel nettement au-dessus du reste).
- Signalements non transmis jusqu'ici : mythologie-004 (Persée, Thésée, Jason à 2 pts) ; metiers-002 (Zingueur remplacé par Grutier à 5 pts) ; patisserie-005 (Omelette norvégienne remplacée par Dame blanche à 1 pt).
- Reclassements d'un cran : notés « Dure » ou « Normale » contre leur niveau → litt-etr-008, antiquite-010, sport-g020 en dure ; litt-fr-005, geo-g007, cyclisme-002 en moyenne. Non notés mais résultat extrême (≤ 6 % ou ≥ 80 % des points) → inventions-009, rugby-010, litt-etr-009, fruits-legumes-006 en dure ; hist-g020, foot-g007 en moyenne ; football-015 en facile.
- Retirées sur le téléphone (mecanique-n10, basket-n11, nautique-005) : gardées dans la base, à supprimer seulement sur demande.

## v0.15.5 (43) — Points visibles en mode animateur

- Demande d'Apolline : l'écran de jeu et le bilan du mode animateur affichent de nouveau les points de chaque réponse (1 / 2 / 5, bombe −5), pour donner une idée de leur difficulté. Toujours pas de score ni de classement dans ce mode.

## v0.16.0 (44) — 301 questions « années 90 »

- Demande d'Apolline : des questions faciles ou normales pour des joueurs nés dans les années 1990, sur des connaissances récentes ou les programmes scolaires de leur époque.
- Ajout de 301 questions (ids `<sous-catégorie>-nNN`, numérotées après les existantes) : 170 faciles, 131 normales, aucune difficile. Répartition : divertissement 182 (dessins animés, séries, films, musique, jeux vidéo, télé), science 27, divers 20, sport 17, histoire 15, gastronomie 15, géographie 13, arts 12.
- Contrôles automatiques : 9 réponses par question, pas de réponse en double, bombe différente des réponses, similarité des intitulés avec la base (doublons retirés : Printemps arabes, gestes écologiques, numéros d'urgence, Roland-Garros, XV de France, pilotes de F1, événements 2000-2025, Europe des 15…). Questions rédigées de mémoire, non sourcées une à une (verified=false) : à corriger au fil des comptes rendus.

## v0.16.1 (45) — Renommer les joueurs depuis l'accueil

- Demande d'Apolline : rendre évident, pour un nouveau venu, où renommer les profils.
- Mode 1 téléphone : bouton ✏️ à côté de chaque joueur. Il renomme le profil choisi ; sur un invité, il demande le prénom et l'enregistre comme profil. Tant qu'un nom par défaut (« Joueur N », « Invité N ») est en place, le titre de la carte affiche « ✏️ = vos prénoms ». Le renommage reste aussi possible dans 🗂️ Données.

## v0.16.2 (46) — Explication des modes de jeu

- Demande d'Apolline : le mode 1 téléphone est sélectionné par défaut, et une phrase courte sous les boutons explique le mode choisi (1 téléphone : on se passe le téléphone ; En ligne : chacun sur son téléphone, avec un code ; Animateur : une personne lit, les autres répondent, sans score). Toucher le mode déjà choisi ne le désélectionne plus.

## v0.16.3 (47) — Modes : compétition ou sans score

- Demande d'Apolline : préciser que 1 téléphone et En ligne sont des compétitions. Phrases : « 🏆 Compétition : chacun son tour, sur ce seul téléphone. » ; « 🏆 Compétition : chacun sur son téléphone, l'un crée la partie, les autres entrent son code. » ; « 🤝 Sans score : une personne lit les questions à voix haute, les autres répondent. »

## v0.17.0 (48) — Modes Battle et Quiz libre, chacun sur 1 téléphone ou en ligne

- Demande d'Apolline : deux modes, « ⚔️ Battle » (compétition, ex-1 téléphone et En ligne) et « 🎤 Quiz libre » (ex-Animateur), puis un choix « 📱 1 téléphone / 🌐 En ligne ». Par défaut : Battle sur 1 téléphone. Une phrase sous le choix explique la combinaison.
- Nouveau : Quiz libre en ligne. Le téléphone de l'animateur crée la partie (code de 4 lettres) et joue le mode animateur habituel ; les autres téléphones rejoignent avec le code et voient la question, le chrono et les réponses déjà trouvées (les autres restent floutées), puis la liste complète au bilan. Rien n'est compté sur les téléphones qui suivent ; un téléphone peut rejoindre en cours de partie. Fermer la partie (ou revenir à l'accueil) prévient les autres.
- Écrans de moins de 600 px de haut : le titre « Mode de jeu » est masqué pour que l'accueil tienne sans défiler.

## v0.17.1 (49) — « sans points » aussi pour Quiz libre en ligne

- Phrase : « 🤝 Pour le plaisir, sans points : l’animateur coche sur son téléphone, les autres voient les réponses trouvées. »

## v0.17.2 (50) — Profils dans l'onglet Stats

- Demande d'Apolline : la carte « Profils enregistrés » (renommer, supprimer) passe de 🗂️ Données à 📊 Stats, sous le tableau. La remise à zéro du niveau et les sauvegardes restent dans Données.

## v0.17.3 (51) — Profils en haut de Stats

- Demande d'Apolline : la carte « Profils enregistrés » passe en haut de l'onglet 📊 Stats, au-dessus du tableau des statistiques.

## v0.18.0 (52) — Tutoriel

- Trois écrans (principe, points et bombe, modes), affichés au premier lancement sur un téléphone qui n'a encore vu aucune question, puis à tout moment via « ❓ Règles » sur l'accueil. « Passer » ou « C'est parti ! » mémorise qu'il a été vu.

## v0.18.1 (53) — Vérification des questions, lot 1

- Relu : les 301 questions « années 90 » et les 166 questions datées (« jusqu'en… », « en 2024/2025 »). Relecture de mémoire, sauf points vérifiés en ligne (Seinfeld, Saiyan).
- Corrigé : bombe Angèle → Jean-Jacques Goldman (« révélés depuis 2000 ») ; Seinfeld (1989) → Dawson (« séries lancées dans les années 1990 ») ; bombe Les Mystérieuses Cités d'or → Bluey (dessins animés 90-2000) ; Le Pianiste → Love Actually (films US/UK 2000-2010) ; « Le Croc » → Le capitaine de la garde (Raiponce) ; notes nettoyées (Saiyan n'est pas une chanson d'Angèle, titres incertains retirés, statut de Socrate en philo).

## v0.18.2 (54) — Vérification des questions, lot 2

- Demande d'Apolline : bombes moins évidentes. « Révélés depuis 2000 » : Jean-Jacques Goldman → -M- (révélé en 1998, *Le Baptême*). Dessins animés 90-2000 : Bluey → Miraculous (TF1, octobre 2015).
- Relu : les 1 144 questions restantes non vérifiées (histoire, divertissement, sport, géographie, sciences, arts, société, gastronomie). Aucune erreur trouvée. Points douteux vérifiés en ligne : Rommel jamais membre du NSDAP, Gravelines-Dunkerque jamais champion de France, Gaudu sans victoire d'étape sur le Tour jusqu'en 2024.

## v0.18.3 (55) — Bombe plus connue

- Demande d'Apolline (sans lui dire laquelle) : bombe des dessins animés 90-2000 remplacée par une série plus connue, lancée en 2013.

## v0.19.0 (56) — Recalage des niveaux

- Demande d'Apolline. Constat (sauvegarde du 23/12, 68 questions) : hors sport, « facile » ne rapportait que 46 % des points, « normale » 18 %, « dure » 7 % ; 25 notes « dure » sur 37.
- Règles appliquées : 1) structure — « facile » exige au moins 5 réponses à 1 point, « normale » au moins 3 ; une « dure » avec 5 réponses à 1 point ou plus et un sujet grand public remonte en « normale » ; 2) jugement — un sujet spécialisé (palmarès sportifs pointus, effectifs de clubs, œuvres d'un artiste ancien, etc.) descend d'un cran.
- Résultat : 309 changements (204 facile → normale, 98 normale → dure, 7 dure → normale). Base : 771 faciles, 614 normales, 575 dures (avant : 975 / 501 / 484).

## v0.19.1 (57) — Barème minimum et questions faciles

- Règle demandée par Apolline : chaque question a au moins une réponse à 5 points et au moins deux réponses à 2 points.
- Mise en conformité de 909 questions (599 faciles, 272 normales, 38 dures) : faute de classement fin dans un même groupe, la dernière réponse à 2 points de la liste passe à 5 points, et si besoin la dernière réponse à 1 point passe à 2 points. Aucune question facile ne descend sous 5 réponses à 1 point.
- 42 nouvelles questions faciles pour des joueurs nés dans les années 1990 en France (barème 6 × 1, 2 × 2, 1 × 5), sur des thèmes absents de la base (vérification de proximité avec les 1 960 questions existantes) : plage, tri sélectif, mariage, Halloween, Pâques, Nouvel An, émotions, qualités, fête foraine, maquillage, coiffures, baskets, crêpes, glaces, chocolat, petit-déjeuner, burger, sandwichs, barbecue, styles de musique, festivals, personnages d'histoire de l'école primaire, Titeuf, films de Noël, grandes villes, restaurant asiatique, santé, animaux de montagne, drapeaux tricolores, etc.
- Base : 2 002 questions.

## v0.19.2 (58) — Points dans l'ordre de difficulté
- Demande d'Apolline (26/12) : les réponses à 5 pts doivent être les plus difficiles, celles à 2 pts intermédiaires.
- Critère validé par Apolline : la probabilité qu'un joueur y pense seul en 30 secondes. Joueur de référence : né dans les années 90 en France, culture générale moyenne ; sujets pointus jugés pour ce joueur, pas pour un fan.
- Le nombre de réponses à 1, 2 ou 5 pts peut varier, en gardant le minimum (1 réponse à 5 pts, 2 à 2 pts) et, en facile, au moins 5 réponses à 1 pt.
- Relecture des 2 002 questions (jugement, sans données de jeu) : 104 questions modifiées, surtout parmi celles corrigées automatiquement en 0.19.1.

## v0.20.0 (59) — Réponses trouvées avec indice
- Demande d'Apolline (29/12) : noter, pour chaque réponse, si elle a été trouvée seul ou avec indice (pour les données et les points). Présentation choisie sur maquettes : « C », toucher plusieurs fois la même ligne.
- 1 toucher = trouvée seul (orange, ✔) ; 2 = trouvée avec indice (jaune, 💡, points barrés puis réduits) ; 3 = annulée. La bombe n'a pas d'état « indice ».
- Valeur d'une réponse avec indice (choix d'Apolline : moitié arrondie au-dessus, modifiable) : réglage « 💡 Avec indice » en Battle = Moitié (défaut : 5→3, 2→1, 1→1), −1 pt, 1 pt, 0 pt. En ligne, c'est le réglage de l'hôte qui compte.
- Quand les 9 réponses sont cochées, la question se clôt après 1,5 s (au lieu de 0,4 s) pour laisser le temps d'un 2e toucher.
- Données : `qres[id].h` = nombre de réponses trouvées avec indice ; chaque résultat garde la liste `hints` ; le compte rendu indique « dont N avec indice (…) ». Bilan : « 2/9 trouvées dont 1 💡 ».
- Tutoriel (écran Les points) : explique le 2e toucher.
