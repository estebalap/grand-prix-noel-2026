/* Atmosphère visuelle pilotée par un THÈME (un par mode de jeu) : ciel, aurore/rubans, route en perspective,
   particules (neige, braises, pluie néon, étincelles, warp, poussière, serpentins), effets spéciaux
   (soleil rétro, projecteurs, feux de régime F1).
   Performances (voir perf.js) : dessinée par la boucle UNIQUE de la page, à 60 images/s au plus (30 quand une scène 3D
   occupe le premier plan, moins si le régulateur dégrade), dans un tampon plafonné par un budget de pixels (le fond est
   flou par nature : inutile de le calculer en DPR 3 ou en 4K), ciel et étoiles précalculés une fois par
   redimensionnement, halo de la route limité à sa zone.
   Habillage « noel2026 » (<html data-skin="noel2026">, voir shared/da_noel2026.css) : une surcouche se marie au thème du
   mode de jeu actif — voile nuit d'hiver / velours et constellation cristalline (semis de Poisson déterministe triangulé
   par Delaunay, algorithme de Bowyer-Watson) peints UNE fois dans un calque (calqueNoel) posé sur le ciel et le décor du
   thème, lueur d'âtre précalculée en bas d'écran, braises et flocons d'or en sprites (aucune allocation par image).
   Suit data-skin par MutationObserver. */
import { THEMES, DEFAULT_THEME } from './themes.js';
import { createScenery } from './scenes.js';
import { boucle, budget, dprPour, onNiveau } from './perf.js';

const TAU = Math.PI * 2;

/* ------------------------------------------------------------ géométrie procédurale de l'habillage « noel2026 » */
function mulberry(graine) {                                   // générateur déterministe (même semis à chaque chargement)
  let a = graine >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/* Semis de Poisson (Bridson) à rayon variable : rayon(x, y) = distance minimale locale entre deux points. */
function semisPoisson(L, Hh, rayon, rMin, alea, max = 420) {
  const pas = rMin / Math.SQRT2, nx = Math.ceil(L / pas) + 1, ny = Math.ceil(Hh / pas) + 1;
  const grille = new Int32Array(nx * ny).fill(-1), pts = [], actifs = [];
  const poser = (x, y) => { grille[((y / pas) | 0) * nx + ((x / pas) | 0)] = pts.length; actifs.push(pts.length); pts.push([x, y]); };
  const libre = (x, y) => {
    const r = rayon(x, y), k = Math.ceil(r / pas), cx = (x / pas) | 0, cy = (y / pas) | 0;
    for (let j = Math.max(0, cy - k); j <= Math.min(ny - 1, cy + k); j++) for (let i = Math.max(0, cx - k); i <= Math.min(nx - 1, cx + k); i++) {
      const q = grille[j * nx + i];
      if (q >= 0 && (pts[q][0] - x) ** 2 + (pts[q][1] - y) ** 2 < r * r) return false;
    }
    return true;
  };
  poser(L * 0.5, Hh * 0.3);
  while (actifs.length && pts.length < max) {
    const ia = (alea() * actifs.length) | 0, [px, py] = pts[actifs[ia]], r = rayon(px, py);
    let trouve = false;
    for (let e = 0; e < 18; e++) {
      const a = alea() * TAU, d = r * (1 + alea()), x = px + Math.cos(a) * d, y = py + Math.sin(a) * d;
      if (x < 0 || y < 0 || x >= L || y >= Hh || !libre(x, y)) continue;
      poser(x, y); trouve = true; break;
    }
    if (!trouve) { actifs[ia] = actifs[actifs.length - 1]; actifs.pop(); }
  }
  return pts;
}
/* Triangulation de Delaunay par Bowyer-Watson (insertion incrémentale dans un super-triangle). Renvoie [[a, b, c], …]. */
function delaunay(pts) {
  const n = pts.length;
  if (n < 3) return [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  const d = Math.max(x1 - x0, y1 - y0, 1) * 12, mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  const P = pts.concat([[mx - d, my - d], [mx + d, my - d], [mx, my + d]]);
  const cercle = (a, b, c) => {                               // cercle circonscrit : centre + rayon au carré
    const [ax, ay] = P[a], [bx, by] = P[b], [cx, cy] = P[c];
    const D = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by)) || 1e-12;
    const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / D;
    const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / D;
    return { a, b, c, ux, uy, r2: (ax - ux) ** 2 + (ay - uy) ** 2 };
  };
  let tris = [cercle(n, n + 1, n + 2)];
  for (let i = 0; i < n; i++) {
    const [px, py] = P[i], bords = new Map(), garde = [];
    for (const t of tris) {
      if ((px - t.ux) ** 2 + (py - t.uy) ** 2 < t.r2) {       // triangle « mauvais » : ses arêtes non partagées forment la cavité
        for (const [u, v] of [[t.a, t.b], [t.b, t.c], [t.c, t.a]]) { const k = u < v ? u * 100000 + v : v * 100000 + u; if (bords.has(k)) bords.set(k, null); else bords.set(k, [u, v]); }
      } else garde.push(t);
    }
    for (const ar of bords.values()) if (ar) garde.push(cercle(ar[0], ar[1], i));
    tris = garde;
  }
  return tris.filter((t) => t.a < n && t.b < n && t.c < n).map((t) => [t.a, t.b, t.c]);
}
function spriteHalo(taille, arrets) {                         // petit disque à dégradé radial, dessiné une fois
  const c = document.createElement('canvas'); c.width = c.height = taille;
  const x = c.getContext('2d'), g = x.createRadialGradient(taille / 2, taille / 2, 0, taille / 2, taille / 2, taille / 2);
  for (const [p, coul] of arrets) g.addColorStop(p, coul);
  x.fillStyle = g; x.fillRect(0, 0, taille, taille);
  return c;
}

