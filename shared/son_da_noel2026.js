/* Ambiance sonore et micro-bruitages de l'habillage « noel2026 » — Grand Prix de Noël.
   Module ES AUTONOME (aucune dépendance), chargé par shared/selecteur_da.js : aucune page n'a à l'importer.

   Principes
   · Actif seulement quand <html data-skin="noel2026"> (suit l'événement « gp:skin-change »).
   · MUET PAR DÉFAUT : rien ne joue tant que l'utilisateur n'a pas activé le son (bouton 🔇 / 🔊 de la pilule d'habillage,
     ou GP_SON.activer(true)). Le choix est mémorisé dans localStorage["gp.son.noel2026"] ("1" / "0"). Même mémorisé,
     l'AudioContext n'est créé qu'après un geste de l'utilisateur (aucune alerte d'« autoplay » dans la console).
   · Pack audio : sounds/noel2026/manifeste.json (chemin résolu depuis l'adresse de CE module, donc valable depuis la
     racine comme depuis un sous-dossier). Le code ne demande JAMAIS un fichier absent du manifeste. Si le manifeste ou
     un fichier manque ou ne se décode pas : repli WebAudio synthétique (ambiance générative + mêmes bruitages).
   · Musique d'ambiance uniquement sur les pages qui n'ont pas déjà leur musique : accueil, showroom/, cinema/, pantheon/,
     caisses/, labo/. Partout ailleurs (tv/, pit/, start/, regie/, reveal/, ouverture/, paddock/, banc3d/…) : bruitages
     d'interface seulement. Avec ?capture=1 : silence complet (l'API existe mais ne fait rien).
   · Fondus d'entrée et de sortie, pause quand l'onglet est masqué, baisse automatique (« ducking ») quand la page joue
     ses propres sons, bruitages de survol et souffles coupés en mode calme (<html data-calme>).

   API : window.GP_SON = {
     actif()            → true si l'utilisateur a activé le son (préférence mémorisée)
     activer(bool)      → active ou coupe le son (à appeler depuis un geste : clic, touche) ; renvoie l'état
     jouer(id, opts?)   → joue un bruitage (opts.volume 0..1) ; renvoie true s'il a été joué
     ambiance(id|null)  → impose une ambiance du manifeste (null : coupe ; undefined : revient à celle de la page) ; renvoie l'id en cours
     volume(v?)         → règle (0..1, mémorisé) ou lit le volume général
     baisser(niveau, ms)→ baisse la musique à « niveau » (0..1) pendant « ms » millisecondes
     etat()             → instantané pour le diagnostic et les tests
     bruitages          → identifiants de bruitages disponibles
   }
   Événements window : écoute CustomEvent('gp:son', { detail: { id, volume? } }) pour jouer un bruitage sans importer
   le module, et CustomEvent('gp:son-baisse', { detail: { niveau, ms } }) pour demander une baisse de la musique ;
   émet CustomEvent('gp:son-etat', { detail: { actif } }) à chaque changement d'état. */

const HABILLAGE = 'noel2026';
const CLE = 'gp.son.noel2026', CLE_VOLUME = 'gp.son.noel2026.volume';
const BASE = new URL('../sounds/noel2026/', import.meta.url);
const RACINE = new URL('../', import.meta.url);
const BRUITAGES = ['survol', 'clic', 'onglet', 'valide', 'erreur', 'activation', 'whoosh_habillage', 'whoosh_bolide', 'fanfare_coffret', 'rugir'];
/* page → musique + fond de cheminée (gain du fond). Une page absente de cette table n'a JAMAIS de musique d'ambiance. */
const AMBIANCES = {
  accueil: { musique: 'veillee', fond: 'cheminee', gainFond: 1.0 },
  showroom: { musique: 'salon_gala', fond: 'cheminee', gainFond: 0.7 },
  cinema: { musique: 'fee_dragee', fond: null, gainFond: 0 },
  pantheon: { musique: 'carol_cloches', fond: null, gainFond: 0 },
  caisses: { musique: 'fee_dragee', fond: null, gainFond: 0 },
  labo: { musique: 'salon_gala', fond: null, gainFond: 0 },
};
const NIVEAU_MUSIQUE = 0.5, NIVEAU_FOND = 0.6, NIVEAU_BRUITAGES = 0.9;
const SEL_SURVOL = 'button, a[href], [role="button"], [role="tab"], summary, .btn, .bouton, .petit-bouton, .card, .carte, .rar-carte, [data-tab]';
const SEL_CLIC = 'button, a[href], [role="button"], [role="tab"], summary, .btn, .bouton, .petit-bouton, [data-tab]';
const SEL_ONGLET = '[role="tab"], [data-tab], #tabs button, .tabs button, .onglets button';
const SANS_CALME = { survol: 1, whoosh_habillage: 1, whoosh_bolide: 1 };   // bruitages coupés en mode calme
const BAISSE_PROPRE = { rugir: [0.4, 1700], fanfare_coffret: [0.45, 2300] };   // ces bruitages font s'effacer la musique

