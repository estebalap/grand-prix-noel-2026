#!/usr/bin/env node
/* Contrôle headless de la direction artistique « noel2026 » et de la non-régression des habillages « nintendo » et
   « neon » sur les 14 pages du site (Playwright, Chromium headless).

   Usage (depuis la racine du dépôt) :
     node Intro_3D/outils/verifier_da_noel2026.js                         → 14 pages × 3 habillages, serveur intégré
     node Intro_3D/outils/verifier_da_noel2026.js --relais http://127.0.0.1:8105     → à travers un relais temps réel
     node Intro_3D/outils/verifier_da_noel2026.js --capture dossier/      → une capture PNG par visite
   Options : --port 8791        port du serveur statique intégré
             --relais <url>     visite les pages à travers un relais réel (qui sert le même dépôt) au lieu du serveur
                                intégré ; aucune absence /api/v2 n'est alors tolérée
             --capture <dossier>  une capture PNG par visite (<page>__<habillage>.png)
             --pages a,b,c      restreint le contrôle à quelques pages (ex. --pages tv,pit ; « index » = le Portail)
             --racine <dossier> sert un autre dossier que le dépôt (ex. un worktree de HEAD, pour prouver que les
                                absences connues existaient avant le chantier)
             --pin 1234         (avec --relais) code régie : tv/ est amenée en entracte puis en cérémonie (phase.set), la
                                phase de départ est rétablie ensuite ; sans --pin, tv/ est contrôlée dans la phase courante
             --jetons <fichier> (avec --relais) JSON {"1": "<jeton écurie 1>", …} : pit/ est contrôlé CONNECTÉ, onglet par onglet
             --ecurie 7         numéro de l'écurie connectée dans le Pocket Pit
             --sans-3d          saute les contrôles de la vague 2 (D à H ci-dessous)
             --seulement-3d     ne joue QUE les contrôles de la vague 2 (D à H), sans les 42 visites ni A, B, C
             --gpu              ANGLE matériel au lieu de SwiftShader

   Pour chaque visite (contexte de navigation NEUF, viewport 1600×900, 390×844 pour pit/) :
     1. <html data-skin> vaut l'habillage demandé par ?skin= ;
     2. la pilule #gp-da-switcher est présente, visible, dans l'écran, au premier plan (rien ne la recouvre), et ne
        recouvre elle-même aucune commande d'une barre fixée en bas d'écran (onglets du Pit, barre du reveal…) ;
     3. la feuille shared/da_noel2026.css est chargée (réponse 200, règles lisibles) ;
     4. un clic sur un AUTRE button[data-skin-choix] change immédiatement data-skin ET localStorage["gp.skin"] ;
     5. la touche K fait tourner noel2026 → nintendo → neon → noel2026 ;
     6. aucun débordement horizontal du document ;
     7. zéro erreur console, zéro erreur de page, zéro réponse HTTP ≥ 400 (hors absences connues ci-dessous).
     8. un événement « gp:skin-change » (window) par changement réel d'habillage, dans l'ordre.
   Une fois pour toutes :
     A. pilule absente avec ?noswitch=1 et avec ?capture=1 (l'habillage, lui, reste appliqué) ;
     B. deux onglets du même contexte : un clic dans l'un change data-skin de l'autre (BroadcastChannel + storage) ;
     C. showroom/ (page à atmosphère) : passage en direct de nintendo à noel2026, sans erreur, canvas #atmo vivant.
     D. showroom/, onglet Bolides, dans chacun des 3 habillages : clic sur button[data-m="cars"], puces B01, J11, F01 et
        H01 → window.__showroom.bolide3d suit, canvas #c3 visible et réellement dessiné ; 4 clics rapprochés → un seul
        bolide en scène (le dernier) ; bascule d'habillage en direct, bolide affiché, aller-retour → __showroom.habillage
        suit, un seul podium « plateau_noel2026 » (visible sous noel2026 seulement), un seul kit lumineux ;
     E. caisses/, labo/, pantheon/ : bascule en direct nintendo → noel2026 → neon → noel2026 → nintendo (deux tours) sans
        erreur, groupe « …-noel2026 » unique, visible sous noel2026 seulement, aucun objet accumulé d'un tour à l'autre ;
     F. son : sous noel2026, bouton son dans la pilule, AUCUNE requête vers sounds/noel2026/ avant le clic ; après le clic
        GP_SON.actif() vrai, manifeste demandé, aucun 404 du pack ; sous nintendo, pas de bouton son visible ;
     G. « gp:skin-change » : un événement par changement réel d'habillage (contrôlé à CHAQUE visite, point 8, et en D, E) ;
     H. avec --relais : tv/ en état de jeu réel (état reçu ; avec --pin : entracte et cérémonie en 3D, bascule en direct)
        et, avec --jetons, pit/ connecté dans les 3 habillages, onglet par onglet.

   ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
   ABSENCES CONNUES (liste d'exclusions EXPLICITE, 3 familles) — elles existaient AVANT le chantier « noel2026 » et n'en dépendent
   pas (vérifiable avec : git worktree add /chemin/depot_head HEAD ; node … --racine /chemin/depot_head) :
     • /api/v2/…  : l'API du relais temps réel (état de jeu, SSE, paris) n'existe pas sur un serveur statique. Tolérée
                    UNIQUEMENT avec le serveur intégré ; avec --relais, toute erreur /api/v2 est un échec.
     • /photos/…  : photos des miniatures (photos/bolides/…, vignettes.json) exclues du dépôt public (droits d'auteur,
                    voir .gitignore et CLAUDE.md §1.6).
     • /sounds/manifest.json : index de la banque de sons sous droits (sounds/sfx, sounds/voice : voir .gitignore),
                    exclue du dépôt public ; tv/ et start/ ne la demandent (tv.js, start.js : snd.loadBank) qu'une fois le
                    relais joint, elle n'apparaît donc qu'avec --relais. Fichier absent de HEAD (git ls-tree), code appelant
                    inchangé par le chantier.
   Les réponses HTTP ≥ 400 sur ces chemins, et les messages console « Failed to load resource » qui les accompagnent
   (reconnus par l'adresse de la ressource fautive), sont comptés À PART (« absences connues ») et affichés dans le
   bilan. Tout autre 404, toute autre erreur console ou de page → échec (code 2).
   ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
   Prérequis : npm i playwright (Chromium déjà présent dans l'environnement Claude Code). */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const ABSENCES_CONNUES = [
  { nom: '/api/v2/* (relais temps réel absent du serveur statique)', motif: /^\/api\/v2\//, seulementStatique: true },
  { nom: '/photos/* (photos exclues du dépôt public)', motif: /^\/photos\//, seulementStatique: false },
  { nom: '/sounds/manifest.json (banque de sons sous droits exclue du dépôt public)', motif: /^\/sounds\/manifest\.json$/, seulementStatique: false },
];

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2', '.stl': 'model/stl', '.webmanifest': 'application/manifest+json' };

const args = process.argv.slice(2);
const opt = (nom, def) => { const i = args.indexOf(nom); if (i < 0) return def; const v = args[i + 1]; args.splice(i, 2); return v; };
const drapeau = (nom) => { const i = args.indexOf(nom); if (i < 0) return false; args.splice(i, 1); return true; };
const port = parseInt(opt('--port', '8791'), 10);
const relais = (opt('--relais', '') || '').replace(/\/+$/, '');
const capture = opt('--capture', null);
const filtre = opt('--pages', null);
const RACINE = path.resolve(opt('--racine', path.resolve(__dirname, '..', '..')));
const pin = opt('--pin', '');
const fichierJetons = opt('--jetons', null);
const ecurie = String(parseInt(opt('--ecurie', '7'), 10));
const sansVague2 = drapeau('--sans-3d');
const seulementVague2 = drapeau('--seulement-3d');
const gpu = drapeau('--gpu');

const SKINS = ['noel2026', 'nintendo', 'neon'];
const ORDRE_K = ['noel2026', 'nintendo', 'neon'];
const TOUTES = ['index', 'showroom', 'cinema', 'pantheon', 'caisses', 'labo', 'banc3d', 'paddock', 'tv', 'regie', 'start', 'reveal', 'ouverture', 'pit'];
const PAGES = seulementVague2 ? [] : filtre ? TOUTES.filter((p) => filtre.split(',').includes(p)) : TOUTES;
const chemin = (p) => (p === 'index' ? 'index.html' : p + '/');
const vue = (p) => (p === 'pit' ? { width: 390, height: 844 } : { width: 1600, height: 900 });
const BASE = relais || `http://127.0.0.1:${port}`;
const adresse = (p, requete) => `${BASE}/${chemin(p)}?${requete}`;

/* Serveur statique minimal (comme py -m http.server : listing des dossiers, HEAD accepté). */
function serveur() {
  return http.createServer((req, res) => {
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

/* Une adresse fait-elle partie des absences connues ? Renvoie le nom de la famille, ou null. */
function absenceConnue(url) {
  let u; try { u = new URL(url); } catch { return null; }
  if (!url.startsWith(BASE + '/')) return null;                // seules les ressources du site lui-même sont concernées
  for (const a of ABSENCES_CONNUES) {
    if (a.seulementStatique && relais) continue;
    if (a.motif.test(u.pathname)) return a.nom;
  }
  return null;
}

/* Branche les écouteurs d'une page : erreurs de page, erreurs console, réponses HTTP ≥ 400, requêtes avortées. */
function ecouter(page, problemes, absences) {
  page.on('pageerror', (e) => problemes.push('erreur de page : ' + e.message.slice(0, 300)));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const lieu = (m.location() && m.location().url) || '';
    if (/Failed to load resource/.test(m.text()) && absenceConnue(lieu)) return;      // comptée par l'écouteur « response »
    problemes.push(`erreur console : ${m.text().slice(0, 300)}${lieu ? '  [' + lieu.replace(BASE, '') + ']' : ''}`);
  });
  page.on('response', (r) => {
    if (r.status() < 400) return;
    const famille = absenceConnue(r.url());
    const court = r.url().replace(BASE, '');
    if (famille) absences.push({ famille, url: court.split('?')[0], statut: r.status() });
    else problemes.push(`HTTP ${r.status()} : ${court}`);
  });
  page.on('requestfailed', (q) => {
    const raison = (q.failure() && q.failure().errorText) || '';
    if (/ERR_ABORTED/.test(raison)) return;                    // flux SSE ou média interrompu par la fermeture de la page
    if (absenceConnue(q.url())) return;
    problemes.push(`requête échouée (${raison}) : ${q.url().replace(BASE, '')}`);
  });
}

const lireSkin = (page) => page.evaluate(() => document.documentElement.dataset.skin || null);
const lireMemo = (page) => page.evaluate(() => { try { return localStorage.getItem('gp.skin'); } catch (e) { return null; } });

/* État de la pilule : présence, visibilité, position dans l'écran, premier plan. */
const etatPilule = (page) => page.evaluate(() => {
  const p = document.getElementById('gp-da-switcher');
  if (!p) return { presente: false };
  const r = p.getBoundingClientRect(), s = getComputedStyle(p);
  const visible = r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden' && parseFloat(s.opacity) > 0.05;
  const dansEcran = r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth + 0.5 && r.bottom <= window.innerHeight + 0.5;
  const dessus = document.elementFromPoint(r.left + Math.min(16, r.width / 2), r.top + r.height / 2);
  /* commandes d'une barre fixée en bas d'écran (onglets du Pit, barre du reveal…) que la pilule recouvrirait */
  const recouvertes = [];
  for (const el of document.querySelectorAll('button, a[href], input, select')) {
    if (p.contains(el)) continue;
    const b = el.getBoundingClientRect();
    if (b.width < 2 || b.height < 2 || getComputedStyle(el).visibility === 'hidden') continue;
    if (Math.min(r.right, b.right) - Math.max(r.left, b.left) < 3 || Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top) < 3) continue;
    for (let a = el; a && a !== document.body; a = a.parentElement) {
      const pos = getComputedStyle(a).position, ra = a.getBoundingClientRect();
      if ((pos === 'fixed' || pos === 'sticky') && ra.bottom >= window.innerHeight - 4 && ra.top > window.innerHeight * 0.6) {
        recouvertes.push((el.id ? '#' + el.id : el.tagName.toLowerCase()) + ' « ' + (el.textContent || '').trim().slice(0, 24) + ' »'); break;
      }
    }
  }
  return { presente: true, visible, dansEcran, premierPlan: !!dessus && p.contains(dessus), repliee: p.classList.contains('replie'),
    boutons: p.querySelectorAll('button[data-skin-choix]').length, recouvertes };
});

/* Centre d'un élément de la pilule dans l'écran, ou null s'il n'est pas affiché. */
const centre = (page, selecteur) => page.evaluate((sel) => {
  const el = document.querySelector(sel);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
}, selecteur);

/* Déplie la pilule si elle est repliée (téléphone), puis clique le bouton d'un habillage.
   Vrai clic de souris aux coordonnées de l'élément (page.mouse) : le test d'atteinte du navigateur s'applique (un
   élément qui recouvrirait la pilule intercepterait le clic), mais sans l'attente de « stabilité » de locator.click(),
   qui se compte en images d'animation et dépasse tous les délais quand une scène 3D tourne à 1 image/s en rendu logiciel. */
async function choisir(page, id) {
  const sel = `#gp-da-switcher button[data-skin-choix="${id}"]`;
  let c = await centre(page, sel);
  if (!c) {
    const poignee = await centre(page, '#gp-da-switcher [data-skin-poignee]');
    if (!poignee) throw new Error('pilule introuvable : impossible de la déplier');
    await page.mouse.click(poignee.x, poignee.y);
    c = await centre(page, sel);
  }
  if (!c) throw new Error(`bouton d'habillage « ${id} » non affiché après dépliage de la pilule`);
  await page.mouse.click(c.x, c.y);
}

async function visiter(nav, p, skin) {
  const problemes = [], absences = [];
  const contexte = await nav.newContext({ viewport: vue(p), deviceScaleFactor: 1 });
  await contexte.addInitScript(JOURNAL_SKIN);
  const page = await contexte.newPage();
  let reponseFeuille = null;
  page.on('response', (r) => { if (/\/shared\/da_noel2026\.css(\?|$)/.test(r.url())) reponseFeuille = r.status(); });
  ecouter(page, problemes, absences);
  const t0 = Date.now();
  try {
    await page.goto(adresse(p, 'skin=' + skin), { waitUntil: 'load', timeout: 120000 });
    await page.waitForTimeout(p === 'paddock' ? 3500 : 2200);                 // modules ES, three.js, polices, premier rendu

    // 1. habillage appliqué
    const s = await lireSkin(page);
    if (s !== skin) problemes.push(`data-skin = « ${s} » au lieu de « ${skin} »`);
    const m = await lireMemo(page);
    if (m !== skin) problemes.push(`localStorage["gp.skin"] = « ${m} » après ?skin=${skin}`);

    // 2. pilule
    const e = await etatPilule(page);
    if (!e.presente) problemes.push('pilule #gp-da-switcher absente');
    else {
      if (!e.visible) problemes.push('pilule #gp-da-switcher invisible');
      if (!e.dansEcran) problemes.push('pilule #gp-da-switcher hors de l\'écran');
      if (!e.premierPlan) problemes.push('pilule #gp-da-switcher recouverte par un autre élément');
      if (e.boutons !== 3) problemes.push(`pilule : ${e.boutons} bouton(s) d'habillage au lieu de 3`);
      if (e.recouvertes.length) problemes.push(`la pilule recouvre une barre de commande basse : ${e.recouvertes.slice(0, 3).join(', ')}`);
    }

    // 3. feuille de la DA
    const feuille = await page.evaluate(() => {
      for (const f of document.styleSheets) {
        if (!f.href || !/\/shared\/da_noel2026\.css(\?|$)/.test(f.href)) continue;
        try { return { regles: f.cssRules.length }; } catch (err) { return { regles: -1 }; }
      }
      return null;
    });
    if (!feuille) problemes.push('feuille shared/da_noel2026.css non liée à la page');
    else if (feuille.regles < 1) problemes.push('feuille shared/da_noel2026.css vide ou illisible');
    if (reponseFeuille !== 200) problemes.push(`shared/da_noel2026.css : réponse HTTP ${reponseFeuille}`);

    if (capture) await page.screenshot({ path: path.join(capture, `${p}__${skin}.png`) });

    // 6. débordement horizontal
    const deb = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body ? document.body.scrollWidth : 0) - window.innerWidth);
    if (deb > 1) problemes.push(`débordement horizontal du document : ${deb} px`);

    if (e.presente) {
      // 4. clic sur un autre habillage : effet immédiat (lecture synchrone juste après le clic)
      const autre = SKINS[(SKINS.indexOf(skin) + 1) % SKINS.length];
      await choisir(page, autre);
      const [s2, m2] = [await lireSkin(page), await lireMemo(page)];
      if (s2 !== autre) problemes.push(`clic « ${autre} » : data-skin = « ${s2} »`);
      if (m2 !== autre) problemes.push(`clic « ${autre} » : localStorage["gp.skin"] = « ${m2} »`);

      // 5. touche K : noel2026 → nintendo → neon → noel2026
      await choisir(page, 'noel2026');
      await page.evaluate(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); });
      const tour = [await lireSkin(page)];
      for (let i = 0; i < 3; i++) { await page.keyboard.press('k'); tour.push(await lireSkin(page)); }
      const attendu = [...ORDRE_K, ORDRE_K[0]];
      if (tour.join('>') !== attendu.join('>')) problemes.push(`touche K : ${tour.join(' → ')} (attendu ${attendu.join(' → ')})`);
      if ((await lireMemo(page)) !== 'noel2026') problemes.push('touche K : localStorage["gp.skin"] non mis à jour');
      await page.waitForTimeout(350);                           // laisse aux erreurs éventuelles du changement d'habillage le temps d'arriver

      // 8. un événement « gp:skin-change » par changement réel d'habillage, dans l'ordre, avec le bon habillage
      const prevus = [autre].concat(autre === 'noel2026' ? [] : ['noel2026'], ['nintendo', 'neon', 'noel2026']);
      const recus = await lireEvts(page);
      if (recus.join('>') !== prevus.join('>')) problemes.push(`gp:skin-change : reçu [${recus.join(', ')}], attendu [${prevus.join(', ')}]`);
    }
  } catch (err) { problemes.push('délai dépassé / exception : ' + String(err.message).split('\n')[0].slice(0, 300)); }
  await contexte.close();
  return { page: p, skin, problemes, absences, duree: (Date.now() - t0) / 1000 };
}

