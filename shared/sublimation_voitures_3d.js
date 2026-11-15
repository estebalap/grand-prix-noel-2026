/* Sublimation NON DESTRUCTIVE des voitures 3D pour l'habillage « noel2026 » (three.js r128).
   Aucun modèle de shared/m3d/, shared/bolides3d.js ou shared/concept_cars.js n'est modifié : on travaille sur le groupe
   déjà construit, et tout est réversible (restaurerBolideOriginal) pour revenir à « nintendo » / « neon » en un clic.

     envNoel2026(THREE, renderer)             carte d'environnement PMREM « Salon & Gala du 23 décembre »
     sublimerBolideNoel2026(groupe, opts)     vernis multicouche + paillettes + reflet de Fresnel doré + kit lumineux
     restaurerBolideOriginal(groupe)          remet les matériaux d'origine et masque le kit
     appliquerSkinVoiture(groupe, skin, opts) l'un ou l'autre selon l'habillage
     tickNoel2026(groupe, t, dt)              vie mécanique : ralenti, roues, cabrage
     rugirNoel2026(groupe)                    déclenche le cabrage (bouton « Faire rugir »)

   Repère attendu : voiture posée sur y = 0, longueur le long de X. L'avant est donné par opts.avant (+1 : vers +X,
   −1 : vers −X ; +1 par défaut). Les dimensions du kit sont déduites de la boîte englobante du groupe. */
import { creerOmbreContact } from './geometrie_da_3d.js';

const memoEnv = new WeakMap();
/** Studio « salon de Noël » : softboxes blanc chaud et or (lignes de caractère nettes), âtre ambre / carmin en bas,
    liseré des 5 voies de la Rainbow Road à l'horizon. Une carte par renderer (mémorisée). */
export function envNoel2026(THREE, renderer) {
  if (memoEnv.has(renderer)) return memoEnv.get(renderer);
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const g = c.getContext('2d');
  const fond = g.createLinearGradient(0, 0, 0, 512);
  fond.addColorStop(0, '#1c2740'); fond.addColorStop(0.42, '#0b1322'); fond.addColorStop(0.62, '#0a0d18'); fond.addColorStop(1, '#170b12');
  g.fillStyle = fond; g.fillRect(0, 0, 1024, 512);
  const barre = (x, y, w, h, col, flou) => { g.shadowColor = col; g.shadowBlur = flou; g.fillStyle = col; g.fillRect(x, y, w, h); };
  // grandes softboxes zénithales : ce sont elles qui dessinent les arêtes de carrosserie
  barre(70, 70, 330, 64, '#fff6e0', 46); barre(590, 62, 360, 72, '#fffaf0', 46); barre(400, 22, 210, 40, '#ffe9b8', 56);
  // bandeaux latéraux or (lumière de guirlande) et contre-jour givre
  barre(0, 188, 150, 12, '#ffd166', 22); barre(470, 196, 130, 10, '#ffd166', 22); barre(860, 184, 164, 12, '#ffd166', 22);
  barre(250, 170, 90, 8, '#bfe9ff', 18); barre(700, 172, 90, 8, '#bfe9ff', 18);
  // horizon : les 5 voies de la piste, en liseré fin
  ['#ff4d6d', '#ff9f43', '#ffd166', '#3ddc97', '#4cc9f0'].forEach((col, i) => barre(0, 262 + i * 5, 1024, 2.5, col, 10));
  // âtre : lueur basse ambre puis carmin (réchauffe le bas de caisse et les jantes)
  const atre = g.createRadialGradient(512, 560, 20, 512, 560, 520);
  atre.addColorStop(0, 'rgba(255,170,72,.95)'); atre.addColorStop(0.35, 'rgba(232,96,28,.5)'); atre.addColorStop(0.7, 'rgba(200,16,46,.2)'); atre.addColorStop(1, 'rgba(200,16,46,0)');
  g.shadowBlur = 0; g.fillStyle = atre; g.fillRect(0, 300, 1024, 212);
  const tex = new THREE.CanvasTexture(c); tex.mapping = THREE.EquirectangularReflectionMapping; tex.encoding = THREE.sRGBEncoding;
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromEquirectangular(tex).texture;
  tex.dispose(); pm.dispose();
  memoEnv.set(renderer, env);
  return env;
}

