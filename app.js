import { CATEGORIES, buildOverpassQuery, parseOverpass, pickCandidates, anonymize, parseJsonReply, nearestKm, esc, splitSecteurs, normalizeProposals, sunEvening, matchPoi, matchAddress, sunPosition, compass, signatureNames, fillGreeting, maskClient } from './logic.js';

const $ = s => document.querySelector(s);
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem('replieu.' + k)) ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem('replieu.' + k, JSON.stringify(v)),
};
let current = { fiche: null, center: null, results: [] };

// Champs de la fiche : [clé, libellé, pleine largeur ?]
const FIELDS = [
  ['client', 'Client (reste sur ton appareil, jamais envoyé à l’IA)', true],
  ['marque', 'Marque'], ['modele', 'Modèle'], ['annee', 'Année'], ['couleur', 'Couleur'],
  ['style', 'Style'], ['hauteur', 'Hauteur (basse / normale / haute)'], ['gabarit', 'Gabarit'], ['rayon_km', 'Rayon (km)'],
  ['ville', 'Ville / secteur', true], ['date', 'Date du shooting', false, 'date'], ['besoins', 'Thème et besoins du client', true],
  ['moment', 'Moment / lumière souhaités', true], ['image_marque', 'Univers de la marque', true],
  ['decor_couleur', 'Décor qui fait ressortir la couleur', true],
];

const VERSION = 'v9'; // affichée à côté du titre : permet de vérifier que le navigateur charge bien la dernière version
$('#ver').textContent = VERSION;

// ---------- Carte ----------
const map = L.map('map').setView([46.6, 2.4], 6);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
}).addTo(map);
const layer = L.layerGroup().addTo(map);
const markers = {};

map.on('click', e => {
  const name = prompt('Ajouter un spot favori ici ? Donne-lui un nom :');
  if (!name) return;
  const note = prompt('Note (accès, meilleure heure, type de voiture…) :') || '';
  const favs = store.get('favs', []);
  favs.push({ id: 'fav/' + Date.now(), name, note, lat: e.latlng.lat, lon: e.latlng.lng });
  store.set('favs', favs);
  L.circleMarker(e.latlng, { radius: 8, color: '#d4a24c', fillOpacity: .9 }).addTo(map).bindPopup(esc(name)).openPopup();
});

// ---------- Utilitaires ----------
function status(msg, isError = false) {
  const el = $('#status');
  el.textContent = msg;
  el.className = isError ? 'error' : '';
}

async function busy(btn, fn) {
  btn.disabled = true;
  try { await fn(); } catch (e) { console.error(e); status(e.message, true); } finally { btn.disabled = false; }
}

async function gemini(prompt) {
  const key = store.get('apiKey', '');
  if (!key) { $('#dlg-settings').showModal(); throw new Error("Ajoute d'abord ta clé API Gemini gratuite dans Réglages."); }
  const model = store.get('model', '') || 'gemini-3.5-flash-lite';
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
  });
  if (r.status === 429) throw new Error(`Quota gratuit Gemini atteint : réessaie dans une minute. Si ça persiste, ce modèle n'a peut-être pas d'offre gratuite (change-le dans Réglages). Détail : ${(await r.text()).slice(0, 200)}`);
  if (!r.ok) throw new Error(`Erreur Gemini ${r.status} : ${(await r.text()).slice(0, 300)}`);
  const j = await r.json();
  return parseJsonReply(j.candidates?.[0]?.content?.parts?.map(p => p.text).join('') ?? '');
}

async function getJson(url, options) {
  const r = await fetch(url, options);
  if (!r.ok) throw new Error(`Service indisponible (${r.status}) : ${url.split('/')[2]}. Réessaie dans un instant.`);
  return r.json();
}

// Ville de base du photographe : lieu par défaut et région privilégiée pour lever les ambiguïtés de noms.
const DEFAULT_BASE = 'Toulouse, Haute-Garonne';
const baseName = () => store.get('base', '') || DEFAULT_BASE;