const racine = document.documentElement;
let params; try { params = new URLSearchParams(location.search); } catch (e) { params = { get: () => null }; }
const CAPTURE = params.get('capture') === '1';
const stock = {
  lire(cle) { try { return localStorage.getItem(cle); } catch (e) { return null; } },
  ecrire(cle, v) { try { localStorage.setItem(cle, v); } catch (e) { /* stockage indisponible (navigation privée) */ } },
};

function pageCourante() {
  let chemin = location.pathname;
  const base = RACINE.pathname;
  if (chemin.indexOf(base) === 0) chemin = chemin.slice(base.length);
  const seg = chemin.split('/').filter(Boolean);
  if (!seg.length || /^index\.html?$/i.test(seg[0])) return 'accueil';
  return seg[0].replace(/\.html?$/i, '');
}
const PAGE = pageCourante();
const FICHE_PAGE = AMBIANCES[PAGE] || null;

/* ------------------------------------------------------------------ état */
let pref = stock.lire(CLE) === '1';
let vol = (() => { const v = parseFloat(stock.lire(CLE_VOLUME)); return v >= 0 && v <= 1 ? v : 0.8; })();
let skin = racine.dataset.skin || '';
let ctx = null, general = null, busMusique = null, busFond = null, busBruitages = null, gainBaisse = null, bruitBlanc = null;
let manifeste = null, manifestePromesse = null, repli = false;
const tampons = new Map();                 // id → AudioBuffer | Promise | null (échec : repli synthétique pour cet id)
let ambianceForcee;                        // undefined : ambiance de la page ; null : aucune ; chaîne : identifiant imposé
const lecture = { musique: null, fond: null };   // { id, arreter(fondu) } en cours
const jeton = { musique: 0, fond: 0 };
let niveauBase = 1, minuterieBaisse = 0, minuterieVeille = 0, lienAudioFait = false, activationDue = false;
const derniers = Object.create(null);      // id → horodatage du dernier déclenchement (anti-répétition)

const calme = () => racine.hasAttribute('data-calme');
const habille = () => skin === HABILLAGE;
const peutSonner = () => pref && habille() && !CAPTURE;
const contexteVivant = () => !!ctx && ctx.state === 'running';
const gesteDejaFait = () => !!(navigator.userActivation && navigator.userActivation.hasBeenActive);
function emettreEtat() { try { window.dispatchEvent(new CustomEvent('gp:son-etat', { detail: { actif: pref } })); } catch (e) { /* très vieux navigateur */ } }

