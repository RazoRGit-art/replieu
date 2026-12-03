// Logique pure (sans DOM) : testable avec `node test.mjs`.

// Catalogue des types de lieux cherchés sur OpenStreetMap. L'IA ne peut choisir que ces clés.
export const CATEGORIES = {
  chateau: { label: 'Château / manoir / palais', q: ['nwr["historic"~"^(castle|manor|palace)$"]'] },
  patrimoine: { label: 'Monument / abbaye / patrimoine', q: ['nwr["historic"~"^(monument|monastery|church|city_gate|ruins)$"]["name"]'] },
  architecture: { label: 'Architecture remarquable / musée', q: ['nwr["building"]["architect"]', 'nwr["tourism"="museum"]["name"]', 'nwr["amenity"="arts_centre"]["name"]'] },
  quartier_affaires: { label: "Tours / quartier d'affaires", q: ['nwr["building"]["building:levels"~"^([2-9][0-9]|[1-9][0-9]{2})$"]'] },
  pont: { label: 'Pont / viaduc', q: ['way["man_made"="bridge"]["name"]', 'way["bridge"="viaduct"]["name"]'] },
  parking_etages: { label: 'Parking à étages / toit-terrasse', q: ['nwr["amenity"="parking"]["parking"~"^(multi-storey|rooftop)$"]'] },
  industriel: { label: 'Site industriel / friche', q: ['nwr["man_made"="works"]', 'nwr["historic"="industrial"]', 'nwr["landuse"="brownfield"]'] },
  hotel_luxe: { label: 'Hôtel de luxe (4-5★)', q: ['nwr["tourism"="hotel"]["stars"~"^[45]"]'] },
  domaine_viticole: { label: 'Domaine viticole / cave', q: ['nwr["craft"="winery"]', 'nwr["tourism"="wine_cellar"]'] },
  jardin: { label: 'Jardin / parc remarquable', q: ['nwr["leisure"="garden"]["name"]', 'nwr["leisure"="park"]["heritage"]'] },
  golf: { label: 'Golf', q: ['nwr["leisure"="golf_course"]'] },
  port: { label: 'Port / marina / quai', q: ['nwr["leisure"="marina"]', 'nwr["harbour"="yes"]["name"]'] },
  phare: { label: 'Phare', q: ['nwr["man_made"="lighthouse"]'] },
  plage: { label: 'Plage', q: ['nwr["natural"="beach"]["name"]'] },
  lac: { label: "Lac / plan d'eau", q: ['nwr["natural"="water"]["water"~"^(lake|reservoir)$"]["name"]'] },
  point_de_vue: { label: 'Point de vue', q: ['node["tourism"="viewpoint"]'] },
  col: { label: 'Col / route de montagne', q: ['node["mountain_pass"="yes"]', 'node["natural"="saddle"]["name"]'] },
  circuit: { label: 'Circuit automobile', q: ['nwr["highway"="raceway"]["name"]', 'nwr["sport"="motor"]["name"]'] },
  aerodrome: { label: 'Aérodrome / hangar', q: ['nwr["aeroway"="aerodrome"]'] },
};

// "Toulouse Nord / Fronton ou Blagnac" -> ["Toulouse Nord", "Fronton", "Blagnac"] (5 secteurs max).
export const splitSecteurs = text => String(text).split(/\s*[\/;]\s*|\s+(?:ou|et)\s+/i).map(s => s.trim()).filter(Boolean).slice(0, 5);

export const clampRadius = km => Math.min(Math.max(Number(km) || 15, 1), 100);

// Une seule requête Overpass sur le rectangle qui englobe tous les secteurs (bien plus rapide que plusieurs "around").
// Les lieux hors rayon sont retirés ensuite par pickCandidates. Un marqueur "cat" précède chaque groupe de résultats.
export function buildOverpassQuery(keys, centers, radiusKm, perCat = 100) {
  const r = clampRadius(radiusKm);
  const dLat = r / 111, dLon = c => r / (111 * Math.cos(c.lat * Math.PI / 180));
  const f = x => Number(x).toFixed(4);
  const bbox = `(${f(Math.min(...centers.map(c => c.lat - dLat)))},${f(Math.min(...centers.map(c => c.lon - dLon(c))))},` +
    `${f(Math.max(...centers.map(c => c.lat + dLat)))},${f(Math.max(...centers.map(c => c.lon + dLon(c))))})`;
  const blocks = keys.filter(k => CATEGORIES[k]).map((k, i) =>
    `(${CATEGORIES[k].q.map(s => s + bbox + ';').join('')})->.c${i};make cat name="${k}";out;.c${i} out center ${perCat};`);
  return `[out:json][timeout:180];${blocks.join('')}`;
}