// ---------- Coucher du soleil (calcul local, sans service externe) ----------
const today = () => new Date().toLocaleDateString('sv'); // AAAA-MM-JJ en heure locale
const shootDay = fiche => /^\d{4}-\d{2}-\d{2}$/.test(fiche.date) ? fiche.date : today();
const hm = d => d ? d.toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }) : '–';
function sunLine(day, c) {
  const at = alt => hm(sunEvening(day, c.lat, c.lon, alt));
  const jour = new Date(day + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  const golden = sunEvening(day, c.lat, c.lon, 3); // milieu de l'heure dorée
  const az = golden && Math.round(sunPosition(golden, c.lat, c.lon).azimuth);
  return `🌅 ${jour} à ${c.name} : coucher du soleil ${at(-0.833)} · heure dorée ${at(6)}–${at(-0.833)} · heure bleue ${at(-4)}–${at(-8)}` +
    (golden ? `\n🧭 À l'heure dorée, le soleil est au ${compass(az)} (${az}°) : voiture tournée vers le ${compass(az)} = lumière de face ; dos au ${compass(az)} = contre-jour.` : '');
}

// ---------- Étape 1 : analyse du mail ----------
const catalogText = Object.entries(CATEGORIES).map(([k, c]) => `${k} = ${c.label}`).join('\n');

$('#btn-analyze').onclick = e => busy(e.target, async () => {
  const mail = $('#mail').value.trim();
  if (!mail) return status('Colle d’abord le mail du client.', true);
  status('Analyse du mail par l’IA…');
  const fiche = await gemini(`Tu es l'assistant d'un photographe automobile basé à ${baseName()} qui travaille surtout dans ses alentours. Voici le mail d'un client (données personnelles masquées).
Si le mail ne précise aucun lieu, utilise « ${baseName()} ».
Extrais les informations et construis le profil visuel du véhicule pour choisir des lieux de shooting.
Réponds UNIQUEMENT avec un objet JSON de cette forme (chaînes vides si inconnu) :
{"marque":"","modele":"","annee":"","couleur":"","style":"ex: sportive moderne, GT de luxe, ancienne de collection, SUV premium, youngtimer…","hauteur":"basse|normale|haute","gabarit":"compact|moyen|grand","image_marque":"univers visuel de la marque en quelques mots","ville":"commune(s) précise(s) avec leur département, séparées par / (ex : 'Toulouse, Haute-Garonne / Fronton, Haute-Garonne'). Remplace les zones vagues ('Toulouse Nord') par la commune principale","rayon_km":null,"besoins":"thème et attentes du client résumés","date":"AAAA-MM-JJ si une date précise de shooting est mentionnée, sinon vide","moment":"heure ou lumière souhaitée si mentionnée","decor_couleur":"type de décor (teintes, matières, fond clair/sombre) qui fait ressortir cette couleur","categories":[{"key":"…","poids":1,"pourquoi":"…"}]}
Choisis 3 à 7 catégories, poids de 1 à 5, UNIQUEMENT parmi ces clés :
${catalogText}
Tiens compte à la fois du style du véhicule, de l'image de la marque, de sa couleur, des contraintes pratiques (voiture basse : éviter chemins et accès difficiles ; grand gabarit : besoin d'espace) et surtout des besoins exprimés par le client.
Mail :
"""
${anonymize(mail)}
"""`);
  fiche.client = signatureNames(mail).join(' – '); // reste local, pour retrouver le client dans l'historique
  $('#sent-preview').textContent = anonymize(mail);
  $('#sent-wrap').hidden = false;
  current = { fiche: null, results: [], mail: anonymize(mail) }; // nouveau client : on repart de zéro
  $('#reply-wrap').hidden = false; $('#reply').value = '';
  layer.clearLayers();
  $('#results-wrap').hidden = true;
  fillForm(fiche);
  status('Vérifie ou corrige la fiche, puis lance la recherche.');
});

function fillForm(fiche) {
  const defaults = { rayon_km: 15, date: today(), ville: baseName() }; // mail sans lieu : ta ville de base
  $('#fields').innerHTML = FIELDS.map(([k, label, wide, type = 'text']) =>
    `<div class="${wide ? 'wide' : ''}"><label for="f-${k}">${label}</label><input id="f-${k}" name="${k}" type="${type}" value="${esc(fiche[k] || defaults[k] || '')}"></div>`).join('');
  const chosen = Object.fromEntries((fiche.categories || []).filter(c => CATEGORIES[c.key]).map(c => [c.key, c]));
  $('#cats').innerHTML = Object.entries(CATEGORIES).map(([k, c]) =>
    `<label><input type="checkbox" name="cat" value="${k}" ${chosen[k] ? 'checked' : ''}> ${esc(c.label)}${chosen[k] ? ` <span class="why">— ${esc(chosen[k].pourquoi)}</span>` : ''}</label>`).join('');
  $('#fiche').hidden = false;
  current.fiche = fiche;
}

function readForm() {
  const f = Object.fromEntries(FIELDS.map(([k]) => [k, $('#f-' + k).value.trim()]));
  f.rayon_km = Number(f.rayon_km) || 15;
  const old = Object.fromEntries((current.fiche?.categories || []).map(c => [c.key, c]));
  f.categories = [...document.querySelectorAll('#cats input:checked')].map(i => old[i.value] || { key: i.value, poids: 3, pourquoi: 'ajouté à la main' });
  return f;
}

// ---------- Étape 2 : recherche des lieux ----------
const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
$('#fiche').onsubmit = e => {
  e.preventDefault();
  busy(e.submitter || $('#fiche button'), () => search('ia'));
};
$('#btn-osm').onclick = e => busy(e.target, () => search('osm'));

const sleep = ms => new Promise(ok => setTimeout(ok, ms));
// Géocodeur de l'IGN (Géoplateforme) : gratuit, sans clé, très complet pour la France. En cas de panne : liste vide.
// Les échecs sont comptés pour être affichés : un IGN injoignable ne doit pas passer inaperçu.
let ignErrors = 0, ignLastError = '';
const ign = (index, q) => getJson(`https://data.geopf.fr/geocodage/search?index=${index}&limit=5&q=${encodeURIComponent(q)}`)
  .then(j => j.features || [], err => { console.warn('IGN', err); ignErrors++; ignLastError = err.message; return []; });
// Nominatim : 1 requête par seconde maximum (règle d'usage du service gratuit).
let lastNominatim = 0;
async function rawNominatim(q, limit, extra = '') {
  await sleep(Math.max(0, lastNominatim + 1100 - Date.now()));
  lastNominatim = Date.now();
  return getJson(`https://nominatim.openstreetmap.org/search?format=json&limit=${limit}&countrycodes=fr&q=${encodeURIComponent(q)}${extra}`);
}
async function nominatim(q, limit = 1) {
  let b = store.get('baseGeo', null);
  if (b?.name !== baseName()) {
    const g = (await rawNominatim(baseName(), 1))[0];
    b = g && { name: baseName(), lat: +g.lat, lon: +g.lon };
    if (b) store.set('baseGeo', b);
  }
  // Préférence (pas obligation) pour ~150 km autour de la base : « Toulouse Nord » ou un château homonyme sont pris près de chez toi.
  return rawNominatim(q, limit, b ? `&viewbox=${b.lon - 2},${b.lat + 1.4},${b.lon + 2},${b.lat - 1.4}` : '');
}

// Mode principal : l'IA propose des lieux réels, puis chacun est vérifié et placé sur la carte via Nominatim.
async function proposeWithAI(fiche, centers) {
  ignErrors = 0;
  status('L’IA cherche les meilleurs lieux pour ce véhicule et ce client…');
  const props = normalizeProposals(await gemini(`Tu es repéreur de lieux pour un photographe automobile basé à ${baseName()}, qui connaît bien la région.
Profil du shooting : ${JSON.stringify({ ...fiche, client: undefined, categories: fiche.categories.map(c => CATEGORIES[c.key]?.label) })}
${sunLine(shootDay(fiche), centers[0])} : adapte les conseils de prise de vue à ces horaires.
Propose 12 à 15 lieux RÉELS, à moins de ${fiche.rayon_km} km de : ${centers.map(c => c.name).join(', ')}.
Choisis-les pour CE véhicule et CE client : style et image de la marque, décor qui met en valeur la couleur, ambiance et types de plans demandés. Si le client veut des plans en mouvement, inclus 2 ou 3 routes adaptées (peu fréquentées, bon revêtement, belle vue).
Écarte : accès privé difficile, chemins non goudronnés si voiture basse, manque d'espace si grand gabarit.
RÈGLE ABSOLUE : ne propose QUE des lieux dont tu es certain qu'ils existent ET qu'ils sont dans la commune indiquée (attention aux confusions avec d'autres villes). En cas de doute, ne le propose pas : mieux vaut 8 lieux sûrs que 15 douteux. Un seul lieu par entrée (pas de « A / B »). Donne le nom exact tel qu'il apparaît sur une carte, sa commune et son adresse postale précise (numéro, rue, code postal, commune) ; pour une route, l'adresse d'un point de départ précis.
Réponds UNIQUEMENT en JSON : [{"nom":"…","commune":"…","adresse":"…","type":"ex : domaine viticole, bâtiment contemporain, route de campagne","score":85,"raison":"pourquoi ce lieu va avec ce véhicule et ce client (1-2 phrases)","conseil":"angle, heure, autorisation à demander, accès"}]`));
  const out = [], maxKm = fiche.rayon_km + 10;
  for (const [n, r] of props.entries()) {
    status(`Vérification des lieux sur la carte… ${n + 1}/${props.length}`);
    const base = { name: r.nom, commune: r.commune, adresse: r.adresse, cat: 'ia', score: r.score, raison: r.raison, conseil: r.conseil };
    const place = (pos, id, how, src) => out.push({ ...base, ...pos, id, verified: true, src, typeLabel: `${r.type} – ${r.commune} · ${how}` });
    // 1) nom dans la base IGN (châteaux, lieux-dits, musées…), la plus complète pour la France
    // L'IA écrit parfois « A / B » : on essaie le nom entier puis chaque partie.
    let pos = null;
    for (const nom of [r.nom, ...r.nom.split(/\s+[\/–-]\s+/).filter(x => x !== r.nom)]) {
      pos = matchPoi(await ign('poi', `${nom} ${r.commune}`), nom, centers, maxKm, r.commune);
      if (pos) break;
    }
    if (pos) { place(pos, `ign/${n}`, '✔ position vérifiée (IGN)', 'IGN'); continue; }
    // 2) adresse donnée par l'IA, trouvée au numéro près par l'IGN
    pos = r.adresse && matchAddress(await ign('address', r.adresse), centers, maxKm);
    if (pos) { place(pos, `adr/${n}`, `≈ position d'après l'adresse « ${r.adresse} »${pos.precise ? '' : ' (début de la rue)'} – à confirmer`, 'adresse'); continue; }
    // 3) OpenStreetMap « nom, commune » (le nom seul est exclu : trop d'homonymes, ex : plusieurs « Route des Vins »)
    const hit = r.commune && (await nominatim(`${r.nom}, ${r.commune}`)).find(g => nearestKm(centers, { lat: +g.lat, lon: +g.lon }) <= maxKm);
    if (hit) { place({ lat: +hit.lat, lon: +hit.lon }, `${hit.osm_type}/${hit.osm_id}`, '✔ position vérifiée (OpenStreetMap)', 'OSM'); continue; }
    // Introuvable : on le garde en bas de liste, épinglé sur sa commune, avec un avertissement.
    const town = r.commune ? await nominatim(r.commune) : [];
    if (town.length) out.push({ ...base, id: `ia/${n}`, lat: +town[0].lat, lon: +town[0].lon, verified: false,
      typeLabel: `${r.type} – ${r.commune} · ⚠ introuvable sur la carte : vérifie qu'il existe (repère placé sur la commune)` });
  }
  for (const p of out) p.dist = nearestKm(centers, p);
  return out.sort((a, b) => b.verified - a.verified || b.score - a.score);
}

// Le serveur principal refuse souvent (502 « at capacity ») puis accepte quelques secondes plus tard :
// on alterne avec les miroirs en espaçant les essais. Renvoie les lieux trouvés, ou null si tout a échoué.
// Résultats gardés 30 jours : relancer ne refait que les types échoués, et une même région répond tout de suite.
const CACHE_DAYS = 30;
async function overpass(query) {
  const hit = store.get('osmCache', {})[query];
  if (hit && Date.now() - hit.t < CACHE_DAYS * 864e5) return hit.places;
  const tries = [OVERPASS[0], OVERPASS[1], OVERPASS[0], OVERPASS[2], OVERPASS[0]];
  for (const [n, server] of tries.entries()) {
    try {
      const places = parseOverpass(await getJson(server, { method: 'POST', body: new URLSearchParams({ data: query }), signal: AbortSignal.timeout(150000) }));
      const cache = Object.fromEntries(Object.entries(store.get('osmCache', {})).filter(([, v]) => Date.now() - v.t < CACHE_DAYS * 864e5));
      cache[query] = { t: Date.now(), places };
      try { store.set('osmCache', cache); } catch { localStorage.removeItem('replieu.osmCache'); } // stockage plein : on vide le cache, jamais l'historique
      return places;
    }
    catch (err) {
      console.warn(server, err);
      if (n < tries.length - 1) await new Promise(ok => setTimeout(ok, (8 + n * 6) * 1000));
    }
  }
  return null;
}

async function search(mode) {
  const fiche = readForm();
  if (!fiche.ville) throw new Error('Indique une ville ou un secteur.');
  if (mode === 'osm' && !fiche.categories.length) throw new Error('Coche au moins un type de lieu.');

  status('Localisation du ou des secteurs…');
  const centers = [];
  for (const s of splitSecteurs(fiche.ville)) {
    const geo = await nominatim(s);
    if (!geo.length) throw new Error(`Secteur « ${s} » introuvable. Précise (ex : « Annecy, Haute-Savoie »).`);
    centers.push({ lat: +geo[0].lat, lon: +geo[0].lon, name: s });
  }
  // Garde-fou : un secteur mal compris (ex : « Toulouse Nord » pris pour le département du Nord) tombe loin des autres.
  for (const c of centers) {
    const others = centers.filter(o => o !== c);
    if (others.length && nearestKm(others, c) > 100)
      throw new Error(`Le secteur « ${c.name} » a été placé loin des autres : précise-le dans la fiche (ex : « Toulouse, Haute-Garonne »).`);
  }
  const favs = store.get('favs', [])
    .map(f => ({ ...f, cat: 'favori', tags: { note: f.note }, dist: nearestKm(centers, f) }))
    .filter(f => f.dist <= fiche.rayon_km);

  if (mode === 'ia') {
    const found = await proposeWithAI(fiche, centers);
    const ranked = [...favs.map(f => ({ ...f, score: null, raison: 'Ton spot favori', conseil: f.note })), ...found];
    if (!ranked.length) throw new Error('Aucun lieu proposé : élargis le rayon ou précise les besoins, puis relance.');
    current = { fiche, centers, results: ranked, retenus: [], mail: current.mail };
    render();
    const count = src => found.filter(p => p.src === src).length;
    const unverified = found.filter(p => !p.verified).length;
    status(`${found.length} lieu(x) proposé(s) par l’IA. Bilan des points GPS : ${count('IGN')} vérifié(s) IGN · ${count('adresse')} d'après l'adresse · ${count('OSM')} vérifié(s) OpenStreetMap · ${unverified} introuvable(s) (centre de la commune).` +
      (ignErrors ? ` ⚠ Le service IGN n'a pas répondu (${ignErrors} fois : ${ignLastError}). Vérifie ta connexion, ou désactive la « protection contre le suivi » du navigateur pour cette page.` : ' Vérifie toujours l’accès et les autorisations sur place.'),
      unverified > 0 || ignErrors > 0);
    return;
  }

  const keys = fiche.categories.map(c => c.key);
  status(`Recherche des lieux sur OpenStreetMap… 0/${keys.length} types traités (serveurs gratuits lents : 30 s à 3 min).`);
  // Une requête par type de lieu, 2 en parallèle (limite par IP d'Overpass) : si un type échoue, on garde les autres.
  const queue = [...fiche.categories].sort((a, b) => b.poids - a.poids).map(c => c.key), failed = []; // les plus importants d'abord
  let found = [], done = 0;
  await Promise.all([0, 1].map(async () => {
    for (let k; (k = queue.shift());) {
      const places = await overpass(buildOverpassQuery([k], centers, fiche.rayon_km));
      if (places) found.push(...places); else failed.push(CATEGORIES[k].label);
      status(`Recherche des lieux sur OpenStreetMap… ${++done}/${keys.length} types traités.`);
    }
  }));
  if (failed.length === keys.length) throw new Error('Les serveurs gratuits OpenStreetMap sont tous saturés en ce moment. Réessaie dans quelques minutes.');
  found = [...new Map(found.map(p => [p.id, p])).values()]; // un lieu peut sortir dans deux types
  const candidates = [...favs, ...pickCandidates(found, centers, fiche.rayon_km)];
  if (!candidates.length) throw new Error('Aucun lieu trouvé : augmente le rayon ou coche d’autres types de lieux.');

  status(`${candidates.length} lieux trouvés. Classement par l’IA selon le véhicule et le client…`);
  const usefulTags = ['historic', 'building', 'architect', 'start_date', 'heritage', 'wikipedia', 'access', 'fee', 'opening_hours', 'surface', 'stars', 'note'];
  const lines = candidates.map((p, i) => {
    const t = usefulTags.filter(k => p.tags[k]).map(k => `${k}=${p.tags[k]}`).join(', ');
    return `${i} | ${p.name} | ${p.cat === 'favori' ? 'SPOT FAVORI DU PHOTOGRAPHE' : CATEGORIES[p.cat].label} | ${p.dist.toFixed(1)} km | ${t}`;
  }).join('\n');

  let ranked;
  try {
    const reply = await gemini(`Tu aides un photographe automobile à choisir des lieux de shooting.
Profil du shooting : ${JSON.stringify({ ...fiche, client: undefined, categories: fiche.categories.map(c => `${c.key} (poids ${c.poids})`) })}
Voici des lieux trouvés sur OpenStreetMap autour de ${fiche.ville} (rayon ${fiche.rayon_km} km).
Classe les 15 meilleurs pour CE véhicule et CE client. Favorise : cohérence avec le style et l'image de la marque, décor qui met en valeur la couleur, attentes du client, spots favoris du photographe.
Pénalise : accès privé ou payant probable, chemin non goudronné si voiture basse, manque d'espace si grand gabarit, lieu trop fréquenté pour le moment souhaité.
Réponds UNIQUEMENT en JSON : [{"i":0,"score":85,"raison":"pourquoi ce lieu va avec ce véhicule et ce client (1-2 phrases)","conseil":"conseil de prise de vue : angle, heure, point d'attention (autorisation, accès)"}]
Lieux (index | nom | type | distance | infos) :
${lines}`);
    ranked = reply
      .filter(r => Number.isInteger(r.i) && candidates[r.i])
      .map(r => ({ ...candidates[r.i], score: Math.max(0, Math.min(100, Number(r.score) || 0)), raison: String(r.raison || ''), conseil: String(r.conseil || '') }))
      .sort((a, b) => b.score - a.score);
  } catch (err) {
    // L'IA a échoué : on montre quand même les lieux, triés par poids du type puis distance.
    console.error(err);
    const poids = Object.fromEntries(fiche.categories.map(c => [c.key, c.poids]));
    ranked = candidates.sort((a, b) => (poids[b.cat] ?? 6) - (poids[a.cat] ?? 6) || a.dist - b.dist).slice(0, 20)
      .map(p => ({ ...p, score: null, raison: '', conseil: '' }));
    status(`Classement IA indisponible (${err.message}). Lieux affichés par type et distance.` + failedNote(failed), true);
  }

  // Les spots favoris dans le rayon passent toujours en tête, même si l'IA les a écartés.
  // On complète les lieux déjà proposés par l'IA pour ce client au lieu de les remplacer.
  const prevIA = (current.results || []).filter(r => r.cat === 'ia');
  ranked = [...favs.map(f => ranked.find(r => r.id === f.id) || { ...f, score: null, raison: 'Ton spot favori', conseil: f.note }),
    ...prevIA, ...ranked.filter(r => r.cat !== 'favori' && !prevIA.some(p => p.id === r.id))];
  current = { fiche, centers, results: ranked, retenus: [], mail: current.mail };
  render();
  if (ranked.every(r => r.score !== null)) status(`${ranked.length} lieux proposés. Vérifie toujours l’accès et les autorisations sur place.` + failedNote(failed), failed.length > 0);
}

const failedNote = failed => failed.length ? ` ⚠ Non cherchés (serveur saturé) : ${failed.join(', ')}. Reclique sur « Chercher plus de lieux » dans quelques minutes : seuls ces types seront refaits.` : '';

// ---------- Affichage ----------
function render() {
  const { results, fiche } = current;
  const centers = current.centers || [current.center]; // anciens clients de l'historique : un seul centre
  layer.clearLayers();
  const bounds = centers.map(c => [c.lat, c.lon]);
  $('#sun').textContent = sunLine(shootDay(fiche), centers[0]);
  for (const c of centers) L.circle([c.lat, c.lon], { radius: fiche.rayon_km * 1000, color: '#d4a24c', weight: 1, fillOpacity: .03 }).addTo(layer);
  $('#results').innerHTML = results.map((p, n) => {
    const isFav = p.cat === 'favori';
    const label = isFav ? '★ Spot favori' : (p.typeLabel || CATEGORIES[p.cat]?.label);
    const fill = isFav ? '#d4a24c' : p.verified === false ? '#888' : '#4c8bd4';
    const m = L.circleMarker([p.lat, p.lon], { radius: 9, color: isFav ? '#d4a24c' : '#fff', fillColor: fill, fillOpacity: .9, weight: 2, dashArray: p.verified === false ? '3' : null })
      .bindTooltip(`${n + 1}. ${esc(p.name)}`).bindPopup(`<b>${n + 1}. ${esc(p.name)}</b><br>${esc(label)}`).addTo(layer);
    markers[p.id] = m;
    bounds.push([p.lat, p.lon]);
    const ll = `${(+p.lat).toFixed(5)},${(+p.lon).toFixed(5)}`;
    const approx = p.verified === false;
    return `<li data-id="${esc(p.id)}" class="${isFav ? 'fav' : ''}">
      <div class="head"><strong>${esc(p.name)}</strong>${p.score !== null ? `<span class="score">${p.score}/100</span>` : ''}</div>
      <div class="meta">${esc(label)} · ${p.dist.toFixed(1)} km</div>
      ${p.raison ? `<p>${esc(p.raison)}</p>` : ''}
      ${p.conseil ? `<p class="meta">📷 ${esc(p.conseil)}</p>` : ''}
      <div class="links">
        <button type="button" class="gps" data-gps="${ll}" title="Copier les coordonnées GPS">📍 ${ll}${approx ? ' (centre de la commune)' : ''}</button>
        <a href="https://www.google.com/maps/search/?api=1&query=${ll}" target="_blank" rel="noopener">Google Maps</a>
        ${approx ? `<a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${p.name} ${p.commune || ''}`)}" target="_blank" rel="noopener">Chercher par nom</a>` : ''}
        <a href="https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${ll}" target="_blank" rel="noopener">Street View</a>
        ${/^(node|way|relation)\//.test(p.id) ? `<a href="https://www.openstreetmap.org/${esc(p.id)}" target="_blank" rel="noopener">Fiche OSM</a>` : ''}
        <label><input type="checkbox" class="keep" ${current.retenus?.includes(p.id) ? 'checked' : ''}> Retenu</label>
      </div></li>`;
  }).join('');
  map.fitBounds(bounds, { padding: [30, 30] });
  $('#results-wrap').hidden = false;
}

$('#results').onclick = e => {
  const gps = e.target.closest('.gps');
  if (gps) {
    navigator.clipboard.writeText(gps.dataset.gps).then(() => status(`Coordonnées copiées : ${gps.dataset.gps}`), () => prompt('Copie les coordonnées :', gps.dataset.gps));
    return;
  }
  const li = e.target.closest('li');
  if (!li || e.target.closest('a, label')) return;
  const m = markers[li.dataset.id];
  if (m) {
    map.setView(m.getLatLng(), 16); m.openPopup();
    if (matchMedia('(max-width: 800px)').matches) $('#map').scrollIntoView({ behavior: 'smooth' }); // sur téléphone la carte est sous la liste
  }
};
$('#results').onchange = e => {
  if (!e.target.classList.contains('keep')) return;
  const id = e.target.closest('li').dataset.id;
  current.retenus = e.target.checked ? [...new Set([...(current.retenus || []), id])] : current.retenus.filter(x => x !== id);
};

// ---------- Fiche repérage à envoyer au client ----------
$('#btn-client').onclick = async () => {
  const { fiche, results, retenus = [] } = current;
  const picked = results.filter(p => retenus.includes(p.id));
  if (!picked.length) return status('Coche « Retenu » sur les lieux à proposer au client, puis recommence.', true);
  const centers = current.centers || [current.center];
  const text = [
    `Proposition de lieux de shooting – ${[fiche.marque, fiche.modele].filter(Boolean).join(' ')}`,
    sunLine(shootDay(fiche), centers[0]).split('\n')[0],
    '',
    ...picked.map((p, i) => {
      const ll = `${(+p.lat).toFixed(5)},${(+p.lon).toFixed(5)}`;
      return [`${i + 1}. ${p.name}${p.commune ? ` (${p.commune})` : ''}${p.verified === false ? ' – position à confirmer' : ''}`,
        p.raison && `   ${p.raison}`,
        `   GPS : ${ll}`,
        `   Carte : https://www.google.com/maps/search/?api=1&query=${ll}`,
        `   Street View : https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${ll}`].filter(Boolean).join('\n');
    }),
  ].join('\n');
  await copyOrDownload(text, 'fiche-reperage.txt', `Fiche copiée (${picked.length} lieu(x)) : colle-la dans ton mail au client.`);
};