/* Générateur pseudo-aléatoire à graine (mulberry32) : le repli synthétique est reproductible. */
function mulberry(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const alea = mulberry(20261223);

/* ------------------------------------------------------------------ contexte audio (créé seulement après un geste) */
function assurerContexte(depuisGeste) {
  if (CAPTURE) return null;
  if (!ctx) {
    if (!depuisGeste && !gesteDejaFait()) return null;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try { ctx = new AC(); } catch (e) { ctx = null; return null; }
    const garde = ctx.createDynamicsCompressor();              // garde-fou : rien ne dépasse, même si plusieurs bruitages se superposent
    garde.threshold.value = -9; garde.knee.value = 6; garde.ratio.value = 8; garde.attack.value = 0.004; garde.release.value = 0.2;
    general = ctx.createGain(); general.gain.value = 0;
    general.connect(garde); garde.connect(ctx.destination);
    gainBaisse = ctx.createGain(); gainBaisse.gain.value = niveauBase; gainBaisse.connect(general);
    busMusique = ctx.createGain(); busMusique.gain.value = NIVEAU_MUSIQUE; busMusique.connect(gainBaisse);
    busFond = ctx.createGain(); busFond.gain.value = NIVEAU_FOND; busFond.connect(gainBaisse);
    busBruitages = ctx.createGain(); busBruitages.gain.value = NIVEAU_BRUITAGES; busBruitages.connect(general);
    const n = Math.floor(ctx.sampleRate * 2);
    bruitBlanc = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = bruitBlanc.getChannelData(0), g = mulberry(7);
    for (let i = 0; i < n; i++) d[i] = g() * 2 - 1;
    ctx.onstatechange = () => { if (contexteVivant()) surContexteVivant(); };
  }
  if (ctx.state === 'suspended' && peutSonner() && !document.hidden) { const p = ctx.resume(); if (p && p.catch) p.catch(() => { /* reprise refusée : on attend le prochain geste */ }); }
  return ctx;
}
function fonduGeneral(cible, duree) {
  if (!ctx || !general) return;
  const t = ctx.currentTime;
  try { general.gain.cancelScheduledValues(t); general.gain.setValueAtTime(general.gain.value, t); general.gain.linearRampToValueAtTime(cible, t + duree); } catch (e) { general.gain.value = cible; }
}
function surContexteVivant() {
  if (!peutSonner() || document.hidden) return;
  fonduGeneral(vol, 0.6);
  chargerManifeste().then(() => { prechargerBruitages(); majAmbiance(); });
  lierAudioPage();
  if (activationDue) { activationDue = false; jouer('activation'); }
}
/* Mise en veille différée : après un fondu de sortie, le contexte est suspendu (aucun calcul audio inutile). */
function veiller(delai) {
  clearTimeout(minuterieVeille);
  minuterieVeille = setTimeout(() => {
    if (ctx && ctx.state === 'running' && (!peutSonner() || document.hidden)) { const p = ctx.suspend(); if (p && p.catch) p.catch(() => { /* déjà suspendu */ }); }
  }, delai);
}

/* ------------------------------------------------------------------ manifeste et fichiers */
function chargerManifeste() {
  if (manifestePromesse) return manifestePromesse;
  manifestePromesse = fetch(new URL('manifeste.json', BASE), { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : null))
    .then((m) => { manifeste = m && m.pistes && typeof m.pistes === 'object' ? m : null; repli = !manifeste; })
    .catch(() => { manifeste = null; repli = true; });
  return manifestePromesse;
}
const ORDRE_FORMATS = (() => {
  let ogg = false;
  try { ogg = !!document.createElement('audio').canPlayType('audio/ogg; codecs="vorbis"'); } catch (e) { ogg = false; }
  return ogg ? ['ogg', 'mp3'] : ['mp3'];                       // Safari / iPhone : pas d'Ogg Vorbis, on ne le demande même pas
})();
function decoder(octets) {
  return new Promise((ok, ko) => {
    try { const p = ctx.decodeAudioData(octets, ok, ko); if (p && p.catch) p.catch(ko); } catch (e) { ko(e); }
  });
}
/** Charge et décode une piste DU MANIFESTE (jamais d'autre fichier). Promesse d'AudioBuffer, ou null → repli synthétique. */
function chargerTampon(id) {
  if (tampons.has(id)) return Promise.resolve(tampons.get(id));
  const fiche = manifeste && manifeste.pistes[id];
  if (!fiche || !fiche.fichiers || !ctx) { tampons.set(id, null); return Promise.resolve(null); }
  const essais = ORDRE_FORMATS.filter((f) => typeof fiche.fichiers[f] === 'string');
  const p = (async () => {
    for (const f of essais) {
      try {
        const r = await fetch(new URL(fiche.fichiers[f], BASE));
        if (!r.ok) continue;
        const buf = await decoder(await r.arrayBuffer());
        if (buf && buf.length) return buf;
      } catch (e) { /* fichier illisible : format suivant, puis repli synthétique */ }
    }
    return null;
  })().then((buf) => { tampons.set(id, buf); return buf; });
  tampons.set(id, p);
  return p;
}
function prechargerBruitages() { if (manifeste) BRUITAGES.forEach((id) => { if (manifeste.pistes[id]) chargerTampon(id); }); }

/* ------------------------------------------------------------------ baisse automatique (« ducking ») */
function appliquerBaisse(niveau, constante) {
  if (!ctx || !gainBaisse) return;
  try { gainBaisse.gain.setTargetAtTime(Math.max(0, Math.min(1, niveau)) , ctx.currentTime, constante); } catch (e) { gainBaisse.gain.value = niveau; }
}
function baisser(niveau, ms) {
  const n = Math.max(0, Math.min(1, +niveau || 0)), d = Math.max(60, Math.min(20000, +ms || 800));
  appliquerBaisse(Math.min(n, niveauBase), 0.07);
  clearTimeout(minuterieBaisse);
  minuterieBaisse = setTimeout(() => appliquerBaisse(niveauBase, 0.35), d);
}
/* Niveau de fond selon ce que fait la page : projection en cours dans la Salle de projection → musique coupée ;
   son moteur du Showroom actif (bouton « Son : actif ») → musique en retrait. */
function majNiveauBase() {
  let n = 1;
  if (document.body && document.body.classList.contains('projection')) n = 0;
  else if (document.querySelector('#snd[aria-pressed="true"]')) n = 0.45;
  if (n !== niveauBase) { niveauBase = n; appliquerBaisse(n, 0.3); }
}
/* shared/audio.js expose onDuck (la musique s'efface sous les jingles et les voix) : on s'y abonne, mais seulement si la
   page a DÉJÀ chargé ce module (on réimporte exactement la même adresse : même instance, aucune requête de plus). */
function lierAudioPage() {
  if (lienAudioFait || !FICHE_PAGE) return;
  lienAudioFait = true;
  try {
    const res = performance.getEntriesByType('resource').find((e) => /\/shared\/audio\.js(\?[^#]*)?$/.test(e.name));
    if (res) import(res.name).then((m) => { if (m && typeof m.onDuck === 'function') m.onDuck((niveau, ms) => baisser(niveau, ms)); }).catch(() => { /* module indisponible */ });
  } catch (e) { /* Resource Timing indisponible */ }
}

/* ------------------------------------------------------------------ ambiance (boucles du pack ou repli génératif) */
function boucle(tampon, fiche, bus, gain, fondu) {
  const src = ctx.createBufferSource(), g = ctx.createGain(), t = ctx.currentTime;
  src.buffer = tampon; src.loop = true;
  /* Le MP3 peut être décodé avec son amorce d'encodeur (1 105 échantillons) et un bourrage final : on boucle alors
     exactement sur la durée annoncée par le manifeste, après l'amorce. L'Ogg Vorbis est exact à l'échantillon près. */
  let debut = 0;
  const exces = tampon.duration - fiche.duree;
  if (exces > 0.002) {
    debut = exces >= 0.02 ? 1105 / (manifeste.echantillonnage || 44100) : 0;
    src.loopStart = debut; src.loopEnd = debut + fiche.duree;
  }
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + fondu);
  src.connect(g); g.connect(bus); src.start(t, debut);
  return {
    arreter(duree) {
      const t1 = ctx.currentTime;
      try { g.gain.cancelScheduledValues(t1); g.gain.setValueAtTime(g.gain.value, t1); g.gain.linearRampToValueAtTime(0, t1 + duree); src.stop(t1 + duree + 0.05); } catch (e) { /* déjà arrêtée */ }
      setTimeout(() => { try { g.disconnect(); } catch (e) { /* déjà débranché */ } }, (duree + 0.3) * 1000);
    },
  };
}
/* Repli : ambiance générative très simple (nappe d'accords lents + gouttes de célesta sur la gamme de l'accord),
   programmée par petites tranches en avance sur l'horloge audio. */
function ambianceGenerative(bus, fondu) {
  const g = ctx.createGain(), filtre = ctx.createBiquadFilter(), echo = ctx.createDelay(1), retour = ctx.createGain(), t0 = ctx.currentTime;
  g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.5, t0 + fondu);
  filtre.type = 'lowpass'; filtre.frequency.value = 1500; filtre.Q.value = 0.3;
  echo.delayTime.value = 0.36; retour.gain.value = 0.32;
  filtre.connect(g); filtre.connect(echo); echo.connect(retour); retour.connect(echo); echo.connect(g); g.connect(bus);
  const ACCORDS = [[51, 58, 62, 65, 67], [48, 55, 58, 62, 63], [44, 56, 60, 63, 67], [46, 56, 60, 65, 67]];   // Mi bémol maj9, Do m9, La bémol maj9, Si bémol sus
  const hz = (m) => 440 * Math.pow(2, (m - 69) / 12), DUREE = 7.5;
  let prochain = t0 + 0.05, index = 0, vivant = true;
  const noeuds = new Set();
  const note = (f, t, d, v, type, att) => {
    const o = ctx.createOscillator(), e = ctx.createGain();
    o.type = type; o.frequency.value = f;
    e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(v, t + att); e.gain.setTargetAtTime(0, t + att + d * 0.4, d * 0.3);
    o.connect(e); e.connect(filtre); o.start(t); o.stop(t + att + d * 2);
    noeuds.add(o); o.onended = () => { noeuds.delete(o); try { e.disconnect(); } catch (err) { /* déjà débranché */ } };
  };
  const programmer = () => {
    if (!vivant || !ctx || ctx.state !== 'running') return;
    while (prochain < ctx.currentTime + 1.2) {
      const acc = ACCORDS[index % ACCORDS.length];
      acc.slice(0, 4).forEach((m, k) => { note(hz(m) * 1.003, prochain, DUREE, 0.085, 'triangle', 2.2 + 0.2 * k); note(hz(m) * 0.997, prochain, DUREE, 0.07, 'sine', 2.6); });
      const gouttes = 3 + Math.floor(alea() * 3);
      for (let k = 0; k < gouttes; k++) {
        const m = acc[1 + Math.floor(alea() * 4)] + 12 * (1 + Math.floor(alea() * 2)), t = prochain + 0.4 + alea() * (DUREE - 1.2);
        note(hz(m), t, 0.9, 0.09, 'sine', 0.004); note(hz(m) * 3.01, t, 0.25, 0.012, 'sine', 0.002);
      }
      prochain += DUREE; index++;
    }
  };
  programmer();
  const minuterie = setInterval(programmer, 300);
  return {
    arreter(duree) {
      vivant = false; clearInterval(minuterie);
      const t1 = ctx.currentTime;
      try { g.gain.cancelScheduledValues(t1); g.gain.setValueAtTime(g.gain.value, t1); g.gain.linearRampToValueAtTime(0, t1 + duree); } catch (e) { /* contexte fermé */ }
      setTimeout(() => { noeuds.forEach((o) => { try { o.stop(); } catch (e) { /* déjà arrêté */ } }); try { g.disconnect(); retour.disconnect(); } catch (e) { /* déjà débranché */ } }, (duree + 0.2) * 1000);
    },
  };
}
/* Repli du feu de cheminée : grondement filtré + craquements tirés au hasard (processus de Poisson). */
function feuGeneratif(bus, gain, fondu) {
  const g = ctx.createGain(), t0 = ctx.currentTime, src = ctx.createBufferSource(), bas = ctx.createBiquadFilter(), gb = ctx.createGain();
  g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(gain, t0 + fondu); g.connect(bus);
  src.buffer = bruitBlanc; src.loop = true; bas.type = 'lowpass'; bas.frequency.value = 240; gb.gain.value = 0.22;
  src.connect(bas); bas.connect(gb); gb.connect(g); src.start(t0);
  let vivant = true, prochain = t0 + 0.1;
  const programmer = () => {
    if (!vivant || !ctx || ctx.state !== 'running') return;
    if (prochain < ctx.currentTime) prochain = ctx.currentTime + 0.05;
    while (prochain < ctx.currentTime + 0.6) {
      const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), e = ctx.createGain(), d = 0.004 + alea() * 0.02;
      s.buffer = bruitBlanc; f.type = 'bandpass'; f.frequency.value = 1200 + alea() * 5200; f.Q.value = 1.2;
      e.gain.setValueAtTime(0.05 + alea() * alea() * 0.5, prochain); e.gain.exponentialRampToValueAtTime(0.0005, prochain + d);
      s.connect(f); f.connect(e); e.connect(g); s.start(prochain, alea() * 1.9, d + 0.01);
      s.onended = () => { try { e.disconnect(); } catch (err) { /* déjà débranché */ } };
      prochain += -Math.log(1 - alea() * 0.999) / 11;           // ~11 craquements par seconde
    }
  };
  programmer();
  const minuterie = setInterval(programmer, 200);
  return {
    arreter(duree) {
      vivant = false; clearInterval(minuterie);
      const t1 = ctx.currentTime;
      try { g.gain.cancelScheduledValues(t1); g.gain.setValueAtTime(g.gain.value, t1); g.gain.linearRampToValueAtTime(0, t1 + duree); src.stop(t1 + duree + 0.05); } catch (e) { /* déjà arrêté */ }
      setTimeout(() => { try { g.disconnect(); } catch (e) { /* déjà débranché */ } }, (duree + 0.3) * 1000);
    },
  };
}
function cibleAmbiance() {
  if (!peutSonner() || !contexteVivant()) return { musique: null, fond: null };
  if (ambianceForcee === null) return { musique: null, fond: null };
  if (!FICHE_PAGE) return { musique: null, fond: null };       // page à moteur audio propre : jamais de musique ici
  return { musique: typeof ambianceForcee === 'string' ? ambianceForcee : FICHE_PAGE.musique, fond: FICHE_PAGE.fond };
}
function majPiste(role, id, fondu) {
  const enCours = lecture[role];
  if ((enCours ? enCours.id : null) === id) return;
  const mien = ++jeton[role];
  if (enCours) { enCours.arreter(id ? 1.2 : 0.8); lecture[role] = null; }
  if (!id) return;
  const marque = { id, arreter() { /* remplacé dès que la source existe */ } };
  lecture[role] = marque;
  const bus = role === 'musique' ? busMusique : busFond;
  const poser = (tampon) => {
    if (jeton[role] !== mien || !contexteVivant()) { if (lecture[role] === marque) lecture[role] = null; return; }
    const fiche = manifeste && manifeste.pistes[id];
    const gainRole = role === 'fond' ? (FICHE_PAGE ? FICHE_PAGE.gainFond : 1) : 1;
    let joueur;
    if (tampon && fiche) joueur = boucle(tampon, fiche, bus, (typeof fiche.gain === 'number' ? fiche.gain : 1) * gainRole, fondu);
    else joueur = role === 'fond' ? feuGeneratif(bus, 0.5 * gainRole, fondu) : ambianceGenerative(bus, fondu);
    marque.arreter = joueur.arreter; marque.synthetique = !(tampon && fiche);
  };
  if (manifeste && manifeste.pistes[id]) chargerTampon(id).then(poser); else poser(null);
}
function majAmbiance() {
  if (!ctx) return;
  majNiveauBase();
  const c = cibleAmbiance();
  majPiste('musique', c.musique, 2.0);
  majPiste('fond', c.fond, 2.5);
}

/* ------------------------------------------------------------------ bruitages synthétisés en direct (repli) */
function ton(dest, t, f, duree, v, type, att, glisse) {
  const o = ctx.createOscillator(), e = ctx.createGain();
  o.type = type || 'sine'; o.frequency.setValueAtTime(f, t);
  if (glisse) o.frequency.exponentialRampToValueAtTime(glisse, t + duree);
  e.gain.setValueAtTime(0.0001, t); e.gain.exponentialRampToValueAtTime(v, t + (att || 0.003)); e.gain.exponentialRampToValueAtTime(0.0001, t + duree);
  o.connect(e); e.connect(dest); o.start(t); o.stop(t + duree + 0.03);
  o.onended = () => { try { e.disconnect(); } catch (err) { /* déjà débranché */ } };
}
function souffle(dest, t, duree, v, f0, f1, q, pic) {
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), e = ctx.createGain();
  s.buffer = bruitBlanc; f.type = 'bandpass'; f.Q.value = q || 0.9;
  f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + duree);
  e.gain.setValueAtTime(0.0001, t); e.gain.exponentialRampToValueAtTime(v, t + duree * (pic || 0.5)); e.gain.exponentialRampToValueAtTime(0.0001, t + duree);
  s.connect(f); f.connect(e); e.connect(dest); s.start(t, alea() * 1.2, duree + 0.02);
  s.onended = () => { try { e.disconnect(); } catch (err) { /* déjà débranché */ } };
}
const SYNTHESE = {
  survol(d, t) { ton(d, t, 2637, 0.22, 0.10); ton(d, t, 5300, 0.10, 0.035); ton(d, t + 0.03, 3951, 0.16, 0.04); },
  clic(d, t) { ton(d, t, 1318, 0.09, 0.22); ton(d, t, 1975, 0.06, 0.12); ton(d, t, 196, 0.05, 0.25); souffle(d, t, 0.012, 0.2, 4000, 6000, 0.7, 0.1); },
  onglet(d, t) { ton(d, t, 880, 0.10, 0.18); ton(d, t, 1320, 0.11, 0.09); ton(d, t, 300, 0.04, 0.2); },
  valide(d, t) { ton(d, t, 987.8, 0.35, 0.20); ton(d, t + 0.085, 1318.5, 0.42, 0.24); ton(d, t + 0.17, 1975.5, 0.3, 0.09); },
  erreur(d, t) { ton(d, t, 311.1, 0.2, 0.26, 'triangle', 0.008); ton(d, t + 0.13, 233.1, 0.24, 0.26, 'triangle', 0.008); },
  activation(d, t) { [784, 987.8, 1174.7, 1568].forEach((f, k) => { ton(d, t + k * 0.07, f, 0.5, 0.17 + 0.02 * k); ton(d, t + k * 0.07, f * 2, 0.2, 0.04); }); },
  whoosh_habillage(d, t) { souffle(d, t, 0.5, 0.5, 260, 5200, 0.8, 0.55); },
  whoosh_bolide(d, t) {
    souffle(d, t, 0.34, 0.5, 380, 6500, 0.8, 0.7);
    const notes = [3136, 3729, 4186, 4699, 5588, 6272];
    for (let k = 0; k < 9; k++) ton(d, t + 0.2 + k * 0.032, notes[Math.floor(alea() * notes.length)], 0.14, 0.09 * (1 - k / 14));
  },
  fanfare_coffret(d, t) {
    const filtre = ctx.createBiquadFilter(); filtre.type = 'lowpass'; filtre.frequency.value = 2600; filtre.connect(d);
    [196, 261.6, 329.6, 392].forEach((f) => { ton(filtre, t, f, 0.13, 0.11, 'sawtooth', 0.02); ton(filtre, t + 0.16, f, 0.13, 0.12, 'sawtooth', 0.02); });
    [130.8, 196, 261.6, 329.6, 392, 523.3].forEach((f) => ton(filtre, t + 0.32, f, 1.2, 0.12, 'sawtooth', 0.03));
    ton(d, t + 0.32, 523.3, 1.4, 0.12); ton(d, t + 0.32, 1046.5, 1.0, 0.06);
    for (let k = 0; k < 10; k++) ton(d, t + 0.4 + k * 0.05, [2093, 2637, 3136, 4186][Math.floor(alea() * 4)], 0.2, 0.05);
    setTimeout(() => { try { filtre.disconnect(); } catch (e) { /* déjà débranché */ } }, 2500);
  },
  rugir(d, t) {
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), forme = ctx.createWaveShaper(), bas = ctx.createBiquadFilter(), e = ctx.createGain();
    const courbe = new Float32Array(257); for (let i = 0; i < 257; i++) courbe[i] = Math.tanh(3 * (i / 128 - 1));
    forme.curve = courbe; bas.type = 'lowpass'; bas.frequency.value = 2600;
    o.type = 'sawtooth'; o2.type = 'square';
    [[o, 1], [o2, 0.5]].forEach(([osc, k]) => {
      osc.frequency.setValueAtTime(52 * k, t); osc.frequency.linearRampToValueAtTime(178 * k, t + 0.42); osc.frequency.linearRampToValueAtTime(150 * k, t + 0.62); osc.frequency.linearRampToValueAtTime(58 * k, t + 1.25);
      osc.connect(forme); osc.start(t); osc.stop(t + 1.3);
    });
    e.gain.setValueAtTime(0.0001, t); e.gain.exponentialRampToValueAtTime(0.3, t + 0.05); e.gain.linearRampToValueAtTime(0.4, t + 0.4); e.gain.exponentialRampToValueAtTime(0.0001, t + 1.25);
    forme.connect(bas); bas.connect(e); e.connect(d);
    souffle(d, t, 1.1, 0.12, 700, 2400, 0.6, 0.4);
    o.onended = () => { try { e.disconnect(); } catch (err) { /* déjà débranché */ } };
  },
};
const INTERVALLE_MIN = { survol: 110, clic: 45, onglet: 60, whoosh_habillage: 250, whoosh_bolide: 180, fanfare_coffret: 900, rugir: 500, activation: 400, valide: 120, erreur: 200 };

