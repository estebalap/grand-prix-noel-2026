/* Bibliothèque géométrique et shaders 3D de l'habillage « noel2026 » (three.js r128, THREE passé en paramètre).
   Rien ici ne modifie une scène existante : chaque fonction FABRIQUE un objet neuf que la scène hôte ajoute puis rend
   visible ou non selon <html data-skin> (événement « gp:skin-change » de shared/selecteur_da.js).

     triangulerDelaunayPoisson(opts)        couronne à facettes cristallines : semis de Poisson déterministe (Bridson)
                                            triangulé par Delaunay (Bowyer-Watson), BufferGeometry NON indexée
     creerShaderVoronoiRainbow(THREE, opts) ShaderMaterial : bruit cellulaire de Worley (F1, crêtes F2 − F1) animé par
                                            uTime, caustiques d'or, ruban des 5 voies de la Rainbow Road
     creerEclatsLloyd(THREE, opts)          éclats polygonaux : cellules de Voronoï (80 % des germes au point d'impact)
                                            régularisées par relaxation de Lloyd, rendues en UN InstancedMesh
     creerOmbreContact(THREE, opts)         ombre de contact analytique (dégradé radial en shader, aucune shadow map)
     creerPlateauNoel2026(THREE, renderer, opts)   podium complet « Gala du 23 décembre »
     skinCourant(), surChangementSkin(fn)   lecture et suivi de l'habillage

   Déterminisme : tout aléa passe par mulberry(graine). Budget : géométries construites une fois ; par image, seuls des
   uniformes et les matrices d'un InstancedMesh sont mis à jour (objets de travail réutilisés, aucune allocation). */

const TAU = Math.PI * 2;