async function copyOrDownload(text, filename, okMsg) {
  try { await navigator.clipboard.writeText(text); status(okMsg); }
  catch { // presse-papiers refusé (site non https) : on télécharge un fichier texte à la place
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })), download: filename });
    a.click(); URL.revokeObjectURL(a.href);
    status(`Texte téléchargé (${filename}).`);
  }
}

// ---------- Réponse au mail du client ----------
const DEFAULT_PROFIL = `JLR Photographie – photographe automobile & corporate basé à Toulouse, intervient à Toulouse et dans toute l'Occitanie.
Slogan : « L'art de sublimer votre image ».
Particuliers (automobile), tarifs hors frais de déplacement :
- Pack 10 photos : à partir de 60 € – 10 photos retouchées HD, lieu choisi selon le véhicule, mise en scène, fichiers impression & web.
- Pack 15 photos (recommandé) : à partir de 80 € – 15 photos retouchées HD, sélection élargie.
- Pack Premium : à partir de 150 € – 20 photos retouchées HD dont 5 en rolling shot, lieu d'exception choisi pour le véhicule.
- Option rolling shot : + 50 € (5 photos en roulage, effet de filé).
- Bon cadeau possible.
Livraison sous 1 à 2 semaines via une galerie privée en ligne. Conseil : véhicule propre, jantes soignées.
Professionnels : portraits, reportages d'atelier / concession / événement, véhicules pour marques et garages, contenus web et réseaux – sur devis après un court échange.
Références : DS Toulouse Montaudran, Ewigo Balma, USAutoparts.
Ton : vouvoiement, première personne (« je »), passionné et élégant, vocabulaire photo/auto.`;
const profil = () => store.get('profil', '') || DEFAULT_PROFIL;

