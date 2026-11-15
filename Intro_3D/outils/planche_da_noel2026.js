#!/usr/bin/env node
/* Planche comparative des trois habillages du site : « nintendo » | « neon » | « noel2026 » (Playwright, sans dépendance npm).

   Usage (depuis la racine du dépôt) :
     node Intro_3D/outils/planche_da_noel2026.js --relais http://127.0.0.1:8105 --jetons /chemin/jetons_8105.json
     node Intro_3D/outils/planche_da_noel2026.js                      → sans relais : tv/ et pit/ montrent « relais introuvable »
   Options : --relais <url>      relais temps réel (qui sert le même dépôt) : tv/ et pit/ sont capturés à travers lui, avec
                                 un VRAI état de jeu (le préparer juste avant : 15 écuries, grille de 5 voies, paris ouverts)
             --jetons <fichier>  JSON {"1": "<jeton écurie 1>", …} : le Pocket Pit s'ouvre connecté (localStorage gp.token + gp.team)
             --ecurie 7          numéro de l'écurie connectée dans le Pocket Pit
             --sortie <png>      planche (défaut : docs_claude/PLANCHE_COMPARATIVE_DA_NOEL2026.png)
             --captures <dossier>  dossier des 21 captures individuelles pleine définition (défaut : dossier temporaire)
             --skins a,b,c       colonnes, dans l'ordre (défaut : nintendo,neon,noel2026)
             --racine <dossier>  sert un autre dossier que le dépôt (ex. un worktree de HEAD, pour la planche « avant ») ; les
                                 appels /api/v2 sont alors relayés vers --relais par le serveur intégré (mandataire), puisque
                                 le relais, lui, sert le dépôt courant
             --titre "…"         titre de la planche        --port 8792        --gpu (ANGLE matériel au lieu de SwiftShader)

   7 lignes : Portail (index.html), Showroom onglet Écuries (concept-car), Showroom onglet Bolides (B01 en vrai 3D sur le
   podium central), TV, Pocket Pit (téléphone 390×844), Salle des Caisses, Labo des pièges.
   Chaque vue est ouverte dans un contexte neuf avec ?skin=<habillage>&noswitch=1 (pas de pilule sur la planche), on attend
   que la 3D soit RÉELLEMENT rendue (signal : window.__showroom.images qui avance, images d'animation comptées — jamais un
   simple délai), puis capture en 1600×900 (390×844 pour le Pit). Les trois habillages d'une même
   ligne sont capturés EN MÊME TEMPS (même instant de l'état de jeu) ; tv/ et pit/ passent en premier (paris encore ouverts).
   La planche est une page HTML locale (assemblage.html, dans le dossier des captures) capturée en pleine page : 3000 px de
   large. Le script échoue (code 2) si une vue ne s'ouvre pas dans l'habillage demandé. */
'use strict';
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2', '.stl': 'model/stl', '.webmanifest': 'application/manifest+json' };

const args = process.argv.slice(2);
const opt = (nom, def) => { const i = args.indexOf(nom); if (i < 0) return def; const v = args[i + 1]; args.splice(i, 2); return v; };
const drapeau = (nom) => { const i = args.indexOf(nom); if (i < 0) return false; args.splice(i, 1); return true; };
const DEPOT = path.resolve(__dirname, '..', '..');
const racineOpt = opt('--racine', null);
const RACINE = path.resolve(racineOpt || DEPOT);
const port = parseInt(opt('--port', '8792'), 10);
const relais = (opt('--relais', '') || '').replace(/\/+$/, '');
const fichierJetons = opt('--jetons', null);
const ecurie = String(parseInt(opt('--ecurie', '7'), 10));
const sortie = path.resolve(opt('--sortie', path.join(DEPOT, 'docs_claude', 'PLANCHE_COMPARATIVE_DA_NOEL2026.png')));
const dossier = path.resolve(opt('--captures', path.join(os.tmpdir(), 'planche_da_noel2026')));
const SKINS = opt('--skins', 'nintendo,neon,noel2026').split(',');
const titre = opt('--titre', 'Grand Prix de Noël — planche comparative des habillages');
const gpu = drapeau('--gpu');
const mandataire = !!(relais && racineOpt);                    // autre racine + relais : /api/v2 relayé par le serveur intégré