/* Carte de normales « paillettes » : petits pavés de normales légèrement basculées (micro-flocons métallisés du vernis). */
let memoPaillettes = null;
function texturePaillettes(THREE) {
  if (memoPaillettes) return memoPaillettes;
  const n = 128, c = document.createElement('canvas'); c.width = c.height = n;
  const x = c.getContext('2d'), img = x.createImageData(n, n);
  let a = 20261223;
  const alea = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (let i = 0; i < n * n; i++) {
    const nx = (alea() - 0.5) * 0.9, ny = (alea() - 0.5) * 0.9, nz = Math.sqrt(Math.max(0.05, 1 - nx * nx - ny * ny));
    img.data[i * 4] = (nx * 0.5 + 0.5) * 255; img.data[i * 4 + 1] = (ny * 0.5 + 0.5) * 255; img.data[i * 4 + 2] = (nz * 0.5 + 0.5) * 255; img.data[i * 4 + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(14, 14);
  memoPaillettes = t;
  return t;
}

/* Reflet de Fresnel chaud (doré / nacré) aux angles rasants, greffé sur le shader standard sans le remplacer. */
function grefferFresnel(mat, force) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uFresnelNoel = { value: force };
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', 'uniform float uFresnelNoel;\nvoid main() {')
      .replace('#include <tonemapping_fragment>', `{
        float fr = pow(1.0 - clamp(abs(dot(normalize(vViewPosition), normal)), 0.0, 1.0), 4.0);
        gl_FragColor.rgb += mix(vec3(1.0, 0.80, 0.42), vec3(1.0, 0.94, 0.86), fr) * fr * uFresnelNoel;
      }
      #include <tonemapping_fragment>`);
  };
  mat.customProgramCacheKey = () => 'fresnel-noel2026-' + force;
}

const estCarrosserie = (m, mesh) => m && (m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) && !m.transparent && !(m.opacity < 1)
  && m.roughness < 0.62 && !/pneu|jante|vitre|verre|phare|feu|ombre|sol/i.test(mesh.name || '') && !(m.emissiveIntensity > 0.6 && m.emissive && m.emissive.getHex() !== 0);

/**
 * Applique l'habillage « noel2026 » à une voiture déjà construite. Réversible et idempotent.
 * opts : THREE, renderer (pour la carte d'environnement) ou envMap, couleur (halo sous-caisse : couleur d'écurie ou de
 *        rareté, hex), avant (+1 / −1), kit (true : ombre, halo, phares, feux), paillettes (true), roues (tableau
 *        d'Object3D à faire tourner autour de leur axe Z local ; par défaut : détection des pneus nommés « pneu »).
 */
export function sublimerBolideNoel2026(groupe, { THREE = window.THREE, renderer = null, envMap = null, couleur = 0xefb034, avant = 1, kit = true, paillettes = true, roues = null } = {}) {
  if (!groupe || !THREE) return groupe;
  const etat = groupe.userData.noel2026 || (groupe.userData.noel2026 = { clones: new Map(), actif: false, rugi: -10, base: null, roues: null, kit: null, phares: [] });
  const env = envMap || (renderer ? envNoel2026(THREE, renderer) : null);
  // 1. matériaux : l'original est rangé dans mesh.userData.matOriginal, un clone verni prend sa place
  const vernir = (src, mesh) => {
    if (etat.clones.has(src)) return etat.clones.get(src);
    let m;
    if (estCarrosserie(src, mesh)) {
      m = new THREE.MeshPhysicalMaterial();
      THREE.MeshStandardMaterial.prototype.copy.call(m, src);               // reprend couleur, cartes, métal, rugosité…
      m.defines = { STANDARD: '', PHYSICAL: '' };
      if (src.isMeshPhysicalMaterial) { m.clearcoatMap = src.clearcoatMap; m.clearcoatRoughnessMap = src.clearcoatRoughnessMap; m.reflectivity = src.reflectivity; }
      m.clearcoat = 1.0; m.clearcoatRoughness = 0.035;
      if (paillettes) { m.clearcoatNormalMap = texturePaillettes(THREE); m.clearcoatNormalScale = new THREE.Vector2(0.11, 0.11); }
      m.roughness = Math.min(src.roughness, 0.42);
      m.envMapIntensity = 1.45;
      grefferFresnel(m, 0.2);
    } else if (src && (src.isMeshStandardMaterial || src.isMeshPhysicalMaterial)) {
      m = src.clone();                                                       // jantes, vitres, détails : seulement le nouveau studio
      m.envMapIntensity = Math.max(src.envMapIntensity || 1, 1.15);
    } else return src;                                                       // matériaux de base (lueurs, autocollants) : inchangés
    if (env) m.envMap = env;
    m.needsUpdate = true;
    etat.clones.set(src, m);
    return m;
  };
  groupe.traverse((o) => {
    if (!o.isMesh || (o.parent && o.parent.name === 'kit_noel2026') || o.name === 'ombre-contact') return;
    if (o.userData.matOriginal === undefined) o.userData.matOriginal = o.material;
    const src = o.userData.matOriginal;
    o.material = Array.isArray(src) ? src.map((s) => vernir(s, o)) : vernir(src, o);
  });
  // 2. kit lumineux, construit une fois puis simplement affiché / masqué
  if (kit && !etat.kit) etat.kit = construireKit(THREE, groupe, etat, couleur, avant);
  if (etat.kit) { etat.kit.visible = true; if (etat.halo) etat.halo.material.color.set(couleur); }
  // 3. roues : groupes « tourne » des roues de bolides3d (parents des maillages nommés « pneu »), ou liste fournie
  if (!etat.roues) {
    etat.roues = roues ? roues.slice() : [];
    if (!roues) groupe.traverse((o) => { if (o.name === 'pneu' && o.parent && !etat.roues.includes(o.parent)) etat.roues.push(o.parent); });
  }
  etat.actif = true;
  return groupe;
}

function construireKit(THREE, groupe, etat, couleur, avant) {
  const kit = new THREE.Group(); kit.name = 'kit_noel2026';
  // boîte englobante dans le repère LOCAL du groupe (indépendante de l'échelle et de la position que la scène lui donne)
  groupe.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(groupe.matrixWorld).invert(), boite = new THREE.Box3(), bm = new THREE.Box3(), rel = new THREE.Matrix4();
  groupe.traverse((o) => {
    if (!o.isMesh || !o.geometry || !o.visible) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    rel.multiplyMatrices(inv, o.matrixWorld); bm.copy(o.geometry.boundingBox).applyMatrix4(rel); boite.union(bm);
  });
  const t = boite.getSize(new THREE.Vector3()), c = boite.getCenter(new THREE.Vector3());
  const L = Math.max(t.x, 1e-3), l = Math.max(t.z, 1e-3), H = Math.max(t.y, 1e-3);
  // le sol est y = 0 du groupe quand les pneus s'y écrasent à peine (cas normal) ; sinon le bas de la boîte
  const sol = Math.abs(boite.min.y) < H * 0.08 ? 0 : boite.min.y;
  // ombre de contact analytique
  const ombre = creerOmbreContact(THREE, { rx: L * 0.62, rz: l * 0.78, opacite: 0.6 });
  ombre.position.set(c.x, sol + H * 0.014, c.z); kit.add(ombre); etat.ombre = ombre;
  // halo sous-caisse (« underglow ») à la couleur de l'écurie ou de la rareté
  const matHalo = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    uniforms: { color: { value: new THREE.Color(couleur) }, uForce: { value: 0.85 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'precision highp float; varying vec2 vUv; uniform vec3 color; uniform float uForce; void main(){ vec2 p = vUv * 2.0 - 1.0; float r = length(p); float a = pow(max(0.0, 1.0 - r), 1.6); gl_FragColor = vec4(color * a * uForce, a * uForce); }',
  });
  matHalo.color = matHalo.uniforms.color.value;                               // même interface qu'un matériau classique : halo.material.color.set(…)
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), matHalo);
  halo.rotation.x = -Math.PI / 2; halo.scale.set(L * 0.78, l * 1.05, 1); halo.position.set(c.x, sol + H * 0.018, c.z); halo.renderOrder = 3; halo.name = 'underglow';
  kit.add(halo); etat.halo = halo;
  // faisceaux de phares volumétriques doux (cônes additifs à fondu) et lueur rubis à l'arrière
  const matFaisceau = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
    uniforms: { uForce: { value: 0.42 }, uCouleur: { value: new THREE.Color(0xfff0c8) } },
    vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'precision highp float; varying vec2 vUv; varying vec3 vN; varying vec3 vV; uniform float uForce; uniform vec3 uCouleur; void main(){ float bord = pow(abs(dot(normalize(vN), normalize(vV))), 1.5); float a = (0.1 + 0.9 * pow(vUv.y, 1.5)) * smoothstep(0.0, 0.22, vUv.y) * bord * uForce; gl_FragColor = vec4(uCouleur * a, a); }',
  });
  etat.matFaisceau = matFaisceau;
  const lf = L * 0.9, xNez = c.x + avant * L * 0.47, yPh = sol + H * 0.42;
  for (const s of [-1, 1]) {
    // cône ouvert : sommet (UV y = 1) au phare, base élargie vers l'avant et légèrement vers le sol
    const cone = new THREE.Mesh(new THREE.ConeGeometry(l * 0.26, lf, 20, 1, true), matFaisceau);
    cone.rotation.z = avant * Math.PI / 2 + avant * 0.06; cone.position.set(xNez + avant * lf * 0.5, yPh - lf * 0.03, c.z + s * l * 0.3); cone.renderOrder = 4; cone.name = 'faisceau-phare';
    kit.add(cone);
  }
  const matFeu = matHalo.clone(); matFeu.uniforms.color.value = new THREE.Color(0xff1f3d); matFeu.uniforms.uForce.value = 0.7; matFeu.color = matFeu.uniforms.color.value;
  const feu = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), matFeu);
  feu.rotation.x = -Math.PI / 2; feu.scale.set(L * 0.2, l * 0.7, 1); feu.position.set(c.x - avant * L * 0.56, sol + H * 0.02, c.z); feu.renderOrder = 3; feu.name = 'lueur-rubis';
  kit.add(feu); etat.feu = feu;
  etat.dims = { L, l, H };
  groupe.add(kit);
  return kit;
}