$('#btn-reply').onclick = e => busy(e.target, async () => {
  const { fiche, mail, results = [], retenus = [] } = current;
  if (!mail) return status('Analyse d’abord le mail du client (étape 1).', true);
  const f = fiche || {};
  const picked = results.filter(p => retenus.includes(p.id));
  const centers = current.centers || (current.center ? [current.center] : []);
  status('Rédaction de la réponse par l’IA…');
  const exemples = anonymize(store.get('exemples', ''));
  const r = await gemini(`Tu rédiges la réponse d'un photographe automobile à un mail client, en son nom et à la première personne.
Mon activité (seule source pour les prestations et les prix, n'invente aucun autre tarif, délai ou condition) :
"""
${profil()}
"""
${exemples ? `Exemples de mes propres réponses : imite leur ton, leur longueur, leurs formules d'accroche et de fin.
"""
${exemples}
"""` : ''}
Mail du client (noms masqués) :
"""
${mail}
"""
Ce que j'ai compris de sa demande : ${JSON.stringify({ ...f, client: undefined, categories: undefined })}
${picked.length ? `Lieux que je propose (sans coordonnées) : ${picked.map(p => `${p.name}${p.commune ? ` (${p.commune})` : ''}`).join(' ; ')}` : "Je n'ai pas encore choisi de lieux : dis que je proposerai des lieux adaptés à son véhicule."}
${centers.length && f.date ? `Lumière le jour prévu : ${sunLine(shootDay(f), centers[0]).split('\n')[0]}` : ''}
Règles : réponds point par point à ses questions ; recommande la formule la plus adaptée parmi mes tarifs en rappelant « hors frais de déplacement » ; ne promets aucune date ni disponibilité, propose d'en convenir ; pour un professionnel, propose un devis ; termine par une question ou une proposition d'étape suivante. Commence par « Bonjour {PRENOM}, » (n'écris jamais de nom) et ne mets pas de signature.
Réponds UNIQUEMENT avec un objet JSON : {"objet":"objet du mail","reponse":"texte complet"}`);
  showReply(r, f);
  status('Brouillon rédigé : retouche-le si besoin, puis « Reformuler » pour une version propre.');
});