const NOMS = { nintendo: 'nintendo — « Console »', neon: 'neon — « Néon »', noel2026: 'noel2026 — « Noël 2026 »' };
const STATIQUE = `http://127.0.0.1:${port}`;
/* attente = délai après l'événement « load » : modules ES, construction de la scène three.js (rendu logiciel), atmosphère */
/* « pret » (facultatif) : attend un SIGNAL de rendu plutôt qu'un délai (en rendu logiciel, une image 3D prend 1 à 3 s) :
   - Showroom : window.__showroom (état publié par shared/stage3d.js) — voiture exposée, puis compteur d'images qui avance
     assez pour que l'animation d'entrée soit terminée ;
   - Caisses, Labo : pas d'état publié → après le délai de construction, on compte de vraies images d'animation.
   Le script échoue si le signal n'arrive pas (une vue 3D vide ne doit jamais finir sur la planche). */
const BOLIDE_PLANCHE = 'B01';
const attendre = (page, fn, arg, delai = 150000) => page.waitForFunction(fn, arg, { timeout: delai, polling: 200 });
async function imagesShowroom(page, n) {
  const depart = await page.evaluate(() => window.__showroom.images);
  await attendre(page, ([d, k]) => window.__showroom.images >= d + k, [depart, n]);
}
const imagesAnimation = (page, n, delai = 120000) => page.evaluate(([nb, max]) => new Promise((fini, rate) => {
  let k = 0; const garde = setTimeout(() => rate(new Error(`seulement ${k} image(s) d'animation en ${max / 1000} s`)), max);
  const f = () => { if (++k >= nb) { clearTimeout(garde); fini(k); } else requestAnimationFrame(f); };
  requestAnimationFrame(f);
}), [n, delai]);
/* Une racine antérieure à la vague 2 (--racine <worktree de HEAD>) ne publie pas window.__showroom : délai + images comptées. */
const etatPublie = (page) => attendre(page, () => !!window.__showroom, null, 25000).then(() => true, () => false);
async function pretShowroomEcuries(page) {
  if (!(await etatPublie(page))) { await page.waitForTimeout(8000); return imagesAnimation(page, 6); }
  await attendre(page, () => window.__showroom.voiture === 'concept' && window.__showroom.enScene === 1);
  await imagesShowroom(page, 7);
}
async function pretShowroomBolide(page) {
  const publie = await etatPublie(page);
  await attendre(page, () => document.querySelectorAll('#modes button[data-m="cars"]').length === 1 && !!document.querySelector('#rail button'));
  await page.evaluate(() => document.querySelector('#modes button[data-m="cars"]').click());
  await attendre(page, () => document.querySelectorAll('#rail .carchip').length > 0);
  const trouve = await page.evaluate((code) => {
    const p = [...document.querySelectorAll('#rail .carchip')].find((b) => { const s = b.querySelector('small'); return s && s.textContent.trim().split(/\s/)[0] === code; });
    if (!p) return false; p.click(); return true;
  }, BOLIDE_PLANCHE);
  if (!trouve) throw new Error(`puce du bolide ${BOLIDE_PLANCHE} introuvable`);
  if (!publie) { await page.waitForTimeout(6000); return imagesAnimation(page, 6); }
  await attendre(page, (code) => window.__showroom.bolide3d === code && window.__showroom.enScene === 1, BOLIDE_PLANCHE);
  await imagesShowroom(page, 7);
}
const pretScene3D = (delai) => async (page) => { await page.waitForTimeout(delai); await imagesAnimation(page, 6); };
const LIGNES = [
  { cle: 'tv', nom: 'TV du salon', chemin: 'tv/', jeu: true, vue: { width: 1600, height: 900 }, attente: 6000 },
  { cle: 'pit', nom: 'Pocket Pit (téléphone 390×844)', chemin: 'pit/', jeu: true, pit: true, vue: { width: 390, height: 844 }, attente: 5000 },
  { cle: 'index', nom: 'Portail', chemin: 'index.html', vue: { width: 1600, height: 900 }, attente: 3500 },
  { cle: 'showroom', nom: 'Showroom — Écuries (concept-car)', chemin: 'showroom/', vue: { width: 1600, height: 900 }, pret: pretShowroomEcuries },
  { cle: 'showroom_bolides', nom: `Showroom — Bolides (${BOLIDE_PLANCHE} en 3D)`, chemin: 'showroom/', vue: { width: 1600, height: 900 }, pret: pretShowroomBolide },
  { cle: 'caisses', nom: 'Salle des Caisses', chemin: 'caisses/', vue: { width: 1600, height: 900 }, pret: pretScene3D(8000) },
  { cle: 'labo', nom: 'Labo des pièges', chemin: 'labo/', vue: { width: 1600, height: 900 }, pret: pretScene3D(7000) },
];
const ORDRE_PLANCHE = ['index', 'showroom', 'showroom_bolides', 'tv', 'pit', 'caisses', 'labo'];