export function parseOverpass(json) {
  const seen = new Set(), out = [];
  let cat = null;
  for (const el of json.elements || []) {
    if (el.type === 'cat') { cat = el.tags?.name; continue; }
    const id = `${el.type}/${el.id}`;
    const lat = el.lat ?? el.center?.lat, lon = el.lon ?? el.center?.lon;
    // Un même lieu est souvent cartographié deux fois (point + contour) : même nom au même endroit = doublon.
    const twin = el.tags?.name && `${el.tags.name}|${lat?.toFixed(2)}|${lon?.toFixed(2)}`;
    if (!cat || seen.has(id) || seen.has(twin) || lat == null) continue;
    seen.add(id);
    if (twin) seen.add(twin);
    out.push({ id, cat, lat, lon, name: el.tags?.name || CATEGORIES[cat].label, tags: el.tags || {} });
  }
  return out;
}

export function distanceKm(a, b) {
  const R = 6371, rad = x => x * Math.PI / 180;
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export const nearestKm = (centers, p) => Math.min(...centers.map(c => distanceKm(c, p)));

// Garde une liste courte à envoyer à l'IA : lieux "notables" (wikipedia/patrimoine) d'abord, puis les plus proches.
export function pickCandidates(places, centers, radiusKm, perCat = 15, max = 80) {
  const notable = p => (p.tags.wikipedia || p.tags.wikidata || p.tags.heritage) ? 0 : 1;
  const byCat = {};
  for (const p of places) {
    p.dist = nearestKm(centers, p);
    if (p.dist <= clampRadius(radiusKm)) (byCat[p.cat] ||= []).push(p);
  }
  return Object.values(byCat)
    .flatMap(list => list.sort((a, b) => notable(a) - notable(b) || a.dist - b.dist).slice(0, perCat))
    .slice(0, max);
}

// Retire la signature (tout ce qui suit « Cordialement »…) et masque dans tout le mail les noms qu'elle contenait
// (« Jeanne Martin », « Exemple Prestige Auto »), puis e-mails, téléphones, plaques et comptes @.
// Limite : un nom absent de la signature n'est pas détectable de façon fiable.
const CLOSING = /^[ \t]*(?:bien\s+)?(?:cordialement|bien (?:à|a) vous|(?:sincères |meilleures )?salutations|bonne (?:journée|soirée)|--)\b.*$/gim;
function splitSignature(text) {
  const last = [...text.matchAll(CLOSING)].at(-1);
  if (!last) return { body: text, names: [] };
  // Groupes de 2 mots ou plus de la signature (« Jeanne Martin », « Exemple Prestige Auto »), hors coordonnées
  const names = text.slice(last.index + last[0].length).split(/[\n\r–—|,/•]+| - /).map(s => s.trim())
    .filter(s => s.split(/\s+/).length >= 2 && /^[\p{L}' .-]+$/u.test(s));
  return { body: text.slice(0, last.index).trimEnd(), names };
}
export const signatureNames = text => splitSignature(text).names;

export function anonymize(text) {
  const { body, names } = splitSignature(text);
  text = body;
  for (const n of names) text = text.split(n).join('[nom]');
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]')
    .replace(/(?:\+33\s?|0)[1-9](?:[\s.-]?\d{2}){4}/g, '[tél]')
    .replace(/\b[A-Z]{2}-?\d{3}-?[A-Z]{2}\b/g, '[plaque]')
    .replace(/(^|[\s(\/])@[\w.]{2,}/g, '$1[compte]');
}

// L'IA renvoie parfois du JSON entouré de ```json … ``` ou de texte : on extrait le bloc.
export function parseJsonReply(text) {
  const start = text.search(/[[{]/);
  const end = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'));
  if (start < 0 || end < start) throw new Error("Réponse de l'IA illisible : " + text.slice(0, 200));
  return JSON.parse(text.slice(start, end + 1));
}

// Lieux proposés par l'IA : on ne garde que des entrées propres (texte, note bornée), 20 max.
export function normalizeProposals(reply) {
  if (!Array.isArray(reply)) throw new Error("L'IA n'a pas renvoyé de liste de lieux. Relance la recherche.");
  const txt = v => String(v ?? '').trim().slice(0, 400);
  return reply.filter(r => r && txt(r.nom)).slice(0, 20).map(r => ({
    nom: txt(r.nom), commune: txt(r.commune), adresse: txt(r.adresse), type: txt(r.type) || 'Lieu',
    score: Math.max(0, Math.min(100, Math.round(Number(r.score) || 0))), raison: txt(r.raison), conseil: txt(r.conseil),
  }));
}

// Heure (Date UTC) où le soleil passe sous l'altitude donnée le soir. Équation du lever/coucher (précision ~1-2 min).
// altitude -0.833 = coucher officiel ; +6 = début de l'heure dorée ; -4/-8 = heure bleue. null si le soleil ne l'atteint pas.
export function sunEvening(dateStr, lat, lon, altitude = -0.833) {
  const rad = Math.PI / 180;
  const jd = Date.parse(dateStr + 'T12:00:00Z') / 864e5 + 2440587.5;
  const jStar = Math.ceil(jd - 2451545 + 0.0008) - lon / 360;
  const M = (357.5291 + 0.98560028 * jStar) % 360;
  const C = 1.9148 * Math.sin(M * rad) + 0.02 * Math.sin(2 * M * rad) + 0.0003 * Math.sin(3 * M * rad);
  const lambda = (M + C + 180 + 102.9372) % 360;
  const transit = 2451545 + jStar + 0.0053 * Math.sin(M * rad) - 0.0069 * Math.sin(2 * lambda * rad);
  const decl = Math.asin(Math.sin(lambda * rad) * Math.sin(23.4397 * rad));
  const cosW = (Math.sin(altitude * rad) - Math.sin(lat * rad) * Math.sin(decl)) / (Math.cos(lat * rad) * Math.cos(decl));
  if (cosW < -1 || cosW > 1) return null;
  return new Date((transit + Math.acos(cosW) / rad / 360 - 2440587.5) * 864e5);
}

// ----- Vérification des lieux avec le géocodeur de l'IGN (data.geopf.fr, GeoJSON) -----
// Mots trop courants pour prouver qu'un résultat est le bon lieu (« Château » seul ne suffit pas).
const GENERIC = new Set('le la les de du des d l au aux et chateau domaine eglise parking musee golf parc route lac mairie cave vignoble lieu dit'.split(' '));
const keyWords = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w && !GENERIC.has(w));
const lonLat = f => ({ lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] });

// Point d'intérêt IGN dont le nom correspond vraiment à celui proposé par l'IA, près des secteurs. Sinon null.
// Le nom de la commune ne prouve rien (« Cave de Fronton » ne doit pas valider un lieu nommé « Fronton »).
export function matchPoi(features, nom, centers, maxKm, commune = '') {
  const town = new Set(keyWords(commune));
  const wanted = new Set(keyWords(nom).filter(w => !town.has(w)));
  if (!wanted.size) return null;
  for (const f of features || []) {
    const p = f.properties || {};
    if ([].concat(p.category || []).includes('administratif')) continue; // ex : la commune elle-même
    const ok = [].concat(p.name || []).some(n => { const k = keyWords(n); return k.length && k.every(w => wanted.has(w)); });
    if (ok && nearestKm(centers, lonLat(f)) <= maxKm) return lonLat(f);
  }
  return null;
}

// Adresse IGN près des secteurs : au numéro près (precise), sinon la rue si la correspondance est très bonne. Sinon null.
export function matchAddress(features, centers, maxKm) {
  const near = f => nearestKm(centers, lonLat(f)) <= maxKm;
  const num = (features || []).find(f => f.properties?.type === 'housenumber' && f.properties.score >= 0.6 && near(f));
  if (num) return { ...lonLat(num), precise: true };
  const street = (features || []).find(f => f.properties?.type === 'street' && f.properties.score >= 0.75 && near(f));
  return street ? { ...lonLat(street), precise: false } : null;
}

// Position du soleil (azimut depuis le nord, sens horaire ; altitude) à un instant donné. Précision ~0,5°.
export function sunPosition(date, lat, lon) {
  const rad = Math.PI / 180, n = date / 864e5 + 2440587.5 - 2451545;
  const g = (357.528 + 0.9856003 * n) * rad;
  const lambda = (280.46 + 0.9856474 * n + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
  const eps = (23.439 - 4e-7 * n) * rad;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const H = ((280.46061837 + 360.98564736629 * n + lon) * rad) - ra;
  const phi = lat * rad;
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi)) / rad + 180;
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H)) / rad;
  return { azimuth: (az + 360) % 360, altitude: alt };
}

// Remplace {PRENOM} (écrit par l'IA, qui ne voit pas les noms) par le prénom du client, connu seulement sur l'appareil.
export function fillGreeting(text, client = '') {
  const prenom = client.split(' – ')[0].trim().split(/\s+/)[0] || '';
  return text.replace(/\s*\{PRENOM\}/g, prenom ? ' ' + prenom : '');
}

// Inverse de fillGreeting, avant de renvoyer un brouillon à l'IA : prénom → {PRENOM}, noms du client → [nom].
export function maskClient(text, client = '') {
  const names = client.split(' – ').map(s => s.trim()).filter(Boolean);
  for (const n of names) text = text.split(n).join('[nom]');
  const prenom = names[0]?.split(/\s+/)[0];
  if (prenom && prenom.length > 1) {
    const p = prenom.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    text = text.replace(new RegExp(`(?<!\\p{L})${p}(?!\\p{L})`, 'gu'), '{PRENOM}'); // mot entier, accents compris
  }
  return text;
}

export const compass = az => ['nord', 'nord-est', 'est', 'sud-est', 'sud', 'sud-ouest', 'ouest', 'nord-ouest'][Math.round(az / 45) % 8];

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