/** Remet la voiture dans son état d'origine (matériaux, pose) et masque le kit. Les clones sont gardés pour un retour instantané. */
export function restaurerBolideOriginal(groupe) {
  if (!groupe) return groupe;
  const etat = groupe.userData.noel2026;
  groupe.traverse((o) => { if (o.isMesh && o.userData.matOriginal !== undefined) o.material = o.userData.matOriginal; });
  if (!etat) return groupe;
  if (etat.kit) etat.kit.visible = false;
  if (etat.base) { groupe.position.y = etat.base.y; groupe.rotation.z = etat.base.rz; etat.base = null; }
  etat.actif = false;
  return groupe;
}

/** Applique ou retire la sublimation selon l'habillage. */
export function appliquerSkinVoiture(groupe, skin, opts = {}) {
  return skin === 'noel2026' ? sublimerBolideNoel2026(groupe, opts) : restaurerBolideOriginal(groupe);
}

/** Déclenche le cabrage (tangage arrière + flash des phares). À appeler depuis « Faire rugir ». */
export function rugirNoel2026(groupe) {
  const etat = groupe && groupe.userData.noel2026;
  if (etat && etat.actif) etat.rugi = etat.horloge || 0;
  return !!(etat && etat.actif);
}

/**
 * Vie mécanique, à appeler à chaque image tant que l'habillage est « noel2026 » (sans effet sinon).
 * t : secondes ; dt : secondes. opts.roues = false : ne pas faire tourner les roues (la scène hôte le fait déjà).
 * opts.avant : sens de la marche (+1 / −1), pour le sens du cabrage et de la rotation des roues.
 */