/* A. pilule masquée par ?noswitch=1 et ?capture=1 */
async function controlePiluleMasquee(nav, drap) {
  const problemes = [], absences = [];
  const contexte = await nav.newContext({ viewport: vue('showroom') });
  const page = await contexte.newPage();
  ecouter(page, problemes, absences);
  try {
    await page.goto(adresse('showroom', `skin=noel2026&${drap}=1`), { waitUntil: 'load', timeout: 120000 });
    await page.waitForTimeout(3000);                            // au-delà des rappels différés du sélecteur (600 ms et 2,5 s)
    if (await page.evaluate(() => !!document.getElementById('gp-da-switcher'))) problemes.push(`pilule présente malgré ?${drap}=1`);
    if ((await lireSkin(page)) !== 'noel2026') problemes.push(`?${drap}=1 : habillage non appliqué`);
    await page.keyboard.press('k');
    if ((await lireSkin(page)) !== 'nintendo') problemes.push(`?${drap}=1 : la touche K devrait rester active`);
  } catch (err) { problemes.push('exception : ' + String(err.message).split('\n')[0]); }
  await contexte.close();
  return { nom: `pilule absente avec ?${drap}=1`, problemes, absences };
}

/* B. synchronisation entre deux onglets du même contexte */
async function controleSynchro(nav) {
  const problemes = [], absences = [];
  const contexte = await nav.newContext({ viewport: vue('index') });
  const a = await contexte.newPage(), b = await contexte.newPage();
  ecouter(a, problemes, absences); ecouter(b, problemes, absences);
  try {
    await a.goto(adresse('index', 'skin=noel2026'), { waitUntil: 'load', timeout: 120000 });
    await b.goto(`${BASE}/caisses/`, { waitUntil: 'load', timeout: 120000 });      // sans ?skin= : doit reprendre la valeur mémorisée
    await b.waitForTimeout(1200);
    if ((await lireSkin(b)) !== 'noel2026') problemes.push(`onglet B ouvert sans ?skin= : « ${await lireSkin(b)} » au lieu de la valeur mémorisée « noel2026 »`);
    for (const cible of ['neon', 'nintendo', 'noel2026']) {
      await a.bringToFront();
      await choisir(a, cible);
      try { await b.waitForFunction((c) => document.documentElement.dataset.skin === c, cible, { timeout: 8000, polling: 100 /* minuterie : requestAnimationFrame ne tourne pas dans un onglet en arrière-plan */ }); }
      catch { problemes.push(`clic « ${cible} » dans l'onglet A : l'onglet B est resté sur « ${await lireSkin(b)} »`); }
    }
    await b.bringToFront();
    await choisir(b, 'neon');                                    // et dans l'autre sens
    try { await a.waitForFunction(() => document.documentElement.dataset.skin === 'neon', null, { timeout: 8000, polling: 100 }); }
    catch { problemes.push(`clic « neon » dans l'onglet B : l'onglet A est resté sur « ${await lireSkin(a)} »`); }
  } catch (err) { problemes.push('exception : ' + String(err.message).split('\n')[0]); }
  await contexte.close();
  return { nom: 'synchronisation entre deux onglets', problemes, absences };
}