function jouer(id, opts) {
  if (!peutSonner() || !contexteVivant() || document.hidden) return false;
  if (!SYNTHESE[id] && !(manifeste && manifeste.pistes[id] && manifeste.pistes[id].type === 'bruitage')) return false;
  if (calme() && SANS_CALME[id]) return false;
  const maintenant = performance.now();
  if (maintenant - (derniers[id] || 0) < (INTERVALLE_MIN[id] || 60)) return false;
  derniers[id] = maintenant;
  const v = Math.max(0, Math.min(1, opts && typeof opts.volume === 'number' ? opts.volume : 1)) * (calme() ? 0.6 : 1);
  const t = ctx.currentTime + 0.005, tampon = tampons.get(id), fiche = manifeste && manifeste.pistes[id];
  if (tampon && typeof tampon.getChannelData === 'function' && fiche) {
    const s = ctx.createBufferSource(), g = ctx.createGain();
    s.buffer = tampon; g.gain.value = (typeof fiche.gain === 'number' ? fiche.gain : 0.5) * v;
    s.connect(g); g.connect(busBruitages); s.start(t);
    s.onended = () => { try { g.disconnect(); } catch (e) { /* déjà débranché */ } };
  } else if (SYNTHESE[id]) {
    const g = ctx.createGain(); g.gain.value = v * 0.8; g.connect(busBruitages);
    SYNTHESE[id](g, t);
    setTimeout(() => { try { g.disconnect(); } catch (e) { /* déjà débranché */ } }, 3200);
    if (manifeste && fiche && !tampons.has(id)) chargerTampon(id);
  } else return false;
  if (BAISSE_PROPRE[id]) baisser(BAISSE_PROPRE[id][0], BAISSE_PROPRE[id][1]);
  return true;
}

