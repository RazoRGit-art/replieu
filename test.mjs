// Lancer : node test.mjs
import assert from 'node:assert/strict';
import { buildOverpassQuery, parseOverpass, distanceKm, pickCandidates, anonymize, parseJsonReply, esc, splitSecteurs, normalizeProposals, sunEvening, matchPoi, matchAddress, sunPosition, compass, signatureNames, fillGreeting, maskClient } from './logic.js';

assert.deepEqual(splitSecteurs("Toulouse Nord / Castelnau-d'Estrétefonds / Fronton ou Blagnac"), ['Toulouse Nord', "Castelnau-d'Estrétefonds", 'Fronton', 'Blagnac']);
assert.deepEqual(splitSecteurs('Annecy'), ['Annecy']);
assert.deepEqual(splitSecteurs('Agen, Lot-et-Garonne et Nérac'), ['Agen, Lot-et-Garonne', 'Nérac']);

const q = buildOverpassQuery(['chateau', 'inconnu', 'phare'], [{ lat: 48.85, lon: 2.35 }], 15);
assert.match(q, /\(48\.7149,2.1446,48.9851,2.5554\)/, 'rectangle de 15 km autour du centre');
assert.match(q, /make cat name="chateau"/);
assert.match(q, /make cat name="phare"/);
assert.ok(!q.includes('inconnu'), 'une clé hors catalogue est ignorée');
assert.match(buildOverpassQuery(['phare'], [{ lat: 0, lon: 0 }], 9999), /\(-0\.9009,/, 'rayon plafonné à 100 km');
assert.match(buildOverpassQuery(['phare'], [{ lat: 1, lon: 1 }, { lat: 2, lon: 2 }], 0.1), /\(0\.99\d+,0\.99\d+,2\.00\d+,2\.00\d+\)/, 'rectangle englobant tous les secteurs');

const places = parseOverpass({ elements: [
  { type: 'cat', tags: { name: 'chateau' } },
  { type: 'node', id: 1, lat: 1, lon: 2, tags: { name: 'Château A', wikipedia: 'fr:A' } },
  { type: 'way', id: 2, center: { lat: 1.1, lon: 2.1 }, tags: {} },
  { type: 'cat', tags: { name: 'phare' } },
  { type: 'node', id: 1, lat: 1, lon: 2, tags: { name: 'Château A' } },
  { type: 'way', id: 9, center: { lat: 1.0001, lon: 2.0001 }, tags: { name: 'Château A' } },
] });
assert.equal(places.length, 2, 'doublon supprimé');
assert.equal(places[1].lat, 1.1, 'centre des ways utilisé');
assert.equal(places[1].name, 'Château / manoir / palais', 'nom par défaut = type');

const paris = { lat: 48.8566, lon: 2.3522 }, lyon = { lat: 45.764, lon: 4.8357 };
assert.ok(Math.abs(distanceKm(paris, lyon) - 392) < 5);

assert.equal(pickCandidates(places, [{ lat: 1, lon: 2 }], 5).length, 1, 'lieu à 15 km retiré pour un rayon de 5 km');
const picked = pickCandidates(places, [{ lat: 5, lon: 5 }, { lat: 1, lon: 2 }], 50, 1);
assert.equal(picked[0].dist, 0, 'distance au secteur le plus proche');
assert.equal(picked.length, 1);
assert.equal(picked[0].name, 'Château A', 'lieu notable en premier');

assert.equal(anonymize('Moi: jean.dupont@mail.fr, 06 12 34 56 78, AB-123-CD'), 'Moi: [email], [tél], [plaque]');
assert.equal(anonymize('+33 6 12 34 56 78'), '[tél]');
assert.equal(anonymize('06 00 00 00 00/ @exempleprestige'), '[tél]/ [compte]');

assert.deepEqual(parseJsonReply('```json\n{"a":[1]}\n```'), { a: [1] });
assert.deepEqual(parseJsonReply('voici : [{"i":0}]'), [{ i: 0 }]);
assert.throws(() => parseJsonReply('rien'));

assert.equal(esc('<img onerror="x">'), '&lt;img onerror=&quot;x&quot;&gt;');
const props = normalizeProposals([{ nom: ' Aeroscopia ', commune: 'Blagnac', score: 140 }, { nom: '' }, null, { nom: 'X', score: 'abc' }]);
assert.equal(props.length, 2, 'entrées vides ignorées');
assert.deepEqual([props[0].nom, props[0].score, props[0].type, props[1].score], ['Aeroscopia', 100, 'Lieu', 0]);
assert.throws(() => normalizeProposals({ nom: 'pas une liste' }));

// Coucher du soleil à Toulouse (référence : calcul à la main midi solaire + demi-durée du jour, ±3 min)
const hm = d => d.toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });
const mins = s => +s.slice(0, 2) * 60 + +s.slice(3);
const near = (d, ref) => Math.abs(mins(hm(d)) - mins(ref)) <= 3;
assert.ok(near(sunEvening('2026-06-21', 43.6045, 1.4442), '21:39'), 'été : ' + hm(sunEvening('2026-06-21', 43.6045, 1.4442)));
assert.ok(near(sunEvening('2026-12-21', 43.6045, 1.4442), '17:20'), 'hiver : ' + hm(sunEvening('2026-12-21', 43.6045, 1.4442)));
assert.ok(sunEvening('2026-06-21', 43.6, 1.44, 6) < sunEvening('2026-06-21', 43.6, 1.44), 'heure dorée avant le coucher');
assert.equal(sunEvening('2026-06-21', 80, 0), null, 'soleil de minuit');