export function startAtmosphere(opts = {}) {
  const { road = false, snow = 1, aurora = 1, theme = DEFAULT_THEME } = opts;
  let cv = document.getElementById('atmo');
  if (!cv) { cv = document.createElement('canvas'); cv.id = 'atmo'; document.body.prepend(cv); }
  const ctx = cv.getContext('2d');
  let W = 0, H = 0, dpr = 1;
  let fondCiel = null, etoilesA = null, etoilesB = null;       // calques précalculés (ciel dégradé, 2 demi-champs d'étoiles)
  // habillage « noel2026 » : calque voile + constellation de Delaunay, lueur d'âtre précalculée, braises en sprites
  let calqueNoel = null;
  const racine = document.documentElement;
  let noel = racine.dataset.skin === 'noel2026';
  let lueurAtre = null, hAtre = 0, braises = [];
  const spriteBraise = spriteHalo(48, [[0, 'rgba(255,244,214,1)'], [0.22, 'rgba(255,176,72,.85)'], [0.6, 'rgba(232,96,28,.22)'], [1, 'rgba(232,96,28,0)']]);
  const spriteFlocon = spriteHalo(48, [[0, 'rgba(255,253,242,1)'], [0.3, 'rgba(255,229,150,.6)'], [1, 'rgba(255,229,150,0)']]);
  let T = THEMES[theme] || THEMES[DEFAULT_THEME];
  const state = { speed: 0.25, targetSpeed: 0.25, snow, aurora, road, hue: 0, paused: false, quality: 1, level: 0 };
  let parts = [], stars = [];
  const scenery = createScenery();

  const spawn = (p, init) => {
    const k = T.particles.kind;
    p.z = Math.random(); p.p = Math.random() * TAU;
    if (k === 'warp') { p.a = Math.random() * TAU; p.r = Math.random() * 0.05 + (init ? Math.random() * 0.6 : 0); p.h = Math.random() * 360; return p; }
    p.x = Math.random() * W; p.y = init ? Math.random() * H : (k === 'embers' ? H + 10 : -10);
    p.r = 0.6 + Math.random() * 2.2;
    if (k === 'embers') p.r = 0.8 + Math.random() * 2.4;
    if (k === 'dust') { p.r = 1 + Math.random() * 3.5; p.y = Math.random() * H; }
    if (k === 'bits') { p.w = 4 + Math.random() * 6; p.h2 = 8 + Math.random() * 10; p.c = T.particles.colors[(Math.random() * T.particles.colors.length) | 0]; p.rot = Math.random() * TAU; }
    if (k === 'rain') { p.len = 14 + Math.random() * 30; p.c = T.particles.colors[(Math.random() * T.particles.colors.length) | 0]; }
    if (k === 'sparks') { p.len = 10 + Math.random() * 40; p.y = Math.random() * H; p.x = init ? Math.random() * W : W + 20; }
    return p;
  };

  function calque() { const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height; const x = c.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); return [c, x]; }
  function precalculer() {
    // ciel : un dégradé plein écran recalculé à chaque image coûtait un remplissage complet + l'interpolation ; une fois suffit
    const [c, x] = calque();
    const g = x.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, T.sky[0]); g.addColorStop(0.45, T.sky[1]); g.addColorStop(1, T.sky[2]);
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    fondCiel = c;
    if (noel) { const [cn, xn] = calque(); peindreNoel(xn); calqueNoel = cn; } else calqueNoel = null;
    // étoiles : 2 demi-champs dessinés une fois ; le scintillement = 2 opacités en opposition de phase (2 images au lieu
    // de centaines de cercles par image)
    const [a, xa] = calque(), [b, xb] = calque();
    stars.forEach((s, i) => { const k = i % 2 ? xb : xa; k.fillStyle = `rgba(${T.starColor},1)`; k.beginPath(); k.arc(s.x, s.y, s.r, 0, TAU); k.fill(); });
    etoilesA = a; etoilesB = b;
    precalculerAtre();
  }
  /* Voile nuit d'hiver + constellation cristalline, peints une seule fois par-dessus le ciel du thème. */
  function peindreNoel(x) {
    const v = x.createLinearGradient(0, 0, 0, H);
    v.addColorStop(0, 'rgba(4,8,20,.68)'); v.addColorStop(0.5, 'rgba(11,21,40,.6)'); v.addColorStop(1, 'rgba(23,11,28,.64)');
    x.fillStyle = v; x.fillRect(0, 0, W, H);
    const Hs = H * 0.6;                                        // la constellation vit dans la partie haute du ciel
    if (W < 40 || Hs < 40) return;
    const r0 = Math.max(30, Math.sqrt(W * Hs / 300));
    const rayon = (px, py) => r0 * (0.85 + 1.5 * (py / Hs) ** 1.4);          // mailles fines en haut, larges vers l'horizon
    const alea = mulberry(20261223);
    const pts = semisPoisson(W, Hs, rayon, r0 * 0.85, alea);
    const tris = delaunay(pts);
    const fondu = (py) => Math.max(0, 1 - py / Hs) ** 1.25;
    const OR = '255,228,158', GIVRE = '191,233,255';
    x.save();
    x.lineCap = 'round';
    const vues = new Set();
    for (const [a, b, c] of tris) {
      const cy = (pts[a][1] + pts[b][1] + pts[c][1]) / 3, h = ((a * 73856093) ^ (b * 19349663) ^ (c * 83492791)) >>> 0;
      if (h % 100 < 16) {                                      // quelques facettes de cristal à peine teintées
        x.fillStyle = `rgba(${h % 2 ? OR : GIVRE},${0.045 * fondu(cy)})`;
        x.beginPath(); x.moveTo(pts[a][0], pts[a][1]); x.lineTo(pts[b][0], pts[b][1]); x.lineTo(pts[c][0], pts[c][1]); x.closePath(); x.fill();
      }
      for (const [u, w] of [[a, b], [b, c], [c, a]]) {
        const k = u < w ? u * 100000 + w : w * 100000 + u;
        if (vues.has(k)) continue;
        vues.add(k);
        const [ux, uy] = pts[u], [wx, wy] = pts[w], my = (uy + wy) / 2;
        if (Math.hypot(wx - ux, wy - uy) > rayon(ux, my) * 3.1) continue;     // arêtes d'enveloppe trop longues : écartées
        x.strokeStyle = `rgba(${Math.imul(k, 40503) >>> 0 & 3 ? OR : GIVRE},${0.2 * fondu(my)})`;
        x.lineWidth = 0.75;
        x.beginPath(); x.moveTo(ux, uy); x.lineTo(wx, wy); x.stroke();
      }
    }
    pts.forEach(([px, py], i) => {                             // nœuds : grains d'or, un sur sept scintille en croix de givre
      const f = fondu(py);
      if (f <= 0.02) return;
      x.fillStyle = `rgba(${i % 3 ? OR : GIVRE},${0.5 * f})`;
      x.beginPath(); x.arc(px, py, i % 7 === 0 ? 1.7 : 1.05, 0, TAU); x.fill();
      if (i % 7 === 0) {
        const l = 5 + (i % 4) * 1.5;
        x.strokeStyle = `rgba(255,253,242,${0.42 * f})`; x.lineWidth = 0.7;
        x.beginPath(); x.moveTo(px - l, py); x.lineTo(px + l, py); x.moveTo(px, py - l); x.lineTo(px, py + l); x.stroke();
      }
    });
    x.restore();
  }
  /* Lueur d'âtre (cheminée) : un bandeau précalculé posé en bas d'écran, et le semis de braises / flocons d'or. */
  function precalculerAtre() {
    if (!noel || W < 2 || H < 2) { lueurAtre = null; braises = []; return; }
    hAtre = Math.round(H * 0.34);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.floor(W * dpr * 0.5)); c.height = Math.max(1, Math.floor(hAtre * dpr * 0.5));   // flou par nature : demi-définition
    const x = c.getContext('2d');
    x.scale(c.width / W, c.height / hAtre);
    const g = x.createRadialGradient(W / 2, hAtre * 1.18, 0, W / 2, hAtre * 1.18, Math.max(W * 0.62, hAtre));
    g.addColorStop(0, 'rgba(255,170,72,.34)'); g.addColorStop(0.4, 'rgba(232,96,28,.15)'); g.addColorStop(0.72, 'rgba(200,16,46,.05)'); g.addColorStop(1, 'rgba(200,16,46,0)');
    x.fillStyle = g; x.fillRect(0, 0, W, hAtre);
    lueurAtre = c;
    const n = Math.max(6, Math.round(Math.min(30, (W * H) / 52000) * state.quality * budget().particules));
    braises = Array.from({ length: n }, (_, i) => naitreBraise({ flocon: i % 3 === 0 }, true));
  }
  function naitreBraise(b, init) {
    b.x = Math.random() * W; b.p = Math.random() * TAU; b.z = Math.random();
    if (b.flocon) { b.y = init ? Math.random() * H : -12; b.v = 0.12 + b.z * 0.3; b.r = 3 + b.z * 5; }
    else { b.y = H + 12 - (init ? Math.random() * H * 0.5 : 0); b.v = 0.25 + b.z * 0.6; b.r = 4 + b.z * 7; }
    return b;
  }
  function dessinerNoel(t, dt) {
    if (!lueurAtre) return;
    const sp = dt / 16;
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = 0.78 + 0.22 * Math.sin(t * 0.0011);     // l'âtre respire
    ctx.drawImage(lueurAtre, 0, H - hAtre, W, hAtre);
    for (const b of braises) {
      if (b.flocon) {                                          // flocon d'or : descend lentement, scintille
        b.y += b.v * sp; b.x += Math.sin(t * 0.0006 + b.p) * 0.22 * sp;
        if (b.y > H + 12) naitreBraise(b, false);
        ctx.globalAlpha = (0.16 + b.z * 0.3) * (0.6 + 0.4 * Math.sin(t * 0.0021 + b.p * 2));
        ctx.drawImage(spriteFlocon, b.x - b.r, b.y - b.r, b.r * 2, b.r * 2);
      } else {                                                 // braise : monte de la cheminée et s'éteint en altitude
        b.y -= b.v * sp; b.x += Math.sin(t * 0.0013 + b.p) * 0.35 * sp;
        const vie = (b.y - H * 0.42) / (H * 0.58);
        if (vie <= 0) { naitreBraise(b, false); continue; }
        ctx.globalAlpha = Math.min(1, vie * 1.6) * (0.3 + b.z * 0.45) * (0.65 + 0.35 * Math.sin(t * 0.008 + b.p * 3));
        ctx.drawImage(spriteBraise, b.x - b.r, b.y - b.r, b.r * 2, b.r * 2);
      }
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
  function resize() {
    W = cv.clientWidth; H = cv.clientHeight;
    dpr = dprPour(W, H, '2d');
    cv.width = Math.max(1, Math.floor(W * dpr)); cv.height = Math.max(1, Math.floor(H * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const dens = T.particles.density * state.snow * state.quality * budget().particules;
    const n = Math.min(Math.round((W * H) / 14000 * dens), 300);
    parts = Array.from({ length: n }, () => spawn({}, true));
    stars = Array.from({ length: Math.round((W * H) / 9000 * T.stars) }, () => ({ x: Math.random() * W, y: Math.random() * H * 0.62, r: Math.random() * 1.3 + 0.2, p: Math.random() * TAU }));
    precalculer();
  }
  window.addEventListener('resize', resize);
  resize();
  // changement d'habillage en direct (sélecteur flottant, touche K, autre onglet) : on repeint les calques, sans recréer les particules
  if (typeof MutationObserver !== 'undefined') {
    new MutationObserver(() => {
      const v = racine.dataset.skin === 'noel2026';
      if (v === noel) return;
      noel = v; precalculer();
    }).observe(racine, { attributes: true, attributeFilter: ['data-skin'] });
  }

  function drawSky(t) {
    ctx.drawImage(fondCiel, 0, 0, W, H);
    const tw = 0.5 + 0.5 * Math.sin(t * 0.0015);
    ctx.globalAlpha = 0.25 + tw * 0.65; ctx.drawImage(etoilesA, 0, 0, W, H);
    ctx.globalAlpha = 0.9 - tw * 0.65; ctx.drawImage(etoilesB, 0, 0, W, H);
    ctx.globalAlpha = 1;
    if (state.aurora > 0 && (T.aurora ?? 1) > 0) {
      ctx.globalCompositeOperation = 'screen';
      for (const r of T.ribbons) {
        const cy = H * r.y;
        const grad = ctx.createLinearGradient(0, cy - H * 0.22, 0, cy + H * 0.2);
        grad.addColorStop(0, `rgba(${r.c},0)`); grad.addColorStop(0.5, `rgba(${r.c},${r.a * state.aurora * (T.aurora ?? 1)})`); grad.addColorStop(1, `rgba(${r.c},0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        const step = Math.max(24, W / 60);
        ctx.moveTo(0, cy + H * 0.25);
        for (let x = 0; x <= W + step; x += step) {
          const y = cy + Math.sin(x * 0.004 + t * r.s * 6 * T.waveSpeed + r.ph) * H * 0.07 + Math.sin(x * 0.011 - t * r.s * 9 * T.waveSpeed + r.ph) * H * 0.025;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(W, cy + H * 0.3); ctx.closePath(); ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  function drawSun(horizon, vx) {
    const R = Math.min(W, H) * 0.22;
    const g = ctx.createLinearGradient(0, horizon - R, 0, horizon);
    g.addColorStop(0, T.road.sun[0]); g.addColorStop(1, T.road.sun[1]);
    ctx.save();
    ctx.beginPath(); ctx.rect(0, horizon - R - 4, W, R + 4); ctx.clip();
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(vx, horizon, R, Math.PI, TAU); ctx.fill();
    ctx.fillStyle = T.sky[2];
    for (let i = 1; i < 7; i++) { const yy = horizon - R * (i / 7) * 0.92; ctx.fillRect(vx - R, yy, R * 2, i * 1.3 + 1); }
    ctx.restore();
  }

  let roadOffset = 0;
  function drawRoad(dt, t) {
    roadOffset = (roadOffset + dt * state.speed * 0.0016) % 1;
    const horizon = H * 0.62, vx = W / 2, R = T.road;
    if (R.sun) drawSun(horizon, vx);
    const g = ctx.createLinearGradient(0, horizon, 0, H);
    g.addColorStop(0, 'rgba(10,14,45,0)'); g.addColorStop(1, R.ground);
    ctx.fillStyle = g; ctx.fillRect(0, horizon, W, H - horizon);
    const roadHalfTop = W * 0.012, roadHalfBot = W * 0.58;
    ctx.beginPath();
    ctx.moveTo(vx - roadHalfTop, horizon); ctx.lineTo(vx + roadHalfTop, horizon);
    ctx.lineTo(vx + roadHalfBot, H); ctx.lineTo(vx - roadHalfBot, H); ctx.closePath();
    const rg = ctx.createLinearGradient(0, horizon, 0, H);
    rg.addColorStop(0, R.fill[0]); rg.addColorStop(0.35, R.fill[1]); rg.addColorStop(1, R.fill[2]);
    ctx.fillStyle = rg; ctx.fill();
    for (let i = -2; i <= 2; i++) {
      const edge = i / 2;
      ctx.beginPath();
      ctx.moveTo(vx + edge * roadHalfTop, horizon); ctx.lineTo(vx + edge * roadHalfBot, H);
      const lg = ctx.createLinearGradient(0, horizon, 0, H);
      const col = Math.abs(i) === 2 ? R.edge : R.lane;
      lg.addColorStop(0, `rgba(${col},0)`); lg.addColorStop(1, `rgba(${col},${Math.abs(i) === 2 ? 0.8 : 0.28})`);
      ctx.strokeStyle = lg; ctx.lineWidth = Math.abs(i) === 2 ? 3.2 : 1.6; ctx.stroke();
    }
    for (let k = 0; k < 16; k++) {
      const f = ((k + roadOffset) / 16);
      const p = f * f * f;
      const y = horizon + (H - horizon) * p;
      const half = roadHalfTop + (roadHalfBot - roadHalfTop) * p;
      const hue = R.hue ? (R.hue[0] + ((k * R.hue[1]) + state.hue * R.hue[2]) % R.hue[3]) : (k * 38 + state.hue) % 360;
      ctx.strokeStyle = `hsla(${hue},${R.sat}%,${R.light}%,${0.05 + p * 0.5})`;
      ctx.lineWidth = 1 + p * 5;
      ctx.beginPath(); ctx.moveTo(vx - half, y); ctx.lineTo(vx + half, y); ctx.stroke();
    }
    if (R.grid) {                                   // plancher « grille » néon (Tokyo)
      ctx.strokeStyle = `rgba(${R.grid},.14)`; ctx.lineWidth = 1;
      for (let i = -14; i <= 14; i++) { ctx.beginPath(); ctx.moveTo(vx + i * roadHalfTop * 2, horizon); ctx.lineTo(vx + i * W * 0.14, H); ctx.stroke(); }
    }
    const hr = W * 0.42, hg = ctx.createRadialGradient(vx, horizon, 0, vx, horizon, hr);
    hg.addColorStop(0, `rgba(${R.halo},.22)`); hg.addColorStop(1, `rgba(${R.halo},0)`);
    ctx.fillStyle = hg; ctx.fillRect(vx - hr, Math.max(0, horizon - hr), hr * 2, Math.min(H, horizon + hr) - Math.max(0, horizon - hr));   // seulement là où le halo existe
  }

  function drawParticles(t, dt) {
    const P = T.particles, k = P.kind, sp = dt / 16, sw = (state.speed - 0.25);
    if (k === 'warp') {
      const cx = W / 2, cy = H * 0.55, maxR = Math.hypot(W, H) * 0.6;
      for (const p of parts) {
        p.r += (0.004 + p.r * 0.05 + state.speed * 0.01) * sp;
        if (p.r > 1) { spawn(p, false); continue; }
        const r0 = p.r * maxR, r1 = Math.min(maxR, r0 + 4 + p.r * 70);
        ctx.strokeStyle = `hsla(${(p.h + state.hue * 2) % 360},95%,68%,${Math.min(1, p.r * 1.6)})`;
        ctx.lineWidth = 0.6 + p.r * 2.4;
        ctx.beginPath(); ctx.moveTo(cx + Math.cos(p.a) * r0, cy + Math.sin(p.a) * r0); ctx.lineTo(cx + Math.cos(p.a) * r1, cy + Math.sin(p.a) * r1); ctx.stroke();
      }
      return;
    }
    for (const p of parts) {
      if (k === 'snow') {
        const s = (0.25 + p.z * 0.9) * sp;
        p.y += s * 0.9 * (0.5 + p.r * 0.35);
        p.x += Math.sin(t * 0.0008 + p.p) * 0.35 * (0.4 + p.z) + sw * 2.5 * p.z;
        if (p.y > H + 4) spawn(p, false);
        ctx.fillStyle = `rgba(${P.color},${0.25 + p.z * 0.65})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (0.6 + p.z * 0.7), 0, TAU); ctx.fill();
      } else if (k === 'embers') {
        p.y -= (0.5 + p.z * 1.6) * sp * (1 + state.speed);
        p.x += Math.sin(t * 0.002 + p.p) * 0.6;
        if (p.y < -10) spawn(p, false);
        const fl = 0.5 + 0.5 * Math.sin(t * 0.01 + p.p * 3);
        ctx.fillStyle = `rgba(${P.color},${(0.25 + p.z * 0.6) * (0.5 + fl * 0.5)})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (0.6 + fl * 0.6), 0, TAU); ctx.fill();
      } else if (k === 'rain') {
        p.y += (9 + p.z * 14) * sp; p.x -= 2.2 * sp;
        if (p.y > H + 40) spawn(p, false);
        ctx.strokeStyle = p.c; ctx.globalAlpha = 0.25 + p.z * 0.5; ctx.lineWidth = 1 + p.z;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + 3, p.y - p.len); ctx.stroke(); ctx.globalAlpha = 1;
      } else if (k === 'sparks') {
        p.x -= (14 + p.z * 26) * sp * (1 + state.speed * 2);
        if (p.x < -60) spawn(p, false);
        ctx.strokeStyle = `rgba(${P.color},${0.2 + p.z * 0.6})`; ctx.lineWidth = 1 + p.z * 1.4;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + p.len, p.y + p.len * 0.05); ctx.stroke();
      } else if (k === 'dust') {
        p.x += Math.sin(t * 0.0004 + p.p) * 0.25 + 0.08 * sp; p.y += Math.cos(t * 0.0003 + p.p) * 0.2 - 0.04 * sp;
        if (p.x > W + 10) p.x = -10; if (p.y < -10) p.y = H + 10; if (p.y > H + 10) p.y = -10;
        const gl = 0.2 + 0.25 * Math.sin(t * 0.001 + p.p * 2);
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 3);
        g.addColorStop(0, `rgba(${P.color},${gl + 0.2})`); g.addColorStop(1, `rgba(${P.color},0)`);
        ctx.fillStyle = g; ctx.fillRect(p.x - p.r * 3, p.y - p.r * 3, p.r * 6, p.r * 6);
      } else if (k === 'bits') {
        p.y += (0.6 + p.z * 1.4) * sp; p.x += Math.sin(t * 0.001 + p.p) * 0.7; p.rot += 0.02 * sp;
        if (p.y > H + 12) spawn(p, false);
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.globalAlpha = 0.35 + p.z * 0.5; ctx.fillStyle = p.c;
        ctx.fillRect(-p.w / 2, -p.h2 / 2, p.w, p.h2); ctx.restore(); ctx.globalAlpha = 1;
      }
    }
  }

  function drawExtras(t) {
    const X = T.extras;
    if (X.spot) {                                    // projecteurs jaunes balayant la piste (Le Mans)
      ctx.globalCompositeOperation = 'screen';
      [[0.08, 1], [0.92, -1]].forEach(([fx, dir], i) => {
        const ox = W * fx, oy = H, ang = -Math.PI / 2 + Math.sin(t * 0.0006 + i * 2) * 0.45 * dir;
        const len = H * 1.2, spread = 0.2;
        const g = ctx.createRadialGradient(ox, oy, 0, ox, oy, len);
        g.addColorStop(0, `rgba(${X.spot},.30)`); g.addColorStop(1, `rgba(${X.spot},0)`);
        ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(ox, oy);
        ctx.lineTo(ox + Math.cos(ang - spread) * len, oy + Math.sin(ang - spread) * len);
        ctx.lineTo(ox + Math.cos(ang + spread) * len, oy + Math.sin(ang + spread) * len); ctx.closePath(); ctx.fill();
      });
      ctx.globalCompositeOperation = 'source-over';
    }
    if (X.rev) {                                     // rampe de feux de régime F1
      const n = 16, gap = Math.min(30, W / 40), r = gap * 0.32, x0 = W / 2 - (n * gap) / 2, y = 20;
      const lvl = n * (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 0.0021 * (0.6 + state.speed))));
      for (let i = 0; i < n; i++) {
        const col = i < 5 ? '61,220,151' : i < 10 ? '255,209,102' : i < 13 ? '255,59,87' : '76,201,240';
        const on = i < lvl;
        ctx.fillStyle = `rgba(${col},${on ? 0.95 : 0.12})`;
        ctx.beginPath(); ctx.arc(x0 + i * gap + gap / 2, y, r, 0, TAU); ctx.fill();
        if (on) { ctx.fillStyle = `rgba(${col},.18)`; ctx.beginPath(); ctx.arc(x0 + i * gap + gap / 2, y, r * 2.6, 0, TAU); ctx.fill(); }
      }
    }
    if (X.flash) {                                   // éclairs d'alerte / chaos
      const f = Math.max(0, Math.sin(t * 0.0009 * X.flash) - 0.985) * 40;
      if (f > 0) { ctx.fillStyle = `rgba(${T.flashColor},${Math.min(0.22, f * 0.22)})`; ctx.fillRect(0, 0, W, H); }
    }
  }

  function loop(t, pas) {
    if (state.paused) return;
    const dt = Math.min(64, pas);
    state.speed += (state.targetSpeed - state.speed) * Math.min(1, dt / 400);
    state.hue = (state.hue + dt * T.hueSpeed) % 360;
    drawSky(t);
    scenery.draw(ctx, T, W, H, t, state.speed);
    if (state.road) drawRoad(dt, t);
    if (noel && calqueNoel) ctx.drawImage(calqueNoel, 0, 0, W, H);        // voile nuit d'hiver + constellation : 1 seul drawImage
    if (state.snow > 0) drawParticles(t, dt);
    if (noel) dessinerNoel(t, dt);
    drawExtras(t);
    scenery.overlay(ctx, T, W, H, t, state.speed);
  }
  const tache = boucle('atmosphere', loop, { fps: budget().fxFps });
  // le régulateur de perf.js baisse la cadence, la définition et les particules si la page rame
  let niv0 = 0;
  onNiveau((n, b) => { tache.fps = b.fxFps; if (n !== niv0) { niv0 = n; state.quality = Math.max(0.35, 1 - n * 0.2); resize(); } });

  return {
    setSpeed(v) { state.targetSpeed = v; },
    setRoad(v) { state.road = v; },
    setAurora(v) { state.aurora = v; },
    setSnow(v) { state.snow = v; resize(); },
    pause(v) { state.paused = v; tache.pause(v); },
    setTheme(id) { const n = THEMES[id] || THEMES[DEFAULT_THEME]; if (n === T) return; T = n; resize(); },
    get resolution() { return { dpr, px: cv.width * cv.height }; },
    get theme() { return T.id; },
  };
}

/* ---------------------------------------------------------------- confettis */
let cfCv, cfCtx, parts = [], cfRunning = false, cfTache = null;
function ensureConfetti() {
  if (cfCv) return;
  cfCv = document.createElement('canvas');
  cfCv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:900;pointer-events:none';
  document.body.appendChild(cfCv);
  cfCtx = cfCv.getContext('2d');
  const rs = () => { cfCv.width = innerWidth; cfCv.height = innerHeight; };
  addEventListener('resize', rs); rs();
}
const PALETTE = ['#ffd36a', '#fff3c4', '#ff3b57', '#19b87a', '#8fdcff', '#9b6bff', '#ffffff'];
export function confetti({ x = 0.5, y = 0.4, count = 140, power = 1, spread = TAU, angle = -Math.PI / 2, gravity = 0.18 } = {}) {
  ensureConfetti();
  const cx = x * cfCv.width, cy = y * cfCv.height;
  for (let i = 0; i < count; i++) {
    const a = angle + (Math.random() - 0.5) * spread;
    const v = (4 + Math.random() * 11) * power;
    parts.push({ x: cx, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, w: 6 + Math.random() * 8, h: 3 + Math.random() * 6, r: Math.random() * TAU, vr: (Math.random() - 0.5) * 0.4,
      c: PALETTE[(Math.random() * PALETTE.length) | 0], life: 160 + Math.random() * 120, g: gravity, shape: Math.random() < 0.18 ? 1 : 0 });
  }
  if (!cfRunning) { cfRunning = true; cfTache = boucle('confettis', stepConfetti, { fps: 60, premierPlan: true }); }
}
function stepConfetti() {
  cfCtx.clearRect(0, 0, cfCv.width, cfCv.height);
  parts = parts.filter((p) => p.life > 0 && p.y < cfCv.height + 40);
  for (const p of parts) {
    p.vy += p.g; p.vx *= 0.992; p.x += p.vx; p.y += p.vy; p.r += p.vr; p.life--;
    cfCtx.save(); cfCtx.translate(p.x, p.y); cfCtx.rotate(p.r);
    cfCtx.globalAlpha = Math.min(1, p.life / 40); cfCtx.fillStyle = p.c;
    if (p.shape) { cfCtx.beginPath(); cfCtx.arc(0, 0, p.w / 2.4, 0, TAU); cfCtx.fill(); } else cfCtx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
    cfCtx.restore();
  }
  if (!parts.length) { cfRunning = false; cfTache.arreter(); cfTache = null; cfCtx.clearRect(0, 0, cfCv.width, cfCv.height); }
}
export function confettiCannons() {
  confetti({ x: 0.04, y: 0.95, count: 120, angle: -Math.PI / 3, spread: 0.7, power: 1.5 });
  confetti({ x: 0.96, y: 0.95, count: 120, angle: -Math.PI * 2 / 3, spread: 0.7, power: 1.5 });
  setTimeout(() => confetti({ x: 0.5, y: 0.3, count: 160, power: 1.1 }), 260);
}