/* C. page à atmosphère : nintendo → noel2026 en direct */
async function controleAtmosphere(nav) {
  const problemes = [], absences = [];
  const contexte = await nav.newContext({ viewport: vue('showroom') });
  const page = await contexte.newPage();
  ecouter(page, problemes, absences);
  /* moyenne (r, v, b) d'une bande du haut du ciel de #atmo : le voile nuit d'hiver doit l'assombrir */
  const ciel = () => page.evaluate(() => {
    const c = document.getElementById('atmo');
    if (!c || !c.width || !c.height) return null;
    const d = c.getContext('2d').getImageData(0, 0, c.width, Math.max(1, Math.round(c.height * 0.2))).data;
    let r = 0, v = 0, b = 0; const n = d.length / 4;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; v += d[i + 1]; b += d[i + 2]; }
    return [r / n, v / n, b / n];
  });
  try {
    await page.goto(adresse('showroom', 'skin=nintendo'), { waitUntil: 'load', timeout: 120000 });
    await page.waitForTimeout(3000);
    const avant = await ciel();
    if (!avant) problemes.push('canvas #atmo absent ou vide');
    await choisir(page, 'noel2026');
    await page.waitForTimeout(1500);
    if ((await lireSkin(page)) !== 'noel2026') problemes.push('passage en direct : data-skin non changé');
    const apres = await ciel();
    if (avant && apres) {
      const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
      if (!(lum(apres) < lum(avant) - 1)) problemes.push(`le ciel de #atmo n'a pas reçu le voile Noël (luminance ${lum(avant).toFixed(1)} → ${lum(apres).toFixed(1)})`);
    }
    await choisir(page, 'nintendo');                             // et retour : le calque doit disparaître
    await page.waitForTimeout(1200);
    const retour = await ciel();
    if (avant && retour && Math.abs(retour[0] - avant[0]) + Math.abs(retour[1] - avant[1]) + Math.abs(retour[2] - avant[2]) > 12) {
      problemes.push(`retour à nintendo : le ciel de #atmo ne retrouve pas ses teintes (${avant.map((x) => x.toFixed(0))} → ${retour.map((x) => x.toFixed(0))})`);
    }
  } catch (err) { problemes.push('exception : ' + String(err.message).split('\n')[0]); }
  await contexte.close();
  return { nom: 'atmosphère : nintendo → noel2026 → nintendo en direct (showroom/)', problemes, absences };
}

