# Audit de RepLieu – 3 décembre 2026 (mis à jour après un test client réel)

Légende : 🔴 important · 🟠 à surveiller · 🟢 point fort

## Comment l'appli trouve les lieux

1. **Gemini** lit le mail et remplit la fiche (véhicule, style, gabarit, secteurs avec leur département, besoins).
2. **Gemini propose 15 lieux réels** adaptés à CE véhicule et CE client (et des routes pour les plans en mouvement si demandé).
3. **Chaque lieu est vérifié et reçoit un point GPS** (affiché, copiable en 1 clic, liens Maps/Street View sur ce point) :
   1. ✔ nom trouvé dans la **base de l'IGN** (Géoplateforme : gratuite, sans clé, la plus complète pour la France) ;
   2. ≈ sinon, **adresse** donnée par l'IA trouvée par l'IGN au numéro près (ou début de la rue pour une route) – *à confirmer* : une adresse inventée par l'IA tomberait aussi sur un vrai numéro ;
   3. ✔ sinon, nom + commune trouvés dans **OpenStreetMap** ;
   4. ⚠ sinon « introuvable » en bas de liste, repère sur le centre de la commune + lien « Chercher par nom ».
   Un lieu n'est accepté que près des secteurs du client, et le nom de la commune seul ne suffit jamais à le valider.
4. En option, **« Chercher plus de lieux sur OpenStreetMap »** complète la liste avec les types cochés, quand ses serveurs répondent.

## Ce qui a été vérifié

- 2ᵉ test (lieux réels de ta capture Google Maps, IGN réel) : Château Bellevue la Forêt, Domaine Le Roc, Aeroscopia ✔ vérifiés ; Vinovalie et la Route des Vins ≈ placés par leur adresse ; un domaine inventé exprès reste ⚠. **5 vrais lieux sur 5 placés en 7 s** (avant : la plupart « introuvables »).

- Tests automatiques de la logique (`node test.mjs`) : OK.
- Cas client réel (Mercedes GLC, Toulouse Nord / Castelnau / Fronton / Blagnac, 20 km), dans un vrai navigateur, Nominatim réel :
  - résultat en **≈ 14 s** ;
  - Aeroscopia (Blagnac) vérifié et placé ; un domaine inventé exprès est bien signalé « introuvable » ;
  - « Château Bellevue la Forêt » (vrai domaine de Fronton) est signalé « introuvable » : il **n'existe pas dans OpenStreetMap**. Le lien Google Maps (recherche par nom) permet de le vérifier en 1 clic ;
  - « Toulouse Nord » était compris comme une rue du département du **Nord** : corrigé (l'IA écrit désormais « commune, département » et l'appli refuse un secteur à plus de 100 km des autres).
- ⚠ Les réponses de Gemini étaient **simulées** pendant mes tests (ta clé est dans ton navigateur, pas accessible pour moi). Ton premier essai réel reste la vraie validation.

- 3ᵉ série (version v6, IGN/Nominatim réels, Gemini simulé) : mail sans lieu ✅ (corrigé : la ville de base est mise par défaut), réponse IA illisible ✅ message clair, quota Gemini ✅ message clair, IA qui ne renvoie pas de liste ✅, spot favori en tête ✅, historique enregistré → page rechargée → rouvert avec lieux « retenus » et coucher du soleil ✅, export puis import sans doublon ✅, IGN bloqué ✅ alerte affichée, affichage téléphone (390 px) ✅ sans débordement.

## 1. Confidentialité et données clients

🔴 **Le mail part chez Google.** Avec l'offre gratuite de Gemini, Google indique que les données envoyées **peuvent servir à améliorer ses produits** (« Used to improve our products: Yes »).
- Masqués avant l'envoi : **signature retirée** (tout ce qui suit « Cordialement », « Bien à vous »…), **noms de la signature masqués partout dans le mail** (testé : « Jeanne Martin » et « Exemple Prestige Auto » n'arrivent plus chez Google), e-mails, téléphones, plaques, comptes « @ ». « Voir le texte réellement envoyé à l'IA » permet de vérifier.
- **Limite** : un nom absent de la signature, ou un mail sans formule de politesse, n'est pas masqué → jette un œil à l'aperçu.
- RGPD : mentionne dans tes échanges ou CGV que tu utilises un outil d'IA pour préparer les repérages.