/* ------------------------------------------------------------------ activation, habillage, visibilité */
function synchroniser(depuisGeste) {
  if (peutSonner() && !document.hidden) {
    clearTimeout(minuterieVeille);
    if (!assurerContexte(depuisGeste)) return;
    if (contexteVivant()) surContexteVivant();                  // sinon : « onstatechange » s'en charge dès la reprise
  } else if (ctx) {
    fonduGeneral(0, 0.35);
    setTimeout(majAmbiance, 400);
    veiller(900);
  }
}
function activer(oui) {
  const avant = pref;
  pref = !!oui;
  stock.ecrire(CLE, pref ? '1' : '0');
  if (pref && !avant) activationDue = true;
  if (!pref) activationDue = false;
  synchroniser(navigator.userActivation ? navigator.userActivation.isActive || gesteDejaFait() : true);
  emettreEtat();
  return pref;
}
function reglerVolume(v) {
  if (typeof v === 'number' && v >= 0) {
    vol = Math.min(1, v); stock.ecrire(CLE_VOLUME, String(vol));
    if (peutSonner() && contexteVivant() && !document.hidden) fonduGeneral(vol, 0.15);
  }
  return vol;
}
function imposerAmbiance(id) {
  if (id === null) ambianceForcee = null;
  else if (id === undefined) ambianceForcee = undefined;
  else if (FICHE_PAGE && manifeste && manifeste.pistes[id] && manifeste.pistes[id].type === 'ambiance') ambianceForcee = id;
  majAmbiance();
  return lecture.musique ? lecture.musique.id : null;
}