// Vérification IGN (réponses réelles de data.geopf.fr, simplifiées)
const feat = (lon, lat, props) => ({ geometry: { coordinates: [lon, lat] }, properties: props });
const fronton = [{ lat: 43.8395, lon: 1.3890 }];
assert.deepEqual(matchPoi([feat(1.31557, 43.83719, { name: ['Château Bellevue la Forêt'], category: ['château'] })], 'Château Bellevue la Forêt', fronton, 30), { lon: 1.31557, lat: 43.83719 });
assert.deepEqual(matchPoi([feat(1.39564, 43.82514, { name: ['le Roc'], category: ['lieu-dit habité'] })], 'Domaine Le Roc', fronton, 30), { lon: 1.39564, lat: 43.82514 }, 'lieu-dit du domaine');
assert.equal(matchPoi([feat(1.37783, 43.85394, { name: ['Fronton'], category: ['administratif', 'commune'] }), feat(1.38983, 43.8404, { name: ['Eglise'], category: ['culte chrétien'] })], 'Vinovalie', fronton, 30), null, 'commune ou nom générique refusés');
assert.equal(matchPoi([feat(1.3, 43.8, { name: ['Château X'] })], 'Château Imaginaire', fronton, 30), null, '« Château » seul ne suffit pas');
assert.equal(matchPoi([feat(2.3, 48.8, { name: ['Château Bellevue la Forêt'] })], 'Château Bellevue la Forêt', fronton, 30), null, 'homonyme loin refusé');
assert.equal(matchPoi([feat(1.38, 43.84, { name: ['Fronton'], category: ['gare'] })], 'Vinovalie - Cave de Fronton', fronton, 30, 'Fronton'), null, 'le nom de la commune ne valide pas un lieu');
assert.deepEqual(matchAddress([feat(1.31634, 43.837, { type: 'housenumber', score: 0.96 })], fronton, 30), { lon: 1.31634, lat: 43.837, precise: true });
assert.deepEqual(matchAddress([feat(1.38, 43.84, { type: 'street', score: 0.9 })], fronton, 30), { lon: 1.38, lat: 43.84, precise: false }, 'rue : position approximative');
assert.equal(matchAddress([feat(1.38, 43.84, { type: 'street', score: 0.6 })], fronton, 30), null, 'rue mal reconnue refusée');

// Signature retirée et noms masqués partout (mail client type, noms fictifs)
const mailClient = `Bonjour,
Dans le cadre du lancement d'Exemple Prestige Auto, je recherche un photographe automobile pour un Mercedes-Benz GLC.
Lieu : Toulouse Nord / Fronton.
Cordialement,

Jeanne Martin
Fondatrice – Exemple Prestige Auto
06 00 00 00 00/ @exempleprestige`;
const anon = anonymize(mailClient);
assert.ok(!/Jeanne|Martin|Exemple Prestige|06 12|@exemple/.test(anon), anon);
assert.match(anon, /lancement d'\[nom\]/);
assert.match(anon, /photographe automobile pour un Mercedes-Benz GLC/, 'les mots courants restent');
assert.equal(anonymize('Pas de signature ici'), 'Pas de signature ici');
assert.deepEqual(signatureNames(mailClient), ['Jeanne Martin', 'Exemple Prestige Auto'], 'nom du client pour l’historique');

// Soleil : au coucher, altitude ≈ -0,8° ; azimut à Toulouse ≈ 237,6° en décembre, ≈ 304° en juin (référence : cos A = sin δ / cos φ, + réfraction)
const tls = [43.6045, 1.4442];
const dec = sunPosition(sunEvening('2026-12-21', ...tls), ...tls), jun = sunPosition(sunEvening('2026-06-21', ...tls), ...tls);
assert.ok(Math.abs(dec.altitude + 0.83) < 0.5, 'altitude au coucher ' + dec.altitude);
assert.ok(Math.abs(dec.azimuth - 237.6) < 1, 'azimut décembre ' + dec.azimuth);
assert.ok(Math.abs(jun.azimuth - 304.2) < 1, 'azimut juin ' + jun.azimuth);
assert.equal(compass(238), 'sud-ouest'); assert.equal(compass(302), 'nord-ouest'); assert.equal(compass(359), 'nord');

assert.equal(fillGreeting('Bonjour {PRENOM},\nMerci', 'Jeanne Martin – Exemple Prestige Auto'), 'Bonjour Jeanne,\nMerci');
assert.equal(fillGreeting('Bonjour {PRENOM},', ''), 'Bonjour,');

const cli = 'Jeanne Martin – Exemple Prestige Auto';
assert.equal(maskClient('Bonjour Jeanne,\nPour Exemple Prestige Auto, Jeanne Martin…', cli), 'Bonjour {PRENOM},\nPour [nom], [nom]…');
assert.equal(fillGreeting(maskClient('Bonjour Jeanne, à bientôt', cli), cli), 'Bonjour Jeanne, à bientôt', 'aller-retour');
assert.equal(maskClient('Bonjour Jeanneton', cli), 'Bonjour Jeanneton', 'mot entier seulement');
assert.equal(maskClient('Bonjour Émilie !', 'Émilie Roux'), 'Bonjour {PRENOM} !', 'prénom accentué');

console.log('OK : tous les tests passent');