/* ═══════════════════════════════════════════════════════════════ vague 2 : voitures 3D, scènes 3D, son ═══════════ */

/* Espion de scènes three.js, posé AVANT les scripts de la page (contrôles D, E et H seulement — les 42 visites ne
   l'utilisent pas) : la première lecture de window.THREE une fois la bibliothèque chargée enveloppe Object3D.add pour
   noter chaque THREE.Scene qui reçoit un objet (window.__gpScenes). Rien d'autre n'est modifié. */
const ESPION_SCENES = () => {
  let lib, pose = false;
  window.__gpScenes = [];
  Object.defineProperty(window, 'THREE', { configurable: true, enumerable: true,
    set(v) { lib = v; },
    get() {
      if (lib && !pose && lib.Object3D && lib.Object3D.prototype.add) {
        pose = true;
        const ajouter = lib.Object3D.prototype.add;
        lib.Object3D.prototype.add = function () { if (this.isScene && window.__gpScenes.indexOf(this) < 0) window.__gpScenes.push(this); return ajouter.apply(this, arguments); };
      }
      return lib;
    } });
};
/* Journal des événements « gp:skin-change » (posé avant les scripts de la page). */
const JOURNAL_SKIN = () => { window.__gpEvts = []; window.addEventListener('gp:skin-change', (e) => window.__gpEvts.push(e && e.detail ? e.detail.skin : null)); };
const lireEvts = (page) => page.evaluate(() => (window.__gpEvts || []).slice());

/* Objets « noel2026 » présents dans les scènes notées par l'espion : { nom: { total, visibles } } + nombre d'objets. */
const inspecter3D = (page) => page.evaluate(() => {
  const r = { scenes: (window.__gpScenes || []).length, objets: 0, da: {} };
  const visible = (o) => { for (let a = o; a; a = a.parent) if (!a.visible) return false; return true; };
  for (const s of window.__gpScenes || []) s.traverse((o) => {
    r.objets++;
    if (!/noel2026/.test(o.name || '')) return;
    const f = r.da[o.name] || (r.da[o.name] = { total: 0, visibles: 0 });
    f.total++; if (visible(o)) f.visibles++;
  });
  return r;
});
const attendre = (page, fn, arg, delai = 90000) => page.waitForFunction(fn, arg, { timeout: delai, polling: 150 });
/* Vrai clic de souris au centre d'un élément (amené à l'écran s'il est dans une liste défilante). */
async function cliquer(page, selecteur) {
  await page.evaluate((s) => { const el = document.querySelector(s); if (el) el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }); }, selecteur);
  const c = await centre(page, selecteur);
  if (!c) throw new Error(`élément « ${selecteur} » introuvable ou non affiché`);
  await page.mouse.click(c.x, c.y);
}
/* Part de l'image d'un canvas WebGL réellement dessinée (0 à 1). Le canvas est transparent : le temps d'une capture,
   l'atmosphère est masquée et les fonds de ses ancêtres passent en magenta pur ; ce qui n'est pas magenta est de la 3D. */
async function remplissage(page, selecteur) {
  const rect = await page.evaluate((s) => {
    const c = document.querySelector(s); if (!c) return null;
    const st = document.createElement('style'); st.id = 'gp-ctl-fond'; st.textContent = '#atmo,.vignette{display:none!important}'; document.head.appendChild(st);
    window.__gpFonds = [];
    for (let a = c; a; a = a.parentElement) { window.__gpFonds.push([a, a.style.getPropertyValue('background'), a.style.getPropertyPriority('background')]); a.style.setProperty('background', '#ff00ff', 'important'); }
    const r = c.getBoundingClientRect(), s2 = getComputedStyle(c);
    return { x: Math.max(0, r.left), y: Math.max(0, r.top), width: Math.min(r.right, innerWidth) - Math.max(0, r.left), height: Math.min(r.bottom, innerHeight) - Math.max(0, r.top),
      visible: s2.display !== 'none' && s2.visibility !== 'hidden' && parseFloat(s2.opacity) > 0.05, perdu: (() => { try { const g = c.getContext('webgl2') || c.getContext('webgl'); return !g || g.isContextLost(); } catch (e) { return false; } })() };
  }, selecteur);
  if (!rect) return { present: false };
  let part = 0;
  try {
    if (rect.visible && rect.width > 8 && rect.height > 8) {
      const png = await page.screenshot({ clip: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }, timeout: 120000 });
      part = await page.evaluate(async (b64) => {
        const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode();
        const k = document.createElement('canvas'); k.width = im.naturalWidth; k.height = im.naturalHeight;
        const x = k.getContext('2d'); x.drawImage(im, 0, 0);
        const d = x.getImageData(0, 0, k.width, k.height).data; let n = 0;
        for (let i = 0; i < d.length; i += 4) if (!(d[i] > 215 && d[i + 1] < 40 && d[i + 2] > 215)) n++;
        return n / (d.length / 4);
      }, png.toString('base64'));
    }
  } finally {
    await page.evaluate(() => {
      const st = document.getElementById('gp-ctl-fond'); if (st) st.remove();
      for (const [a, v, p] of window.__gpFonds || []) { if (v) a.style.setProperty('background', v, p); else a.style.removeProperty('background'); }
      window.__gpFonds = null;
    });
  }
  return { present: true, visible: rect.visible, perdu: rect.perdu, largeur: rect.width, hauteur: rect.height, part };
}
/* Attend que la scène ait rendu « n » images de plus (signal réel, pas un délai : 1 à 3 s par image en rendu logiciel). */
const imagesDePlus = (page, n = 2, delai = 60000) => page.evaluate(() => window.__showroom ? window.__showroom.images : -1)
  .then((depart) => attendre(page, ([d, k]) => window.__showroom && window.__showroom.images >= d + k, [depart, n], delai));