if (!CAPTURE) {
  /* premier geste de l'utilisateur : c'est lui qui autorise le démarrage quand le son a été mémorisé « actif » */
  const surGeste = () => { if (peutSonner() && !contexteVivant()) synchroniser(true); };
  ['pointerdown', 'keydown', 'touchend'].forEach((type) => window.addEventListener(type, surGeste, { capture: true, passive: true }));

  window.addEventListener('gp:skin-change', (ev) => {
    const avant = habille();
    skin = (ev && ev.detail && ev.detail.skin) || racine.dataset.skin || '';
    synchroniser(false);
    if (habille() && !avant) jouer('whoosh_habillage');
  });
  document.addEventListener('visibilitychange', () => synchroniser(false));
  window.addEventListener('pagehide', () => { if (ctx && general) general.gain.value = 0; });
  window.addEventListener('storage', (ev) => {                   // le son coupé / activé dans un autre onglet du site
    if (ev.key !== CLE || ev.newValue === null) return;
    pref = ev.newValue === '1'; synchroniser(false); emettreEtat();
  });
  window.addEventListener('gp:son', (ev) => { const d = ev && ev.detail; if (d && typeof d.id === 'string') jouer(d.id, d); });
  window.addEventListener('gp:son-baisse', (ev) => { const d = ev && ev.detail; if (d) baisser(d.niveau, d.ms); });

  /* micro-bruitages par délégation (phase de capture : la pilule d'habillage arrête la propagation de ses propres clics) */
  let survole = null;
  const proche = (cible, selecteur) => (cible && cible.closest ? cible.closest(selecteur) : null);
  document.addEventListener('pointerover', (ev) => {
    if (ev.pointerType && ev.pointerType !== 'mouse') return;   // pas de « survol » au doigt
    const el = proche(ev.target, SEL_SURVOL);
    if (!el || el === survole) return;
    survole = el;
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') return;
    jouer('survol');
  }, { capture: true, passive: true });
  document.addEventListener('pointerout', (ev) => {
    if (survole && !(ev.relatedTarget && survole.contains && survole.contains(ev.relatedTarget))) survole = null;
  }, { capture: true, passive: true });
  document.addEventListener('click', (ev) => {
    const el = proche(ev.target, SEL_CLIC);
    if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
    if (el.id === 'rev') baisser(0.3, 1900);                     // « Faire rugir » : le moteur de la page passe devant
    if (FICHE_PAGE) setTimeout(majNiveauBase, 60);
    if (el.matches('[data-skin-choix], [data-son-bascule]')) return;   // l'habillage a son souffle, le bouton son son carillon
    jouer(el.matches(SEL_ONGLET) ? 'onglet' : 'clic');
  }, { capture: true, passive: true });
  if (FICHE_PAGE && 'MutationObserver' in window) {
    const observerCorps = () => { if (document.body) new MutationObserver(majNiveauBase).observe(document.body, { attributes: true, attributeFilter: ['class'] }); };
    if (document.body) observerCorps(); else document.addEventListener('DOMContentLoaded', observerCorps);
  }
}