export function tickNoel2026(groupe, t, dt, { roues = true, avant = 1, vitesseRoues = 2.2 } = {}) {
  const etat = groupe && groupe.userData.noel2026;
  if (!etat || !etat.actif) return;
  etat.horloge = t;
  if (!etat.base) etat.base = { y: groupe.position.y, rz: groupe.rotation.z };
  const H = etat.dims ? etat.dims.H : 1, ech = groupe.scale.y || 1;
  // ralenti moteur : micro-vibration verticale du châssis (deux fréquences proches, jamais périodique à l'œil)
  const ralenti = (Math.sin(t * 41) * 0.6 + Math.sin(t * 57.3) * 0.4) * H * ech * 0.0035;
  // cabrage : ressort amorti du 2e ordre lancé par rugirNoel2026
  const d = t - etat.rugi;
  let cabre = 0, flash = 0;
  if (d >= 0 && d < 1.6) { cabre = Math.exp(-3.6 * d) * Math.sin(Math.min(1, d * 9) * Math.PI * 0.5) * Math.cos(7.5 * Math.max(0, d - 0.11)); flash = Math.exp(-5 * d); }
  groupe.position.y = etat.base.y + ralenti + Math.abs(cabre) * H * ech * 0.05;
  groupe.rotation.z = etat.base.rz + avant * cabre * 0.085;
  if (etat.matFaisceau) etat.matFaisceau.uniforms.uForce.value = 0.42 + 0.08 * Math.sin(t * 2.1) + flash * 0.9;
  if (etat.halo) etat.halo.material.uniforms.uForce.value = 0.8 + 0.12 * Math.sin(t * 1.7) + flash * 0.6;
  if (etat.feu) etat.feu.material.uniforms.uForce.value = 0.62 + flash * 0.5;
  if (etat.ombre) etat.ombre.userData.hauteur(Math.abs(cabre) * 0.35);
  if (roues && etat.roues) { const w = -avant * (vitesseRoues + flash * 14) * dt; for (const r of etat.roues) r.rotation.z += w; }
}

/** Libère les clones de matériaux et le kit (à appeler quand la voiture est détruite). */
export function libererSublimation(groupe) {
  const etat = groupe && groupe.userData.noel2026;
  if (!etat) return;
  restaurerBolideOriginal(groupe);
  for (const [src, m] of etat.clones) if (m !== src && m.dispose) m.dispose();
  if (etat.kit) { etat.kit.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } }); groupe.remove(etat.kit); }
  delete groupe.userData.noel2026;
}