/* D. Showroom, onglet Bolides : vrais bolides 3D sur le plateau, clics rapprochés, bascule d'habillage en direct. */
const BOLIDES_TEMOINS = ['B01', 'J11', 'F01', 'H01'];
async function controleShowroomBolides(nav, skin) {
  const problemes = [], absences = [];
  const contexte = await nav.newContext({ viewport: vue('showroom'), deviceScaleFactor: 1 });
  await contexte.addInitScript(ESPION_SCENES); await contexte.addInitScript(JOURNAL_SKIN);
  const page = await contexte.newPage();
  ecouter(page, problemes, absences);
  const puce = (code) => page.evaluate((c) => {
    const p = [...document.querySelectorAll('#rail .carchip')].find((b) => { const s = b.querySelector('small'); return s && s.textContent.trim().split(/\s/)[0] === c; });
    if (!p) return null; p.setAttribute('data-ctl', c); return `#rail .carchip[data-ctl="${c}"]`;
  }, code);
  const etat = () => page.evaluate(() => { const e = window.__showroom; return e ? { habillage: e.habillage, bolide3d: e.bolide3d, voiture: e.voiture, podium: e.podium, repli: e.repli, images: e.images, enScene: e.enScene } : null; });
  /* cohérence de la scène avec l'habillage : un seul podium (visible sous noel2026 seulement), un seul objet exposé, un seul kit lumineux */
  const coherence = async (attendu, quand) => {
    const e = await etat(), i = await inspecter3D(page);
    const pl = i.da.plateau_noel2026 || { total: 0, visibles: 0 }, kit = i.da.kit_noel2026 || { total: 0, visibles: 0 };
    if (e.habillage !== attendu) problemes.push(`${quand} : __showroom.habillage = « ${e.habillage} » au lieu de « ${attendu} »`);
    if (e.podium !== (attendu === 'noel2026')) problemes.push(`${quand} : __showroom.podium = ${e.podium} sous « ${attendu} »`);
    if (pl.total > 1) problemes.push(`${quand} : ${pl.total} podiums « plateau_noel2026 » dans la scène (doublon)`);
    if (pl.visibles !== (attendu === 'noel2026' ? 1 : 0)) problemes.push(`${quand} : ${pl.visibles} podium(s) visible(s) sous « ${attendu} »`);
    if (kit.visibles > (attendu === 'noel2026' ? 1 : 0)) problemes.push(`${quand} : ${kit.visibles} kit(s) lumineux « kit_noel2026 » visible(s) sous « ${attendu} »`);
    if (e.enScene !== 1) problemes.push(`${quand} : ${e.enScene} objet(s) sur le plateau au lieu de 1`);
    return e;
  };
  try {
    await page.goto(adresse('showroom', 'skin=' + skin), { waitUntil: 'load', timeout: 120000 });
    await attendre(page, () => !!window.__showroom && document.querySelectorAll('#modes button[data-m="cars"]').length === 1);
    await cliquer(page, '#modes button[data-m="cars"]');
    await attendre(page, () => document.querySelectorAll('#rail .carchip').length > 0);
    for (const code of BOLIDES_TEMOINS) {
      const sel = await puce(code);
      if (!sel) { problemes.push(`puce du bolide ${code} introuvable dans le rail`); continue; }
      await cliquer(page, sel);
      try { await attendre(page, (c) => window.__showroom.bolide3d === c, code); }
      catch { const e = await etat(); problemes.push(`${code} : __showroom.bolide3d = « ${e.bolide3d} » (repli : ${e.repli}) après 90 s`); continue; }
      await imagesDePlus(page, 2);
      await coherence(skin, code);
      const r = await remplissage(page, '#c3');
      if (!r.present || !r.visible) problemes.push(`${code} : canvas #c3 absent ou invisible`);
      else if (r.perdu) problemes.push(`${code} : contexte WebGL de #c3 perdu`);
      else if (r.part < 0.02) problemes.push(`${code} : canvas #c3 vide (${(r.part * 100).toFixed(2)} % de l'image dessinée)`);
    }
    /* 4 clics rapprochés (même tâche JavaScript) : seul le dernier bolide demandé doit rester en scène */
    const selecteurs = []; for (const code of BOLIDES_TEMOINS) selecteurs.push(await puce(code));
    if (selecteurs.every(Boolean)) {
      await page.evaluate((liste) => liste.forEach((s) => document.querySelector(s).click()), selecteurs);
      const dernier = BOLIDES_TEMOINS[BOLIDES_TEMOINS.length - 1];
      try { await attendre(page, (c) => window.__showroom.bolide3d === c, dernier); } catch { problemes.push(`4 clics rapides : le dernier bolide (${dernier}) n'est pas exposé (« ${(await etat()).bolide3d} »)`); }
      await imagesDePlus(page, 3);
      const e = await coherence(skin, '4 clics rapides');
      if (e.bolide3d !== dernier) problemes.push(`4 clics rapides : bolide exposé « ${e.bolide3d} » au lieu de « ${dernier} »`);
    }
    /* bascule d'habillage en direct, bolide affiché : aller vers les deux autres, retour */
    const tour = SKINS.filter((s) => s !== skin).concat(skin);
    const avant = await lireEvts(page);
    for (const s of tour) {
      await choisir(page, s);
      try { await attendre(page, (x) => window.__showroom.habillage === x, s, 15000); } catch { /* signalé par coherence() */ }
      await imagesDePlus(page, 2);
      const e = await coherence(s, `bascule en direct ${skin} → … → ${s}`);
      if (e.bolide3d !== BOLIDES_TEMOINS[BOLIDES_TEMOINS.length - 1]) problemes.push(`bascule vers « ${s} » : le bolide exposé a changé (« ${e.bolide3d} »)`);
    }
    const recus = (await lireEvts(page)).slice(avant.length);
    if (recus.join('>') !== tour.join('>')) problemes.push(`gp:skin-change : reçu [${recus.join(', ')}] pour les bascules [${tour.join(', ')}]`);
    const r = await remplissage(page, '#c3');
    if (r.part < 0.02) problemes.push(`après les bascules : canvas #c3 vide (${(r.part * 100).toFixed(2)} %)`);
  } catch (err) { problemes.push('délai dépassé / exception : ' + String(err.message).split('\n')[0].slice(0, 300)); }
  await contexte.close();
  return { nom: `showroom/ onglet Bolides en 3D (${BOLIDES_TEMOINS.join(', ')}, 4 clics rapides, bascule en direct) — ${skin}`, problemes, absences };
}