window.GP_SON = {
  actif: () => pref,
  activer: (oui) => (CAPTURE ? false : activer(oui)),
  jouer: (id, opts) => (CAPTURE ? false : jouer(id, opts)),
  ambiance: (id) => (CAPTURE ? null : imposerAmbiance(id)),
  volume: (v) => reglerVolume(v),
  baisser: (niveau, ms) => { if (!CAPTURE) baisser(niveau, ms); },
  etat: () => ({
    actif: pref, habillage: skin, page: PAGE, capture: CAPTURE, contexte: ctx ? ctx.state : 'aucun', volume: vol, repli,
    manifeste: manifeste ? Object.keys(manifeste.pistes).length : 0,
    ambiance: lecture.musique ? lecture.musique.id : null, ambianceSynthetique: !!(lecture.musique && lecture.musique.synthetique),
    fond: lecture.fond ? lecture.fond.id : null, fondSynthetique: !!(lecture.fond && lecture.fond.synthetique),
    sources: (lecture.musique ? 1 : 0) + (lecture.fond ? 1 : 0), niveauBase,
    tampons: Array.from(tampons.entries()).filter(([, b]) => b && typeof b.getChannelData === 'function').map(([id]) => id),
  }),
  bruitages: BRUITAGES.slice(),
};
if (!CAPTURE) { emettreEtat(); if (pref) synchroniser(false); }

export const GP_SON = window.GP_SON;
export default window.GP_SON;
