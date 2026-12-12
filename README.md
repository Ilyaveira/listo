# Listo !

Jeu de questions en duo, sur un seul téléphone : chaque question attend 9 réponses précises (1, 2 ou 5 points selon la difficulté) et cache une réponse « bombe » qui coûte −5.

- 5 questions chacun en alternance, chrono de 60 s (réglable), score après chaque question
- 1 223 questions en 8 catégories et 70 sous-catégories
- Manches équilibrées : au plus 10 % d'écart de points possibles entre les joueurs
- Difficulté adaptative par joueur et par thème (réglable ou désactivable)
- Noter, corriger ou retirer une question depuis le jeu ; stats par joueur et par thème
- 2 à 6 joueurs, sur un seul téléphone (hors ligne) ou chacun sur le sien (mode en ligne, code de salle)
- Application web installable (PWA), hors ligne, sans publicité

Mode en ligne : bibliothèque [PeerJS](https://peerjs.com) (licence MIT, `peerjs.LICENSE`).

Mise à jour des questions : remplacer `questions.json`, puis incrémenter la version `listo-vN` dans `sw.js` pour que les téléphones récupèrent la mise à jour.
Règles détaillées et limites : `SPEC.md`.