/* E. Scènes 3D (caisses/, labo/, pantheon/) : bascule en direct aller-retour, deux tours, sans erreur ni doublon. */
const SCENES_DA = { caisses: 'salle-caisses-noel2026', labo: 'labo-noel2026', pantheon: 'pantheon-noel2026' };
async function controleSceneBascule(nav, p) {
  const problemes = [], absences = [];
  const contexte = await nav.newContext({ viewport: vue(p), deviceScaleFactor: 1 });
  await contexte.addInitScript(ESPION_SCENES); await contexte.addInitScript(JOURNAL_SKIN);
  const page = await contexte.newPage();
  ecouter(page, problemes, absences);
  const racineDA = SCENES_DA[p];
  try {
    await page.goto(adresse(p, 'skin=nintendo'), { waitUntil: 'load', timeout: 120000 });
    await attendre(page, () => (window.__gpScenes || []).some((s) => s.children.length > 2));
    await page.waitForTimeout(p === 'pantheon' ? 9000 : 3000);                // chargements réels (STL des trophées, JSON)
    const depart = await inspecter3D(page);
    for (const [nom, f] of Object.entries(depart.da)) if (f.visibles) problemes.push(`ouverture en nintendo : « ${nom} » visible (${f.visibles})`);
    const tour = ['noel2026', 'neon', 'noel2026', 'nintendo', 'noel2026', 'nintendo'];
    const totaux = [];
    for (let k = 0; k < tour.length; k++) {
      const s = tour[k];
      await choisir(page, s);
      if (s === 'noel2026') { try { await attendre(page, (n) => (window.__gpScenes || []).some((sc) => { let ok = false; sc.traverse((o) => { if (o.name === n && o.visible) ok = true; }); return ok; }), racineDA, 30000); } catch { /* signalé ci-dessous */ } }
      await page.waitForTimeout(1500);
      if ((await lireSkin(page)) !== s) problemes.push(`bascule ${k + 1} : data-skin = « ${await lireSkin(page)} » au lieu de « ${s} »`);
      const i = await inspecter3D(page), r = i.da[racineDA] || { total: 0, visibles: 0 };
      if (r.total > 1) problemes.push(`bascule ${k + 1} (${s}) : ${r.total} groupes « ${racineDA} » (doublon)`);
      if (r.visibles !== (s === 'noel2026' ? 1 : 0)) problemes.push(`bascule ${k + 1} (${s}) : ${r.visibles} groupe « ${racineDA} » visible`);
      if (s !== 'noel2026') for (const [nom, f] of Object.entries(i.da)) if (f.visibles) problemes.push(`bascule ${k + 1} (${s}) : objet « ${nom} » encore visible`);
      totaux.push(Object.values(i.da).reduce((n, f) => n + f.total, 0));
    }
    if (totaux[4] > totaux[2]) problemes.push(`les objets « noel2026 » s'accumulent d'une bascule à l'autre (${totaux[2]} → ${totaux[4]}) : reconstruction au lieu d'un affichage / masquage`);
    const recus = await lireEvts(page);
    if (recus.join('>') !== tour.join('>')) problemes.push(`gp:skin-change : reçu [${recus.join(', ')}] pour les bascules [${tour.join(', ')}]`);
    const r = await remplissage(page, '#c3');
    if (r.present && r.visible && r.part < 0.02) problemes.push(`après les bascules : canvas #c3 vide (${(r.part * 100).toFixed(2)} %)`);
  } catch (err) { problemes.push('délai dépassé / exception : ' + String(err.message).split('\n')[0].slice(0, 300)); }
  await contexte.close();
  return { nom: `${chemin(p)} scène 3D : bascule en direct nintendo → noel2026 → neon → noel2026 → nintendo (deux tours)`, problemes, absences };
}