🟠 **Clé API stockée en clair dans le navigateur.** Elle n'est jamais dans le code publié. Google refuse de la limiter à l'adresse du site (clé liée à un compte de service), mais elle est limitée à l'API Gemini et le projet n'a pas de facturation : au pire, quota gratuit consommé. En cas de doute → supprimer et recréer la clé.

🟢 Historique et favoris restent sur ton appareil, rien n'est stocké sur un serveur.

## 2. Fiabilité (services gratuits)

| Service | Constat pendant les tests | Ce que fait l'appli |
|---|---|---|
| Gemini (gratuit) | non testé en réel | message clair si quota atteint ou modèle refusé |
| Géocodeur IGN (vérif. des lieux) | fiable, rapide, très complet en France | 1ʳᵉ source de vérification ; en cas de panne, on passe à OpenStreetMap |
| Nominatim (secteurs + 3ᵉ vérif.) | fiable et rapide à chaque essai | 1 requête/seconde (règle du service) |
| Overpass (option « plus de lieux ») | **très instable ce jour-là** : dizaines de refus « 502 », 3/6 types en plusieurs minutes ; 2 serveurs de secours en panne | n'est plus utilisé par défaut ; réessais espacés ; résultats gardés 30 jours ; types non cherchés signalés |
| Tuiles de carte OSM | OK | usage perso autorisé |

🟠 Modèle par défaut : `gemini-3.5-flash-lite` (gratuit d'après la page de tarifs Google). Si un jour « model not found » ou quota à zéro : mets un modèle gratuit plus récent dans Réglages (https://ai.google.dev/gemini-api/docs/pricing).

🟠 **Historique non synchronisé** entre PC et téléphone, perdu si tu vides les données du navigateur → Réglages → Exporter régulièrement.

## 3. Qualité des propositions

🔴 **Aucun outil ne sait si tu as le droit d'y shooter.** Domaines, châteaux, musées, parcs d'expo : un shooting commercial (avec cession de droits) demande une **autorisation du propriétaire**. Vérifie toujours.

🟠 **L'IA peut inventer** un lieu ou une justification. Les lieux inventés sont attrapés par la vérification Nominatim (ils finissent « introuvables ») ; mais un vrai lieu absent d'OpenStreetMap finit aussi « introuvable » → ces lignes-là sont à vérifier, pas à jeter.

🟠 Gemini connaît bien les villes et lieux connus, moins les petits coins de campagne. Tes **spots favoris** compensent : ils passent toujours en tête quand ils sont dans le rayon.

🟢 Les propositions tiennent compte des 4 critères (style, contraintes pratiques, couleur, image de marque) + des besoins du client (ex. remise des clés, rolling shots → routes adaptées).

## 4. Sécurité technique

🟢 Les textes venant d'OSM ou de l'IA sont neutralisés avant affichage (pas d'injection de code).
🟢 Réponses de l'IA filtrées : 20 lieux max, textes tronqués, notes bornées 0-100, catégories inconnues ignorées.
🟢 Rayon limité à 100 km ; Leaflet chargé avec une empreinte d'intégrité.

## 5. Ergonomie

🟠 L'ajout de favori utilise des fenêtres simples du navigateur : fonctionnel mais basique sur téléphone.
🟠 Pas de mode hors-ligne.

## Améliorations conseillées (gratuites), par priorité

1. **Ton premier essai réel** avec le mail du client test (noms retirés) → dis-moi quels lieux sont à côté.
2. ✅ **Coucher du soleil** : fait (calcul local, sans service externe, précision ±2 min ; heure dorée = soleil de +6° au coucher, heure bleue = −4° à −8°). Seule la date compte : Gemini la reprend du mail, sinon c'est la date du jour (modifiable dans la fiche).
3. ✅ **Direction du soleil à l'heure dorée** : fait (ex. « sud-ouest (235°) »). Limite : l'orientation propre à chaque lieu (façade, allée) n'est pas connue, c'est à toi de placer la voiture.
4. ✅ Fiche client à copier, recherche dans l'historique, défilement vers la carte sur téléphone, masquage de la signature : faits (v7).
5. **GitHub Pages** pour l'avoir sur le téléphone (+ restreindre la clé) : prêt, en attente de ton accord.
