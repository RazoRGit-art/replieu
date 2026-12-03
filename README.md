# RepLieu – repérage de lieux pour shooting auto

Colle le mail d'un client → l'IA remplit la fiche (véhicule, couleur, style, hauteur, secteurs, besoins) → l'IA propose des lieux réels adaptés à la voiture et au client, avec une raison et un conseil de prise de vue → chaque lieu est vérifié et placé sur la carte (Nominatim). Les lieux introuvables sont signalés « à vérifier ». Option : compléter avec une recherche OpenStreetMap (plus lente).

100 % gratuit : Gemini (offre gratuite), géocodeur de l'IGN (Géoplateforme), OpenStreetMap (Nominatim, Overpass, tuiles), Leaflet.

## Démarrer

1. Crée une clé API gratuite sur https://aistudio.google.com/apikey (compte Google, sans carte bancaire).
2. Sur ton PC : double-clic sur `lancer.bat` (nécessite Python, déjà installé). L'appli s'ouvre sur http://localhost:8765.
3. Clique sur **Réglages**, colle la clé, enregistre. « Ma ville de base » est déjà réglée sur Toulouse (lieu par défaut, et région privilégiée quand un nom existe ailleurs en France).

## Sur ton téléphone, à la maison (privé, gratuit)

1. Sur le PC : double-clic sur `lancer-telephone.bat`. La fenêtre affiche une adresse du type `http://192.168.1.17:8765`.
2. La 1ʳᵉ fois, Windows demande l'autorisation du pare-feu : coche **Réseaux privés** uniquement, puis « Autoriser ».
3. Sur le téléphone, connecté au **même Wi-Fi**, ouvre cette adresse, puis menu du navigateur → « Ajouter à l'écran d'accueil ».
4. Recolle ta clé Gemini dans Réglages du téléphone (chaque appareil a sa propre mémoire). Pour récupérer historique et favoris : Réglages → Exporter sur le PC, puis Importer sur le téléphone.

Limites : le PC doit rester allumé avec la fenêtre ouverte ; hors de chez toi ça ne marche pas. Sur le téléphone, « Copier la fiche pour le client » télécharge un fichier texte au lieu de copier (le navigateur réserve le presse-papiers aux sites sécurisés).

## L'utiliser partout (hébergement en ligne gratuit)

Nécessite de rendre le dépôt **public** (seul le code est visible, ni ta clé ni tes clients).

GitHub Pages : crée un dépôt GitHub, envoie-y ces fichiers, puis *Settings → Pages → Deploy from branch*. Tu obtiens une adresse `https://<toi>.github.io/<dépôt>/`.
En ligne : https://razorgit-art.github.io/replieu/
La clé Gemini créée sur AI Studio ne peut pas être limitée à une adresse (option refusée pour les clés liées à un compte de service). Elle reste protégée : jamais dans le code, limitée à l'API Gemini, projet sans facturation. En cas de doute, supprime-la sur aistudio.google.com/apikey et crées-en une nouvelle.

⚠️ Historique et favoris sont enregistrés **dans chaque navigateur séparément** : utilise Réglages → Exporter / Importer pour passer du PC au téléphone.

## Utilisation

- **Fiche** : tout est modifiable ; coche/décoche les types de lieux avant de chercher.
- **Résultats** : clic sur un lieu = zoom sur la carte. Liens Google Maps / Street View pour vérifier. Coche « Retenu ».
- **Favoris** : clic sur la carte → nom + note. Ils sont proposés en priorité quand ils sont dans le rayon.
- **Historique** : « Enregistrer ce client », puis rouvrir plus tard depuis Historique (barre de recherche : client, voiture, ville…). Le champ « Client » se remplit depuis la signature du mail et n'est jamais envoyé à l'IA.
- **Fiche client** : coche « Retenu » sur les lieux à proposer, puis « 📋 Copier la fiche pour le client » → colle-la dans ton mail (lieux, raison, GPS, liens Carte et Street View, coucher du soleil).
- **Soleil** : coucher, heure dorée, heure bleue, et direction du soleil à l'heure dorée (pour placer la voiture face à la lumière ou en contre-jour).
- **Sur téléphone** : toucher un lieu fait défiler jusqu'à la carte.
- **Réponse au client** (partie 4) : « ✉️ Rédiger la réponse » écrit un brouillon à ton nom, avec tes prestations et tarifs (Réglages → Mon activité, prérempli depuis jlrphotographie.fr), ton style (Réglages → Exemples de mes réponses : colles-y 2 ou 3 de tes vraies réponses) et les lieux cochés « Retenu ». Le prénom du client est ajouté sur ton appareil, jamais envoyé à l'IA. Retouche le brouillon (ou écris tes notes), puis « ✨ Reformuler » le réécrit proprement dans ton style, avec une consigne facultative (« plus court »…). Relis toujours avant d'envoyer.

## Fichiers

- `index.html`, `style.css`, `app.js` : l'interface
- `logic.js` : requêtes OpenStreetMap, anonymisation, lecture des réponses IA
- `test.mjs` : tests (`node test.mjs`)
- `lancer.bat` + `serve.py` : serveur local qui interdit au navigateur de garder une ancienne version de l'appli
- `AUDIT.md` : l'audit de l'appli