/* Serveur statique minimal (comme py -m http.server) ; en mode mandataire, /api/v2/* est relayé vers le relais (flux SSE compris). */
function serveur() {
  return http.createServer((req, res) => {
    if (mandataire && req.url.startsWith('/api/v2/')) {
      const cible = new URL(relais + req.url);
      const amont = http.request({ hostname: cible.hostname, port: cible.port, path: cible.pathname + cible.search, method: req.method,
        headers: { ...req.headers, host: cible.host } }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
      amont.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
      res.on('close', () => amont.destroy());
      return req.pipe(amont);
    }
    const url = decodeURIComponent(req.url.split('?')[0]);
    let f = path.normalize(path.join(RACINE, url));
    if (!f.startsWith(RACINE)) { res.writeHead(403); return res.end(); }
    fs.stat(f, (e, st) => {
      if (!e && st.isDirectory()) {
        const index = path.join(f, 'index.html');
        if (fs.existsSync(index)) f = index;
        else {
          const liens = fs.readdirSync(f, { withFileTypes: true }).map((d) => `<li><a href="${encodeURI(d.name)}${d.isDirectory() ? '/' : ''}">${d.name}</a></li>`).join('');
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          return res.end(req.method === 'HEAD' ? undefined : `<ul>${liens}</ul>`);
        }
      } else if (e) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(f).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(f).pipe(res);
    });
  }).listen(port, '127.0.0.1');
}

const echapper = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function capturer(nav, ligne, skin, jetons) {
  const base = ligne.jeu && relais && !mandataire ? relais : STATIQUE;
  const contexte = await nav.newContext({ viewport: ligne.vue, deviceScaleFactor: 1 });
  if (ligne.pit && jetons && jetons[ecurie]) {
    await contexte.addInitScript(([jeton, num]) => { try { localStorage.setItem('gp.token', jeton); localStorage.setItem('gp.team', num); } catch (e) { /* stockage indisponible */ } }, [jetons[ecurie], ecurie]);
  }
  const page = await contexte.newPage();
  const fichier = path.join(dossier, `${ligne.cle}__${skin}.png`);
  let probleme = null;
  try {
    await page.goto(`${base}/${ligne.chemin}?skin=${skin}&noswitch=1`, { waitUntil: 'load', timeout: 180000 });
    if (ligne.pret) await ligne.pret(page); else await page.waitForTimeout(ligne.attente);
    const etat = await page.evaluate(() => ({ skin: document.documentElement.dataset.skin || null, pilule: !!document.getElementById('gp-da-switcher') }));
    if (etat.skin !== skin) probleme = `data-skin = « ${etat.skin} » au lieu de « ${skin} »`;
    await page.evaluate(() => { const p = document.getElementById('gp-da-switcher'); if (p) p.style.display = 'none'; });   // racine sans sélecteur à jour : rien à masquer
    await page.screenshot({ path: fichier, timeout: 120000 });
  } catch (e) { probleme = String(e.message).split('\n')[0]; }
  await contexte.close();
  return { fichier, probleme };
}

(async () => {
  let chromium;
  try { ({ chromium } = require('playwright')); } catch { console.error('Playwright introuvable : npm i playwright'); process.exit(3); }
  fs.mkdirSync(dossier, { recursive: true });
  fs.mkdirSync(path.dirname(sortie), { recursive: true });
  let jetons = null;
  if (fichierJetons) { try { jetons = JSON.parse(fs.readFileSync(fichierJetons, 'utf8')); } catch (e) { console.error('Jetons illisibles : ' + e.message); process.exit(3); } }
  const srv = serveur();
  const nav = await chromium.launch({ args: gpu ? ['--use-angle=default', '--ignore-gpu-blocklist']
    : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  console.log(`Planche des habillages — racine ${RACINE}${relais ? `, relais ${relais}${mandataire ? ' (API relayée par le serveur intégré)' : ''}` : ', sans relais (tv/ et pit/ : « relais introuvable »)'}`);

  let echecs = 0;
  for (const ligne of LIGNES) {
    const t0 = Date.now();
    const lot = await Promise.all(SKINS.map((s) => capturer(nav, ligne, s, jetons)));
    lot.forEach((r, i) => {
      if (r.probleme) { echecs++; console.log(`ÉCHEC ${ligne.chemin.padEnd(11)} ${SKINS[i].padEnd(9)} ${r.probleme}`); }
      else console.log(`OK    ${ligne.chemin.padEnd(11)} ${SKINS[i].padEnd(9)} → ${r.fichier}`);
    });
    console.log(`      (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  }

  /* ---------------------------------------------------------------- assemblage : page HTML locale capturée en pleine page */
  const LARGEUR = 3000, MARGE = 28, GOUTTIERE = 18, ETIQUETTE = 64;
  const colonne = Math.floor((LARGEUR - 2 * MARGE - ETIQUETTE - GOUTTIERE * SKINS.length) / SKINS.length);
  const lignes = ORDRE_PLANCHE.map((c) => LIGNES.find((l) => l.cle === c));
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${echapper(titre)}</title><style>
*{box-sizing:border-box}html,body{margin:0}
body{width:${LARGEUR}px;padding:${MARGE}px;background:#0c0e13;color:#eef0f4;font:600 22px/1.25 system-ui,-apple-system,"Segoe UI",Roboto,"DejaVu Sans",sans-serif}
h1{margin:0 0 6px;font-size:44px;font-weight:800;letter-spacing:.01em}
.sous{margin:0 0 22px;color:#9aa3b5;font-size:22px;font-weight:500}
.grille{display:grid;grid-template-columns:${ETIQUETTE}px repeat(${SKINS.length},${colonne}px);gap:${GOUTTIERE}px;align-items:stretch}
.tete{padding:14px 18px;border-radius:10px;background:#1a1e28;font-size:30px;font-weight:800;text-align:center;border-bottom:4px solid #58627a}
.tete.noel2026{border-bottom-color:#efb034;color:#ffe9a8}.tete.nintendo{border-bottom-color:#e60012}.tete.neon{border-bottom-color:#4cc9f0}
.etiquette{display:flex;align-items:center;justify-content:center;border-radius:10px;background:#1a1e28}
.etiquette span{writing-mode:vertical-rl;transform:rotate(180deg);font-size:28px;font-weight:800;white-space:nowrap;letter-spacing:.03em}
.etiquette small{writing-mode:vertical-rl;transform:rotate(180deg);font:500 18px ui-monospace,Consolas,monospace;color:#9aa3b5;margin-right:2px}
.vue{display:flex;align-items:center;justify-content:center;background:#05060a;border:1px solid #2a2f3c;border-radius:10px;overflow:hidden}
.vue img{display:block;width:100%;height:auto}
.vue.mobile{padding:14px 0}.vue.mobile img{width:390px;border-radius:14px;border:1px solid #3a4152}
.vide{color:#ff8b8b;font-size:20px;padding:40px;text-align:center}
</style></head><body>
<h1>${echapper(titre)}</h1>
<p class="sous">Mêmes pages, même instant, trois habillages — captures 1600×900 (Pocket Pit : 390×844), pilule de sélection masquée (?noswitch=1)${relais ? ', état de jeu réel (15 écuries, grille de 5 voies, paris ouverts)' : ', sans relais temps réel'}.</p>
<div class="grille">
<div></div>${SKINS.map((s) => `<div class="tete ${echapper(s)}">${echapper(NOMS[s] || s)}</div>`).join('')}
${lignes.map((l) => `<div class="etiquette"><small>${echapper(l.chemin)}</small><span>${echapper(l.nom)}</span></div>` + SKINS.map((s) => {
    const f = `${l.cle}__${s}.png`;
    return fs.existsSync(path.join(dossier, f)) ? `<div class="vue${l.pit ? ' mobile' : ''}"><img src="${f}" alt="${echapper(l.nom)} — ${echapper(s)}"></div>` : '<div class="vue vide">capture manquante</div>';
  }).join('')).join('\n')}
</div></body></html>`;
  const assemblage = path.join(dossier, 'assemblage.html');
  fs.writeFileSync(assemblage, html, 'utf8');
  const page = await nav.newPage({ viewport: { width: LARGEUR, height: 1200 }, deviceScaleFactor: 1 });
  await page.goto('file://' + assemblage.split(path.sep).map(encodeURIComponent).join('/'), { waitUntil: 'load' });
  await page.evaluate(() => Promise.all([...document.images].map((i) => (i.decode ? i.decode().catch(() => null) : null))));
  await page.screenshot({ path: sortie, fullPage: true, timeout: 120000 });
  const taille = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]);
  await nav.close(); srv.close();
  console.log(`Planche : ${sortie} (${taille[0]}×${taille[1]} px, ${(fs.statSync(sortie).size / 1048576).toFixed(1)} Mo) — captures individuelles : ${dossier}`);
  console.log(echecs ? `${echecs} vue(s) en échec` : 'Planche complète.');
  process.exit(echecs ? 2 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