const signature = () => store.get('signature', '') || 'JLR Photographie';
function showReply(r, f) {
  if (typeof r?.reponse !== 'string') throw new Error("L'IA n'a pas renvoyé de réponse. Relance.");
  $('#reply').value = `Objet : ${String(r.objet || '').slice(0, 150)}\n\n${fillGreeting(r.reponse, f.client)}\n\n${signature()}`;
  current.reponse = $('#reply').value;
}

// Reformule le texte de la zone (brouillon de l'IA retouché, ou tes propres notes) dans ton style.
$('#btn-reformule').onclick = e => busy(e.target, async () => {
  const f = current.fiche || {};
  let draft = $('#reply').value.trim();
  if (!draft) return status('Écris d’abord un brouillon (ou clique « Rédiger la réponse »).', true);
  const sig = signature();
  if (draft.endsWith(sig)) draft = draft.slice(0, -sig.length).trim(); // la signature est remise après
  draft = anonymize(maskClient(draft, f.client));
  const consigne = $('#reformule-consigne').value.trim();
  const exemples = anonymize(store.get('exemples', ''));
  status('Reformulation par l’IA…');
  const r = await gemini(`Tu es un photographe automobile. Reformule ce brouillon de réponse à un client pour qu'il soit clair, fluide et professionnel, dans mon style.
Garde TOUTES les informations, prix, propositions et questions du brouillon ; n'ajoute aucun prix, date ou engagement qui n'y est pas. Corrige l'orthographe.
${consigne ? `Consigne : ${consigne}` : 'Garde à peu près la même longueur.'}
Mon activité et mon ton :
"""
${profil()}
"""
${exemples ? `Exemples de mes propres réponses (imite le ton) :
"""
${exemples}
"""` : ''}
${current.mail ? `Mail du client auquel je réponds (noms masqués) :
"""
${current.mail}
"""` : ''}
Brouillon :
"""
${draft}
"""
Garde « {PRENOM} » et « [nom] » tels quels, commence par « Bonjour {PRENOM}, » et ne mets pas de signature.
Réponds UNIQUEMENT avec un objet JSON : {"objet":"objet du mail","reponse":"texte complet"}`);
  showReply(r, f);
  status('Reformulé : relis avant d’envoyer. Tu peux retoucher et reformuler encore.');
});
$('#reply').oninput = () => { current.reponse = $('#reply').value; };
$('#btn-reply-copy').onclick = () => copyOrDownload($('#reply').value, 'reponse-client.txt', 'Réponse copiée : colle-la dans ton mail.');