/* F. Son de l'habillage « noel2026 » : muet par défaut, rien n'est demandé au pack avant le clic, bouton absent ailleurs. */
async function controleSon(nav) {
  const problemes = [], absences = [];
  const contexte = await nav.newContext({ viewport: vue('index'), deviceScaleFactor: 1 });
  const page = await contexte.newPage();
  ecouter(page, problemes, absences);
  const pack = [];                                              // toutes les requêtes vers sounds/noel2026/
  page.on('request', (q) => { if (/\/sounds\/noel2026\//.test(q.url())) pack.push({ url: q.url().replace(BASE, ''), statut: null }); });
  page.on('response', (r) => { if (/\/sounds\/noel2026\//.test(r.url())) { const f = pack.find((x) => x.url === r.url().replace(BASE, '') && x.statut === null); if (f) f.statut = r.status(); } });
  const bouton = () => page.evaluate(() => {
    const b = document.querySelector('#gp-da-switcher [data-son-bascule]'); if (!b) return null;
    const r = b.getBoundingClientRect(), s = getComputedStyle(b);
    return { visible: r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden', presse: b.getAttribute('aria-pressed') };
  });
  try {
    await page.goto(adresse('index', 'skin=noel2026'), { waitUntil: 'load', timeout: 120000 });
    try { await attendre(page, () => !!(window.GP_SON && window.GP_SON.actif), null, 15000); } catch { problemes.push('window.GP_SON absent sous noel2026 (module shared/son_da_noel2026.js non chargé)'); }
    await page.waitForTimeout(2500);
    let b = await bouton();
    if (!b || !b.visible) problemes.push('noel2026 : bouton son absent de la pilule');
    else if (b.presse !== 'false') problemes.push(`noel2026 : bouton son aria-pressed = « ${b.presse} » avant tout clic (le son doit être muet par défaut)`);
    if (await page.evaluate(() => !!(window.GP_SON && window.GP_SON.actif()))) problemes.push('GP_SON.actif() vrai avant tout clic');
    if (pack.length) problemes.push(`${pack.length} requête(s) vers sounds/noel2026/ AVANT le clic sur le bouton son : ${pack.slice(0, 3).map((x) => x.url).join(', ')}`);
    if (b && b.visible) {
      await cliquer(page, '#gp-da-switcher [data-son-bascule]');
      try { await attendre(page, () => window.GP_SON.actif() === true, null, 8000); } catch { problemes.push('après clic sur le bouton son : GP_SON.actif() reste faux'); }
      await page.waitForTimeout(3500);                          // manifeste, puis ambiance et bruitages
      b = await bouton();
      if (b.presse !== 'true') problemes.push(`après clic : bouton son aria-pressed = « ${b.presse} »`);
      if (!pack.some((x) => /manifeste\.json/.test(x.url))) problemes.push('après clic : le manifeste sounds/noel2026/manifeste.json n\'a pas été demandé');
      const rates = pack.filter((x) => x.statut !== null && x.statut >= 400);
      if (rates.length) problemes.push(`pack sonore : ${rates.length} fichier(s) en erreur : ${rates.map((x) => x.statut + ' ' + x.url).join(', ')}`);
      /* passage en direct à nintendo : le bouton disparaît ; retour : il revient, toujours actif */
      await choisir(page, 'nintendo'); await page.waitForTimeout(600);
      b = await bouton(); if (b && b.visible) problemes.push('nintendo (bascule en direct) : bouton son encore visible');
      await choisir(page, 'noel2026'); await page.waitForTimeout(600);
      b = await bouton(); if (!b || !b.visible) problemes.push('retour à noel2026 : bouton son disparu');
      await cliquer(page, '#gp-da-switcher [data-son-bascule]');
      try { await attendre(page, () => window.GP_SON.actif() === false, null, 8000); } catch { problemes.push('second clic sur le bouton son : GP_SON.actif() reste vrai'); }
    }
  } catch (err) { problemes.push('délai dépassé / exception : ' + String(err.message).split('\n')[0].slice(0, 300)); }
  await contexte.close();
  /* ouverture directe en nintendo (contexte neuf) : pas de bouton son visible, pack jamais demandé */
  const c2 = await nav.newContext({ viewport: vue('index'), deviceScaleFactor: 1 });
  const p2 = await c2.newPage();
  ecouter(p2, problemes, absences);
  let demandes = 0; p2.on('request', (q) => { if (/\/sounds\/noel2026\//.test(q.url())) demandes++; });
  try {
    await p2.goto(adresse('index', 'skin=nintendo'), { waitUntil: 'load', timeout: 120000 });
    await p2.waitForTimeout(2500);
    const visible = await p2.evaluate(() => { const b = document.querySelector('#gp-da-switcher [data-son-bascule]'); if (!b) return false; const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(b).display !== 'none'; });
    if (visible) problemes.push('nintendo : bouton son visible dans la pilule');
    if (demandes) problemes.push(`nintendo : ${demandes} requête(s) vers sounds/noel2026/`);
  } catch (err) { problemes.push('délai dépassé / exception : ' + String(err.message).split('\n')[0].slice(0, 300)); }
  await c2.close();
  return { nom: `son « noel2026 » : muet par défaut, pack demandé après le clic seulement (${pack.length} fichier(s), aucun 404), bouton absent en nintendo`, problemes, absences };
}

/* H. tv/ et pit/ en état de jeu réel (mode --relais seulement). */
async function admin(type, payload) {
  const r = await fetch(relais + '/api/v2/admin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin, type, payload: payload || {} }) });
  return r.json().catch(() => ({}));
}
async function controleTvJeuReel(nav) {
  const problemes = [], absences = [];
  let phaseDepart = null;
  try { phaseDepart = (await (await fetch(relais + '/api/v2/state')).json()).phase || null; } catch (e) { problemes.push('relais injoignable : ' + e.message); }
  const contexte = await nav.newContext({ viewport: vue('tv'), deviceScaleFactor: 1 });
  await contexte.addInitScript(ESPION_SCENES); await contexte.addInitScript(JOURNAL_SKIN);
  const page = await contexte.newPage();
  ecouter(page, problemes, absences);
  const plateaux = async () => { const i = await inspecter3D(page); return i.da.plateau_noel2026 || { total: 0, visibles: 0 }; };
  try {
    await page.goto(adresse('tv', 'skin=noel2026'), { waitUntil: 'load', timeout: 120000 });
    await attendre(page, () => { const s = document.getElementById('scene'); return !!s && s.children.length > 0; }, null, 30000);
    await page.waitForTimeout(2500);
    const vu = await page.evaluate(() => ({ texte: document.getElementById('scene').textContent, horsLigne: !document.getElementById('offline').classList.contains('hide'), hud: document.getElementById('hudMid').textContent.trim() }));
    if (/Relais introuvable/i.test(vu.texte)) problemes.push('tv/ : « Relais introuvable » alors que le relais répond');
    if (vu.horsLigne) problemes.push('tv/ : voile « Reconnexion au relais… » affiché');
    if (pin && phaseDepart) {
      /* entracte : carrousel 3D des concept-cars (createStage) */
      const r1 = await admin('phase.set', { phase: 'INTERMISSION' });
      if (!r1.ok) problemes.push('régie phase.set INTERMISSION refusée : ' + JSON.stringify(r1).slice(0, 120));
      else {
        await attendre(page, () => !!document.querySelector('#scene .inter canvas#c3'), null, 30000);
        await attendre(page, () => (window.__gpScenes || []).some((s) => { let ok = false; s.traverse((o) => { if (o.name === 'plateau_noel2026' && o.visible) ok = true; }); return ok; }), null, 60000).catch(() => {});
        await page.waitForTimeout(3000);
        let pl = await plateaux();
        if (pl.visibles !== 1) problemes.push(`entracte noel2026 : ${pl.visibles} podium(s) visible(s) au lieu de 1`);
        let r = await remplissage(page, '#scene canvas#c3');
        if (!r.present || r.part < 0.02) problemes.push(`entracte noel2026 : canvas 3D vide (${((r.part || 0) * 100).toFixed(2)} %)`);
        await choisir(page, 'nintendo'); await page.waitForTimeout(2500);
        pl = await plateaux(); if (pl.visibles !== 0) problemes.push(`entracte, bascule en direct vers nintendo : ${pl.visibles} podium(s) encore visible(s)`);
        await choisir(page, 'neon'); await page.waitForTimeout(1500);
        await choisir(page, 'noel2026'); await page.waitForTimeout(2500);
        pl = await plateaux(); if (pl.visibles !== 1 || pl.total > 1) problemes.push(`entracte, retour à noel2026 : ${pl.visibles} podium(s) visible(s), ${pl.total} au total`);
        /* cérémonie : trophée réel du Panthéon sur le podium élargi */
        const r2 = await admin('phase.set', { phase: 'CEREMONY' });
        if (!r2.ok) problemes.push('régie phase.set CEREMONY refusée : ' + JSON.stringify(r2).slice(0, 120));
        else {
          await attendre(page, () => !!document.querySelector('#scene .cer canvas#c3'), null, 30000);
          await page.waitForTimeout(9000);                       // STL du trophée
          pl = await plateaux(); if (pl.visibles !== 1) problemes.push(`cérémonie noel2026 : ${pl.visibles} podium(s) visible(s) au lieu de 1 (la scène de l'entracte doit être libérée)`);
          r = await remplissage(page, '#scene canvas#c3');
          if (!r.present || r.part < 0.02) problemes.push(`cérémonie noel2026 : canvas 3D vide (${((r.part || 0) * 100).toFixed(2)} %)`);
          await choisir(page, 'nintendo'); await page.waitForTimeout(2000);
          pl = await plateaux(); if (pl.visibles !== 0) problemes.push(`cérémonie, bascule vers nintendo : ${pl.visibles} podium(s) encore visible(s)`);
          await choisir(page, 'noel2026'); await page.waitForTimeout(1500);
        }
      }
    }
  } catch (err) { problemes.push('délai dépassé / exception : ' + String(err.message).split('\n')[0].slice(0, 300)); }
  if (pin && phaseDepart) { try { await admin('phase.set', { phase: phaseDepart }); await page.waitForTimeout(1500); } catch (e) { problemes.push('phase de départ non rétablie : ' + e.message); } }
  await contexte.close();
  return { nom: `tv/ en état de jeu réel${pin ? ' (entracte et cérémonie en 3D, bascule en direct, phase « ' + phaseDepart + ' » rétablie)' : ' (sans --pin : entracte et cérémonie non joués)'}`, problemes, absences };
}
async function controlePitJeuReel(nav, skin, jetons) {
  const problemes = [], absences = [];
  const contexte = await nav.newContext({ viewport: vue('pit'), deviceScaleFactor: 1 });
  await contexte.addInitScript(([jeton, num]) => { try { localStorage.setItem('gp.token', jeton); localStorage.setItem('gp.team', num); } catch (e) { /* stockage indisponible */ } }, [jetons[ecurie], ecurie]);
  const page = await contexte.newPage();
  ecouter(page, problemes, absences);
  try {
    await page.goto(adresse('pit', 'skin=' + skin), { waitUntil: 'load', timeout: 120000 });
    try { await attendre(page, () => document.querySelectorAll('#tabs button[data-tab]').length > 0, null, 30000); }
    catch { problemes.push('Pocket Pit non connecté (aucun onglet) malgré le jeton d\'écurie'); }
    /* le premier état reçu du relais ramène d'office l'onglet « Écurie » sur « Piste » pendant une manche (pit.js, autoPhase) :
       on attend que cet état soit affiché (bourse de l'écurie) avant de cliquer, sinon le clic est annulé par l'application */
    await attendre(page, () => !!document.querySelector('#top .purse'), null, 30000).catch(() => problemes.push('Pocket Pit : état de jeu non affiché (pas de bourse)'));
    await page.waitForTimeout(1500);
    const onglets = await page.evaluate(() => [...document.querySelectorAll('#tabs button[data-tab]')].map((b) => b.dataset.tab));
    for (const o of onglets) {
      await cliquer(page, `#tabs button[data-tab="${o}"]`);
      await page.waitForTimeout(1200);
      const v = await page.evaluate((id) => ({ actif: !!document.querySelector(`#tabs button[data-tab="${id}"].on`),
        deb: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth }), o);
      if (!v.actif) problemes.push(`onglet « ${o} » : non activé par le clic`);
      if (v.deb > 1) problemes.push(`onglet « ${o} » : débordement horizontal de ${v.deb} px`);
    }
    await page.waitForTimeout(1500);
    const e = await etatPilule(page);
    if (e.presente && e.recouvertes.length) problemes.push(`la pilule recouvre la barre d'onglets : ${e.recouvertes.slice(0, 3).join(', ')}`);
  } catch (err) { problemes.push('délai dépassé / exception : ' + String(err.message).split('\n')[0].slice(0, 300)); }
  await contexte.close();
  return { nom: `pit/ connecté (écurie ${ecurie}), tous les onglets — ${skin}`, problemes, absences };
}

(async () => {
  let chromium;
  try { ({ chromium } = require('playwright')); } catch { console.error('Playwright introuvable : npm i playwright'); process.exit(3); }
  const srv = relais ? null : serveur();
  const nav = await chromium.launch({ args: gpu ? ['--use-angle=default', '--ignore-gpu-blocklist']
    : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  if (capture) fs.mkdirSync(capture, { recursive: true });
  console.log(`Contrôle de la DA « noel2026 » — ${relais ? 'relais ' + relais : 'serveur statique intégré sur ' + RACINE}`);

  const resultats = [];
  for (const p of PAGES) for (const skin of SKINS) {
    const r = await visiter(nav, p, skin);
    resultats.push(r);
    process.stdout.write(`${r.problemes.length ? 'ÉCHEC' : 'OK   '} ${chemin(p).padEnd(12)} ${skin.padEnd(9)} (${r.duree.toFixed(1)} s${r.absences.length ? ', ' + r.absences.length + ' absence(s) connue(s)' : ''})\n`);
    for (const m of r.problemes) console.log('       ' + m);
  }
  const uniques = [];
  /* joue un contrôle unique et affiche son verdict aussitôt (le contrôle complet dure plus de dix minutes en rendu logiciel) */
  const unique = async (promesse) => {
    const t0 = Date.now(), u = await promesse; uniques.push(u);
    console.log(`${u.problemes.length ? 'ÉCHEC' : 'OK   '} ${u.nom} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    for (const m of u.problemes) console.log('       ' + m);
  };
  if (!filtre) {
    if (!seulementVague2) {
      await unique(controlePiluleMasquee(nav, 'noswitch'));
      await unique(controlePiluleMasquee(nav, 'capture'));
      await unique(controleSynchro(nav));
      await unique(controleAtmosphere(nav));
    }
    if (!sansVague2) {
      for (const skin of SKINS) await unique(controleShowroomBolides(nav, skin));
      for (const p of Object.keys(SCENES_DA)) await unique(controleSceneBascule(nav, p));
      await unique(controleSon(nav));
      if (relais) {
        await unique(controleTvJeuReel(nav));
        let jetons = null;
        if (fichierJetons) { try { jetons = JSON.parse(fs.readFileSync(fichierJetons, 'utf8')); } catch (e) { console.error('Jetons illisibles : ' + e.message); } }
        if (jetons && jetons[ecurie]) for (const skin of SKINS) await unique(controlePitJeuReel(nav, skin, jetons));
        else console.log('       (pit/ connecté non contrôlé : --jetons <fichier> absent ou sans jeton pour l\'écurie ' + ecurie + ')');
      }
    }
  }
  await nav.close(); if (srv) srv.close();

  /* ---------------------------------------------------------------- bilan */
  const col = 11, premier = 14;
  const ligne = (a, cells) => a.padEnd(premier) + cells.map((c) => String(c).padEnd(col)).join('');
  console.log('\n' + ligne('PAGE', SKINS));
  console.log('─'.repeat(premier + col * SKINS.length));
  for (const p of PAGES) {
    console.log(ligne(chemin(p), SKINS.map((s) => {
      const r = resultats.find((x) => x.page === p && x.skin === s);
      return r.problemes.length ? `ÉCHEC(${r.problemes.length})` : 'OK';
    })));
  }
  const toutesAbsences = resultats.concat(uniques).flatMap((r) => r.absences);
  const echecs = resultats.filter((r) => r.problemes.length).length + uniques.filter((u) => u.problemes.length).length;
  const nbProblemes = resultats.concat(uniques).reduce((n, r) => n + r.problemes.length, 0);
  console.log('─'.repeat(premier + col * SKINS.length));
  console.log(`Visites : ${resultats.length} (${PAGES.length} pages × ${SKINS.length} habillages)${uniques.length ? ' + ' + uniques.length + ' contrôles uniques' : ''}`);
  console.log(`Erreurs (console, page, HTTP ≥ 400 hors exclusions, contrôles) : ${nbProblemes}`);
  console.log(`Absences connues (exclusions documentées en tête de script) : ${toutesAbsences.length}`);
  for (const a of ABSENCES_CONNUES) {
    const liste = toutesAbsences.filter((x) => x.famille === a.nom);
    const chemins = [...new Set(liste.map((x) => x.url))].sort();
    console.log(`  • ${a.nom}${a.seulementStatique && relais ? ' — NON tolérée (mode --relais)' : ''} : ${liste.length} réponse(s), ${chemins.length} adresse(s) distincte(s)`);
    for (const c of chemins) console.log(`      ${c}  ×${liste.filter((x) => x.url === c).length}`);
  }
  console.log(echecs ? `${echecs} contrôle(s) en échec` : 'Tout est propre : 3 habillages appliqués, pilule opérante, zéro erreur console ou de page, zéro 404 hors absences connues.');
  process.exit(echecs ? 2 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