export function mulberry(graine) {
  let a = graine >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/* ------------------------------------------------------------ habillage courant */
export const skinCourant = () => (typeof document !== 'undefined' && document.documentElement.dataset.skin) || 'nintendo';
/** Appelle fn(skin) tout de suite puis à chaque changement d'habillage ; renvoie la fonction de désabonnement. */
export function surChangementSkin(fn) {
  let dernier = null;
  const appel = () => { const s = skinCourant(); if (s === dernier) return; dernier = s; try { fn(s); } catch (e) { console.error(e); } };
  appel();
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('gp:skin-change', appel);
  let obs = null;                                             // filet de sécurité si data-skin change sans passer par le sélecteur
  if (typeof MutationObserver !== 'undefined') { obs = new MutationObserver(appel); obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-skin'] }); }
  return () => { window.removeEventListener('gp:skin-change', appel); if (obs) obs.disconnect(); };
}

/* ------------------------------------------------------------ semis de Poisson + Delaunay (2D) */
/** Semis de Poisson (Bridson) dans [0, L] × [0, H] ; `garder(x, y)` restreint le domaine ; rayon(x, y) = écart minimal local. */
export function semisPoisson(L, H, rayon, rMin, alea, { max = 900, garder = null, depart = null } = {}) {
  const pas = rMin / Math.SQRT2, nx = Math.ceil(L / pas) + 1, ny = Math.ceil(H / pas) + 1;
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
  const d = depart || [L * 0.5, H * 0.5];
  poser(d[0], d[1]);
  while (actifs.length && pts.length < max) {
    const ia = (alea() * actifs.length) | 0, [px, py] = pts[actifs[ia]], r = rayon(px, py);
    let trouve = false;
    for (let e = 0; e < 20; e++) {
      const a = alea() * TAU, dd = r * (1 + alea()), x = px + Math.cos(a) * dd, y = py + Math.sin(a) * dd;
      if (x < 0 || y < 0 || x >= L || y >= H || (garder && !garder(x, y)) || !libre(x, y)) continue;
      poser(x, y); trouve = true; break;
    }
    if (!trouve) { actifs[ia] = actifs[actifs.length - 1]; actifs.pop(); }
  }
  return pts;
}

/** Triangulation de Delaunay par Bowyer-Watson. pts = [[x, y], …] → [[a, b, c], …] (indices). */
export function delaunay(pts) {
  const n = pts.length;
  if (n < 3) return [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  const d = Math.max(x1 - x0, y1 - y0, 1e-6) * 12, mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  const P = pts.concat([[mx - d, my - d], [mx + d, my - d], [mx, my + d]]);
  const cercle = (a, b, c) => {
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
      if ((px - t.ux) ** 2 + (py - t.uy) ** 2 < t.r2) {
        for (const [u, v] of [[t.a, t.b], [t.b, t.c], [t.c, t.a]]) { const k = u < v ? u * 100000 + v : v * 100000 + u; if (bords.has(k)) bords.set(k, null); else bords.set(k, [u, v]); }
      } else garde.push(t);
    }
    for (const ar of bords.values()) if (ar) garde.push(cercle(ar[0], ar[1], i));
    tris = garde;
  }
  return tris.filter((t) => t.a < n && t.b < n && t.c < n).map((t) => [t.a, t.b, t.c]);
}

/* ------------------------------------------------------------ couronne facettée */
/**
 * Couronne low-poly autour d'un podium : anneau rInt..rExt dans le plan XZ, relief croissant vers l'extérieur.
 * opts : THREE, rInt, rExt, pas (écart moyen entre points), relief (hauteur max), graine,
 *        couleurs { creux, crete, givre, or } (hex), tauxOr (part de facettes dorées),
 *        cuire ([x, y, z] : direction d'une lumière ; l'ombrage par facette est alors écrit dans les couleurs de sommet,
 *        pour un matériau non éclairé qui garde sa teinte quelles que soient les lumières de la scène hôte).
 * Renvoie une BufferGeometry NON indexée (position, normal par facette, color par facette).
 */
export function triangulerDelaunayPoisson({ THREE = window.THREE, rInt = 4.6, rExt = 9, pas = 0.55, relief = 1.1, graine = 2026,
  couleurs = { creux: 0x070d1a, crete: 0x13223d, givre: 0xbfe9ff, or: 0xefb034 }, tauxOr = 0.06, cuire = null } = {}) {
  const alea = mulberry(graine), L = rExt * 2;
  const dansAnneau = (x, y) => { const r = Math.hypot(x - rExt, y - rExt); return r >= rInt && r <= rExt; };
  // mailles serrées contre le podium, larges au loin (densité liée à la distance, pas une grille)
  const rayon = (x, y) => { const u = (Math.hypot(x - rExt, y - rExt) - rInt) / Math.max(1e-6, rExt - rInt); return pas * (0.7 + 1.5 * Math.max(0, u)); };
  const pts = semisPoisson(L, L, rayon, pas * 0.7, alea, { max: 1400, garder: dansAnneau, depart: [rExt + (rInt + rExt) / 2, rExt] });
  // lèvres régulières sur les deux bords : le bord intérieur épouse le podium, le bord extérieur ferme la couronne
  const nI = Math.max(24, Math.round(TAU * rInt / (pas * 0.8))), nE = Math.max(24, Math.round(TAU * rExt / (pas * 2)));
  for (let i = 0; i < nI; i++) { const a = (i / nI) * TAU; pts.push([rExt + Math.cos(a) * rInt, rExt + Math.sin(a) * rInt]); }
  for (let i = 0; i < nE; i++) { const a = (i / nE + 0.5 / nE) * TAU; pts.push([rExt + Math.cos(a) * rExt, rExt + Math.sin(a) * rExt]); }
  const haut = pts.map(([x, y], i) => {
    const r = Math.hypot(x - rExt, y - rExt), u = Math.min(1, Math.max(0, (r - rInt) / (rExt - rInt)));
    if (i >= pts.length - nE - nI && i < pts.length - nE) return 0;            // lèvre intérieure à plat
    const a = Math.atan2(y - rExt, x - rExt);
    const houle = 0.55 + 0.45 * Math.sin(a * 3 + 1.3) * Math.sin(a * 7 + 0.4);
    return relief * (u ** 1.5) * (0.35 + 0.65 * alea()) * (0.6 + 0.4 * houle);
  });
  const tris = delaunay(pts).filter(([a, b, c]) => {
    const gx = (pts[a][0] + pts[b][0] + pts[c][0]) / 3 - rExt, gy = (pts[a][1] + pts[b][1] + pts[c][1]) / 3 - rExt, r = Math.hypot(gx, gy);
    return r > rInt * 0.999 && r < rExt * 1.001;                                // ni le trou central, ni l'enveloppe convexe
  });
  const pos = new Float32Array(tris.length * 9), nor = new Float32Array(tris.length * 9), col = new Float32Array(tris.length * 9);
  // couleurs de sommet lues en linéaire par le moteur : on convertit depuis le sRGB pour garder la vraie teinte nuit
  const lin = (hex) => { const k = new THREE.Color(hex); if (k.convertSRGBToLinear) k.convertSRGBToLinear(); return k; };
  const cCreux = lin(couleurs.creux), cCrete = lin(couleurs.crete), cGivre = lin(couleurs.givre), cOr = lin(couleurs.or), c = new THREE.Color();
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), N = new THREE.Vector3(), E = new THREE.Vector3();
  const Lc = cuire ? new THREE.Vector3(cuire[0], cuire[1], cuire[2]).normalize() : null;
  tris.forEach(([ia, ib, ic], k) => {
    A.set(pts[ia][0] - rExt, haut[ia], pts[ia][1] - rExt); B.set(pts[ib][0] - rExt, haut[ib], pts[ib][1] - rExt); C.set(pts[ic][0] - rExt, haut[ic], pts[ic][1] - rExt);
    N.subVectors(B, A).cross(E.subVectors(C, A));
    if (N.y < 0) { const t = B.clone(); B.copy(C); C.copy(t); N.negate(); }      // faces toujours tournées vers le haut
    N.normalize();
    const h = (A.y + B.y + C.y) / 3 / Math.max(1e-6, relief), tir = alea();
    c.copy(cCreux).lerp(cCrete, Math.min(1, h * 1.6 + 0.12 * N.x));
    if (tir < tauxOr) c.lerp(cOr, 0.5); else if (tir < tauxOr + 0.14) c.lerp(cGivre, 0.05 + 0.12 * h);
    if (Lc) c.multiplyScalar(0.5 + 1.1 * Math.max(0, N.dot(Lc)) ** 2);
    [A, B, C].forEach((v, j) => { const o = k * 9 + j * 3; pos[o] = v.x; pos[o + 1] = v.y; pos[o + 2] = v.z; nor[o] = N.x; nor[o + 1] = N.y; nor[o + 2] = N.z; col[o] = c.r; col[o + 1] = c.g; col[o + 2] = c.b; });
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeBoundingSphere();
  g.userData = { triangles: tris.length, points: pts.length };
  return g;
}

/* ------------------------------------------------------------ shader Voronoï / Worley + ruban Rainbow Road */
const GLSL_WORLEY = `
  vec2 hash22(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
  /* renvoie (F1, F2) : distances au plus proche et au second germe ; les germes orbitent doucement avec t */
  vec2 worley(vec2 p, float t){
    vec2 c = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j)), h = hash22(c + g);
      vec2 o = g + 0.5 + 0.42 * sin(t * (0.6 + h.x) + 6.2831 * h) - f;
      float d = dot(o, o);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
    }
    return sqrt(vec2(d1, d2));
  }`;
/**
 * Matériau du cœur de podium (à poser sur un disque ou un plan dont les UV vont de 0 à 1, centre en 0,5).
 * opts : voies (5 couleurs hex), or, fond, echelle (nombre de cellules sur le diamètre), ruban [r0, r1] (rayons UV 0..1
 *        du ruban des voies), intensite, opacite. Animer : mat.uniforms.uTime.value = t (secondes).
 */
export function creerShaderVoronoiRainbow(THREE, { voies = [0xff4d6d, 0x4cc9f0, 0x3ddc97, 0xffd166, 0xff9f43], or = 0xffd88a, fond = 0x070d1c,
  echelle = 9, ruban = [0.78, 0.96], intensite = 1, opacite = 1 } = {}) {
  const lin = (hex) => { const c = new THREE.Color(hex); if (c.convertSRGBToLinear) c.convertSRGBToLinear(); return c; };
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: {
      uTime: { value: 0 }, uEchelle: { value: echelle }, uIntensite: { value: intensite }, uOpacite: { value: opacite },
      uOr: { value: lin(or) }, uFond: { value: lin(fond) }, uRuban: { value: new THREE.Vector2(ruban[0], ruban[1]) },
      uVoies: { value: voies.slice(0, 5).map(lin) },
    },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      precision highp float;
      varying vec2 vUv;
      uniform float uTime, uEchelle, uIntensite, uOpacite; uniform vec3 uOr, uFond; uniform vec2 uRuban; uniform vec3 uVoies[5];
      ${GLSL_WORLEY}
      void main(){
        vec2 p = vUv * 2.0 - 1.0; float r = length(p);
        if (r > 1.0) discard;
        float a = atan(p.y, p.x);
        /* caustiques : deux nappes de Worley qui glissent en sens inverse ; les crêtes F2 − F1 dessinent le filet d'or */
        vec2 w1 = worley(p * uEchelle * 0.5 + vec2(uTime * 0.05, 0.0), uTime * 0.55);
        vec2 w2 = worley(p * uEchelle * 0.82 - vec2(0.0, uTime * 0.04), uTime * 0.4 + 3.0);
        float crete = (1.0 - smoothstep(0.0, 0.09, w1.y - w1.x)) * 0.9 + (1.0 - smoothstep(0.0, 0.06, w2.y - w2.x)) * 0.45;
        float nappe = pow(1.0 - clamp(w1.x, 0.0, 1.0), 3.0) * 0.35;
        float coeur = 1.0 - smoothstep(0.0, uRuban.x, r);
        vec3 col = uFond + uOr * (crete * (0.35 + 0.65 * coeur) + nappe * coeur) * uIntensite;
        /* ruban des 5 voies : cinq anneaux concentriques dont l'éclat court le long de la piste */
        float u = (r - uRuban.x) / max(1e-4, uRuban.y - uRuban.x);
        if (u > 0.0 && u < 1.0) {
          float v = u * 5.0; int i = int(floor(v)); float f = fract(v);
          vec3 c = uVoies[0];
          if (i == 1) c = uVoies[1]; else if (i == 2) c = uVoies[2]; else if (i == 3) c = uVoies[3]; else if (i == 4) c = uVoies[4];
          float bande = smoothstep(0.0, 0.14, f) * (1.0 - smoothstep(0.86, 1.0, f));
          float course = 0.55 + 0.45 * sin(a * 3.0 - uTime * (1.2 + float(i) * 0.25) + float(i) * 1.7);
          float energie = 1.0 - smoothstep(0.0, 0.12, w2.y - w2.x);
          col = mix(col, c * (0.55 + 0.75 * course) + uOr * energie * 0.35, bande * 0.92);
        }
        float bord = 1.0 - smoothstep(0.985, 1.0, r);
        float alpha = uOpacite * bord * (0.86 + 0.14 * crete);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <encodings_fragment>
      }`,
  });
}

/* ------------------------------------------------------------ éclats : Voronoï + relaxation de Lloyd, un InstancedMesh */
function cellulesVoronoi(pts, rayon) {
  // cellule d'un germe = polygone des centres des cercles circonscrits de ses triangles de Delaunay, triés par angle
  const tris = delaunay(pts), autour = pts.map(() => []);
  for (const [a, b, c] of tris) {
    const [ax, ay] = pts[a], [bx, by] = pts[b], [cx, cy] = pts[c];
    const D = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by)) || 1e-12;
    let ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / D;
    let uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / D;
    const r = Math.hypot(ux, uy);
    if (r > rayon) { ux *= rayon / r; uy *= rayon / r; }                          // cellules de bord rabattues sur le disque
    autour[a].push([ux, uy]); autour[b].push([ux, uy]); autour[c].push([ux, uy]);
  }
  return pts.map(([x, y], i) => autour[i].length < 3 ? null : autour[i].slice().sort((p, q) => Math.atan2(p[1] - y, p[0] - x) - Math.atan2(q[1] - y, q[0] - x)));
}
const centroide = (poly) => { let a = 0, x = 0, y = 0; for (let i = 0; i < poly.length; i++) { const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % poly.length], k = x0 * y1 - x1 * y0; a += k; x += (x0 + x1) * k; y += (y0 + y1) * k; } return Math.abs(a) < 1e-9 ? poly[0] : [x / (3 * a), y / (3 * a)]; };
/**
 * Plaque brisée en éclats, dans le plan XY local (normale +Z), centrée sur l'origine.
 * opts : n (germes), rayon, impact [x, y], concentration (part des germes près de l'impact, 0,8 par défaut),
 *        lloyd (itérations, 1 ou 2), epaisseur, graine, materiau (défaut : verre doré), couleurs (2 hex : cœur, bord).
 * Renvoie { mesh (InstancedMesh d'un prisme triangulaire unité : chaque instance est un triangle d'une cellule, placé
 *           par une matrice affine exacte), cellules, eclater(p) } ; p = 0 : plaque intacte ; p = 1 : éclats dispersés.
 */
export function creerEclatsLloyd(THREE, { n = 46, rayon = 1.6, impact = [0, 0], concentration = 0.8, lloyd = 1, epaisseur = 0.04, graine = 23,
  materiau = null, couleurs = [0xfff3c4, 0xefb034], portee = 3.2 } = {}) {
  const alea = mulberry(graine);
  let pts = [];
  for (let i = 0; i < n; i++) {
    let x, y;
    if (i < n * concentration) { const a = alea() * TAU, d = rayon * 0.5 * alea() ** 2; x = impact[0] + Math.cos(a) * d; y = impact[1] + Math.sin(a) * d; }
    else { const a = alea() * TAU, d = rayon * Math.sqrt(alea()); x = Math.cos(a) * d; y = Math.sin(a) * d; }
    const r = Math.hypot(x, y); if (r > rayon * 0.98) { x *= rayon * 0.98 / r; y *= rayon * 0.98 / r; }
    pts.push([x, y]);
  }
  const ceinture = Array.from({ length: 18 }, (_, i) => [Math.cos(i / 18 * TAU) * rayon * 1.6, Math.sin(i / 18 * TAU) * rayon * 1.6]);   // germes fantômes : ferment les cellules de bord
  let cellules = cellulesVoronoi(pts.concat(ceinture), rayon).slice(0, n);
  for (let it = 0; it < lloyd; it++) {                                            // Lloyd : chaque germe glisse vers le centre de gravité de sa cellule
    pts = pts.map((p, i) => cellules[i] ? centroide(cellules[i]) : p);
    cellules = cellulesVoronoi(pts.concat(ceinture), rayon).slice(0, n);
  }
  const tri = [];                                                                // éventail de triangles par cellule
  cellules.forEach((poly, i) => { if (!poly) return; const g = centroide(poly); for (let k = 0; k < poly.length; k++) tri.push({ cell: i, g, a: g, b: poly[k], c: poly[(k + 1) % poly.length] }); });
  // prisme triangulaire unité : sommets (0,0) (1,0) (0,1), z de −0,5 à 0,5
  const geo = new THREE.BufferGeometry();
  const P = [[0, 0], [1, 0], [0, 1]], v = [], face = (a, b, c) => v.push(...a, ...b, ...c);
  const h = (p, z) => [p[0], p[1], z];
  face(h(P[0], 0.5), h(P[1], 0.5), h(P[2], 0.5)); face(h(P[0], -0.5), h(P[2], -0.5), h(P[1], -0.5));
  for (let i = 0; i < 3; i++) { const a = P[i], b = P[(i + 1) % 3]; face(h(a, -0.5), h(b, -0.5), h(b, 0.5)); face(h(a, -0.5), h(b, 0.5), h(a, 0.5)); }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  geo.computeVertexNormals();
  const mat = materiau || new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.85, roughness: 0.22, transparent: true, opacity: 0.92, side: THREE.DoubleSide });
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, tri.length));
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  const c0 = new THREE.Color(couleurs[0]), c1 = new THREE.Color(couleurs[1]), cc = new THREE.Color();
  // paramètres de vol par cellule (identiques pour tous les triangles d'une même cellule : l'éclat reste d'un seul tenant)
  const vol = cellules.map((poly, i) => {
    const g = poly ? centroide(poly) : pts[i], dx = g[0] - impact[0], dy = g[1] - impact[1], d = Math.hypot(dx, dy) || 1e-3;
    return { g, dir: [dx / d, dy / d], d, vit: (0.55 + 0.45 * alea()) * (1 - 0.45 * Math.min(1, d / rayon)), axe: new THREE.Vector3(alea() - 0.5, alea() - 0.5, alea() - 0.5).normalize(), tours: (alea() - 0.5) * 5, z: (alea() - 0.3) * 1.4 };
  });
  tri.forEach((t, k) => { cc.copy(c0).lerp(c1, Math.min(1, vol[t.cell].d / rayon)); mesh.setColorAt(k, cc); });
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  const M = new THREE.Matrix4(), R = new THREE.Matrix4(), T = new THREE.Matrix4(), Q = new THREE.Quaternion();
  function eclater(p) {
    const e = Math.max(0, Math.min(1, p)), dep = 1 - (1 - e) ** 3;                // départ sec puis ralentissement
    for (let k = 0; k < tri.length; k++) {
      const t = tri[k], w = vol[t.cell], gx = w.g[0], gy = w.g[1];
      // matrice affine exacte du triangle (a, b, c) exprimée autour du centre de gravité de sa cellule
      M.set(t.b[0] - t.a[0], t.c[0] - t.a[0], 0, t.a[0] - gx,
            t.b[1] - t.a[1], t.c[1] - t.a[1], 0, t.a[1] - gy,
            0, 0, epaisseur, 0,
            0, 0, 0, 1);
      Q.setFromAxisAngle(w.axe, w.tours * dep * TAU * 0.5); R.makeRotationFromQuaternion(Q);
      T.makeTranslation(gx + w.dir[0] * portee * w.vit * dep, gy + w.dir[1] * portee * w.vit * dep - 0.6 * dep * dep, w.z * dep * portee * 0.4);
      M.premultiply(R).premultiply(T);
      mesh.setMatrixAt(k, M);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mat.transparent) mat.opacity = 0.92 * (1 - Math.max(0, e - 0.7) / 0.3);
  }
  eclater(0);
  return { mesh, cellules: cellules.filter(Boolean).length, triangles: tri.length, eclater, dispose() { geo.dispose(); if (!materiau) mat.dispose(); } };
}

/* ------------------------------------------------------------ ombre de contact analytique */
/**
 * Plan horizontal à poser sous un châssis (y ≈ 0,01). opts : rx, rz (demi-axes), opacite, douceur (0..1).
 * mesh.userData.hauteur(y) : l'ombre s'élargit et s'efface quand le châssis décolle.
 */
export function creerOmbreContact(THREE, { rx = 2.4, rz = 1.2, opacite = 0.62, douceur = 0.75, couleur = 0x000000 } = {}) {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1,
    uniforms: { uOpacite: { value: opacite }, uDouceur: { value: douceur }, uCouleur: { value: new THREE.Color(couleur) } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `precision highp float; varying vec2 vUv; uniform float uOpacite, uDouceur; uniform vec3 uCouleur;
      void main(){ vec2 p = vUv * 2.0 - 1.0; float r = length(p); float a = 1.0 - smoothstep(1.0 - uDouceur, 1.0, r); a *= a; gl_FragColor = vec4(uCouleur, a * uOpacite); }`,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  m.rotation.x = -Math.PI / 2; m.scale.set(rx, rz, 1); m.renderOrder = 2; m.name = 'ombre-contact';
  m.userData.hauteur = (y) => { const k = Math.max(0, Math.min(1, y)); mat.uniforms.uOpacite.value = opacite * (1 - 0.75 * k); m.scale.set(rx * (1 + 0.5 * k), rz * (1 + 0.5 * k), 1); };
  return m;
}

/* ------------------------------------------------------------ podium « Gala du 23 décembre » */
/**
 * Podium complet : disque à caustiques de Voronoï + ruban des 5 voies, double anneau d'or brossé, couronne facettée de
 * Delaunay, braises et flocons d'or (un InstancedMesh). Groupe posé sur y = 0, à ajouter à la scène hôte.
 * opts : rayon (rayon du disque, dans l'unité de la scène), couronne (largeur de la couronne ; 0 = aucune), relief,
 *        couronneAutonome (true : couronne non éclairée, ombrage cuit — elle ne prend pas la teinte des projecteurs
 *        colorés de la scène hôte),
 *        voies (5 couleurs), particules (nombre ; 0 = aucune), envMap, graine, nom.
 * Renvoie le groupe ; groupe.userData = { maj(t, dt), dispose(), disque, couronne }.
 */
export function creerPlateauNoel2026(THREE, renderer, { rayon = 4.4, couronne = 4.2, relief = 0.9, voies, particules = 70, envMap = null, graine = 2026, nom = 'plateau_noel2026', couronneAutonome = false } = {}) {
  const g = new THREE.Group(); g.name = nom;
  const jetables = [];
  const garde = (x) => { jetables.push(x); return x; };
  // 1. cœur : caustiques d'or et ruban des voies
  const matDisque = garde(creerShaderVoronoiRainbow(THREE, voies ? { voies } : {}));
  const disque = new THREE.Mesh(garde(new THREE.CircleGeometry(rayon, 96)), matDisque);
  disque.rotation.x = -Math.PI / 2; disque.position.y = 0.012; disque.renderOrder = 1; g.add(disque);
  // socle sombre sous le disque (le shader est translucide : il lui faut un fond stable)
  const socle = new THREE.Mesh(garde(new THREE.CylinderGeometry(rayon * 1.02, rayon * 1.06, rayon * 0.05, 96)), garde(new THREE.MeshStandardMaterial({ color: 0x070b16, metalness: 0.6, roughness: 0.45, envMap })));
  socle.position.y = -rayon * 0.025; g.add(socle);
  // 2. double anneau d'or brossé (le brossage : une rugosité anisotrope simulée par une carte de stries circulaires)
  const stries = document.createElement('canvas'); stries.width = 256; stries.height = 8;
  { const x = stries.getContext('2d'), al = mulberry(graine + 1); for (let i = 0; i < 256; i++) { const v = 150 + Math.floor(al() * 90); x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(i, 0, 1, 8); } }
  const texStries = garde(new THREE.CanvasTexture(stries)); texStries.wrapS = texStries.wrapT = THREE.RepeatWrapping; texStries.repeat.set(1, 48);
  const matOr = garde(new THREE.MeshStandardMaterial({ color: 0xe9b040, metalness: 1, roughness: 0.34, roughnessMap: texStries, envMap, envMapIntensity: 1.5 }));
  const anneau = (r, tube) => { const m = new THREE.Mesh(garde(new THREE.TorusGeometry(r, tube, 10, 128)), matOr); m.rotation.x = Math.PI / 2; m.scale.z = 0.45; m.position.y = tube * 0.3; g.add(m); return m; };
  anneau(rayon * 1.035, rayon * 0.022); anneau(rayon * 1.115, rayon * 0.012);
  // 3. couronne facettée (Poisson + Delaunay), teintée nuit / givre / or
  let meshCouronne = null;
  if (couronne > 0) {
    const geo = garde(triangulerDelaunayPoisson({ THREE, rInt: rayon * 1.14, rExt: rayon * 1.14 + couronne, pas: Math.max(0.2, rayon * 0.11), relief, graine, cuire: couronneAutonome ? [0.45, 0.8, 0.4] : null }));
    meshCouronne = new THREE.Mesh(geo, garde(couronneAutonome
      ? new THREE.MeshBasicMaterial({ vertexColors: true })
      : new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, metalness: 0.25, roughness: 0.55, envMap, envMapIntensity: 0.45 })));
    meshCouronne.position.y = -0.01; meshCouronne.name = 'couronne-delaunay'; g.add(meshCouronne);
  }
  // 4. braises et flocons d'or : un seul InstancedMesh, matrices réutilisées
  let nuee = null, grains = [];
  if (particules > 0) {
    const al = mulberry(graine + 7);
    nuee = new THREE.InstancedMesh(garde(new THREE.OctahedronGeometry(1, 0)), garde(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })), particules);
    nuee.frustumCulled = false; nuee.name = 'braises-flocons';
    const cB = new THREE.Color(0xff9a3c), cF = new THREE.Color(0xfff0c0);
    grains = Array.from({ length: particules }, (_, i) => { const flocon = i % 3 === 0; nuee.setColorAt(i, flocon ? cF : cB); return { flocon, a: al() * TAU, r: rayon * (0.25 + 1.25 * Math.sqrt(al())), ph: al(), v: 0.05 + al() * 0.09, t: rayon * (0.006 + al() * 0.008) }; });
    if (nuee.instanceColor) nuee.instanceColor.needsUpdate = true;
    g.add(nuee);
  }
  const O = new THREE.Object3D(), plafond = rayon * 1.1;
  g.userData = {
    disque, couronne: meshCouronne,
    maj(t) {
      matDisque.uniforms.uTime.value = t;
      if (!nuee) return;
      for (let i = 0; i < grains.length; i++) {
        const p = grains[i], k = (p.ph + t * p.v) % 1, y = p.flocon ? plafond * (1 - k) : plafond * k;
        const a = p.a + t * (p.flocon ? 0.08 : 0.16) + Math.sin(t * 0.7 + i) * 0.1;
        const fondu = Math.sin(Math.PI * k);
        O.position.set(Math.cos(a) * p.r, y, Math.sin(a) * p.r);
        O.scale.setScalar(p.t * (0.4 + fondu * (p.flocon ? 0.9 : 1.2)));
        O.rotation.set(t * 0.6 + i, t * 0.4, 0);
        O.updateMatrix(); nuee.setMatrixAt(i, O.matrix);
      }
      nuee.instanceMatrix.needsUpdate = true;
    },
    dispose() { for (const j of jetables) if (j && j.dispose) j.dispose(); },
  };
  g.userData.maj(0);
  return g;
}