// ---------- Historique ----------
$('#btn-save').onclick = () => {
  const h = store.get('history', []);
  const f = current.fiche;
  current.id ||= Date.now(); // re-enregistrer un client rouvert le met à jour au lieu de le dupliquer
  const entry = { id: current.id, date: new Date().toLocaleString('fr-FR'), titre: `${f.client ? f.client + ' – ' : ''}${f.marque} ${f.modele} – ${f.ville}`, ...current };
  store.set('history', [entry, ...h.filter(x => x.id !== entry.id)]);
  status('Client enregistré dans l’historique.');
};

const fold = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
$('#history-search').oninput = () => renderHistory();
function renderHistory() {
  const q = fold($('#history-search').value.trim());
  const all = store.get('history', []);
  const h = all.filter(x => fold(`${x.titre} ${x.date} ${x.fiche?.besoins || ''}`).includes(q));
  $('#history').innerHTML = !all.length ? '<li class="hint">Aucun client enregistré.</li>' : !h.length ? '<li class="hint">Aucun client ne correspond.</li>' : h.map(x =>
    `<li><span>${esc(x.titre)} <span class="hint">${esc(x.date)} · ${x.retenus?.length || 0} retenu(s)</span></span>
     <span><button type="button" data-open="${x.id}">Ouvrir</button> <button type="button" data-del="${x.id}">Suppr.</button></span></li>`).join('');
  const favs = store.get('favs', []);
  $('#favs').innerHTML = favs.length ? favs.map(f =>
    `<li><span>★ ${esc(f.name)} <span class="hint">${esc(f.note)}</span></span><button type="button" data-delfav="${esc(f.id)}">Suppr.</button></li>`).join('')
    : '<li class="hint">Clique sur la carte pour ajouter un spot.</li>';
}

$('#btn-history').onclick = () => { renderHistory(); $('#dlg-history').showModal(); };
$('#dlg-history').onclick = e => {
  const { open, del, delfav } = e.target.dataset;
  if (open) {
    const x = store.get('history', []).find(x => String(x.id) === open);
    current = { id: x.id, fiche: x.fiche, center: x.center, centers: x.centers, results: x.results, retenus: x.retenus || [], mail: x.mail, reponse: x.reponse };
    $('#reply-wrap').hidden = false; $('#reply').value = x.reponse || '';
    fillForm(x.fiche);
    render();
    $('#dlg-history').close();
  }
  if (del && confirm('Supprimer ce client de l’historique ?')) { store.set('history', store.get('history', []).filter(x => String(x.id) !== del)); renderHistory(); }
  if (delfav && confirm('Supprimer ce spot favori ?')) { store.set('favs', store.get('favs', []).filter(f => f.id !== delfav)); renderHistory(); }
};

// ---------- Réglages + sauvegarde ----------
$('#btn-settings').onclick = () => {
  $('#api-key').value = store.get('apiKey', '');
  $('#api-model').value = store.get('model', '');
  $('#base').value = store.get('base', '');
  $('#profil').value = profil();
  $('#exemples').value = store.get('exemples', '');
  $('#signature').value = store.get('signature', '');
  $('#dlg-settings').showModal();
};
$('#btn-settings-ok').onclick = () => {
  store.set('apiKey', $('#api-key').value.trim());
  store.set('model', $('#api-model').value.trim());
  store.set('base', $('#base').value.trim());
  const p = $('#profil').value.trim();
  store.set('profil', p === DEFAULT_PROFIL ? '' : p); // vide = suit le profil par défaut
  store.set('exemples', $('#exemples').value.trim());
  store.set('signature', $('#signature').value.trim());
};
$('#btn-export').onclick = () => {
  const blob = new Blob([JSON.stringify({ history: store.get('history', []), favs: store.get('favs', []), profil: store.get('profil', ''), exemples: store.get('exemples', ''), signature: store.get('signature', '') }, null, 2)], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `replieu-sauvegarde-${new Date().toISOString().slice(0, 10)}.json` });
  a.click();
  URL.revokeObjectURL(a.href);
};
$('#file-import').onchange = async e => {
  try {
    const data = JSON.parse(await e.target.files[0].text());
    if (!Array.isArray(data.history) || !Array.isArray(data.favs)) throw new Error('format');
    if (!confirm(`Importer ${data.history.length} client(s) et ${data.favs.length} favori(s) ? Ils s'ajoutent à ceux existants.`)) return;
    const merge = (a, b) => [...new Map([...a, ...b].map(x => [x.id, x])).values()];
    store.set('history', merge(store.get('history', []), data.history));
    store.set('favs', merge(store.get('favs', []), data.favs));
    for (const k of ['profil', 'exemples', 'signature']) if (typeof data[k] === 'string' && data[k]) store.set(k, data[k]);
    alert('Import terminé.');
  } catch { alert('Fichier de sauvegarde invalide.'); }
  e.target.value = '';
};

if (!store.get('apiKey', '')) status('Première utilisation : ajoute ta clé API Gemini gratuite dans Réglages.');
