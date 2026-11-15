/* DA « noel2026 » DU FILM V9 — enrichissement OPT-IN du ruban de piste, du décor extérieur, du conteneur et des portails.

   ACTIVATION : uniquement si l'adresse contient ?da=noel2026 (ou si la page porte <html data-skin="noel2026">).
   Sans ce drapeau, DA_NOEL2026 vaut false : aucun objet n'est créé, aucun module de shared/ n'est chargé en plus, et le
   film rend EXACTEMENT les mêmes images qu'avant (planches de référence et rendu vidéo inchangés).

   Les briques géométriques viennent de shared/geometrie_da_3d.js, importé par le PONT UNIVERSEL (jamais de chemin en dur).

     enrichirPiste(THREE, { geo, voies })      caustiques de Worley dorées + veines d'énergie par voie, posées sur le ruban
     enrichirDecor(THREE, G, { rInt, rExt })   relief extérieur : couronne cristalline de Delaunay au-delà du mur LED
     enrichirFret(THREE, { rayon })            éclats de Lloyd soulevés du tapis par l'atterrissage lourd du conteneur
     enrichirRift(THREE)                       couronne de caustiques + ruban des 5 voies autour du rift, éclats à l'ouverture

   DÉTERMINISME : tout est fonction pure du temps t du film (uniformes « t »), les semis passent par mulberry(graine).
   Aucun Math.random(), aucune horloge murale, aucune lumière ajoutée (le nombre de lumières de l'arène reste constant). */
import { importerShared } from '../src/shared_bridge.js';

export const DA_NOEL2026 = (() => {
  try { return new URLSearchParams(location.search).get('da') === 'noel2026' || document.documentElement.dataset.skin === 'noel2026'; }
  catch { return false; }
})();

const GEO = DA_NOEL2026 ? await importerShared('geometrie_da_3d.js') : null;

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const OR = '#ffd88a';

/* Bruit cellulaire de Worley (même formulation que shared/geometrie_da_3d.js) : F1 et F2, germes qui orbitent avec t. */
const GLSL_WORLEY = `
  vec2 hash22(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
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
 * Caustiques du ruban : un second maillage qui PARTAGE la géométrie du ruban (uv.x = abscisse en cm, uv.y = 0..1 en travers),
 * additif, sans écriture de profondeur. Les crêtes F2 − F1 dessinent un filet d'or qui glisse vers l'aval ; chaque voie
 * porte une veine d'énergie à sa couleur. Masqué au-delà de « revele », comme le ruban.
 */
export function enrichirPiste(THREE, { geo, voies, largeur = 40 }) {
  if (!DA_NOEL2026) return null;
  const groupe = new THREE.Group(); groupe.name = 'piste-da-noel2026';
  const cols = voies.map((c) => new THREE.Color(c));
  const mat = new THREE.ShaderMaterial({
    uniforms: { t: { value: 0 }, revele: { value: 0 }, largeur: { value: largeur }, uOr: { value: new THREE.Color(OR) },
      c0: { value: cols[0] }, c1: { value: cols[1] }, c2: { value: cols[2] }, c3: { value: cols[3] }, c4: { value: cols[4] } },
    vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `precision highp float;
      varying vec2 vU; uniform float t, revele, largeur; uniform vec3 uOr, c0, c1, c2, c3, c4;
      ${GLSL_WORLEY}
      void main(){ if (vU.x > revele) discard;
        vec2 p = vec2(vU.x, vU.y * largeur);                                    /* centimètres : cellules isotropes */
        vec2 w1 = worley(p / 15.0 - vec2(t * 1.1, 0.0), t * 0.9);
        vec2 w2 = worley(p / 8.5 - vec2(t * 1.7, 0.3), t * 0.7 + 3.0);
        float crete = (1.0 - smoothstep(0.0, 0.10, w1.y - w1.x)) * 0.85 + (1.0 - smoothstep(0.0, 0.07, w2.y - w2.x)) * 0.4;
        float v = vU.y * 5.0; float i = floor(min(v, 4.999)); float f = fract(v);
        vec3 c = i < 0.5 ? c0 : (i < 1.5 ? c1 : (i < 2.5 ? c2 : (i < 3.5 ? c3 : c4)));
        float voie = smoothstep(0.0, 0.12, f) * smoothstep(1.0, 0.88, f);        /* rien sur les séparateurs blancs */
        float veine = (1.0 - smoothstep(0.0, 0.22, abs(f - 0.5))) * (0.5 + 0.5 * sin(vU.x * 0.11 - t * 7.0 + i * 1.7));
        float front = smoothstep(revele - 90.0, revele, vU.x);                   /* le front d'allumage embrase les caustiques */
        vec3 col = uOr * crete * (0.34 + 0.9 * front) * voie + c * veine * crete * 0.5 * voie;
        gl_FragColor = vec4(col, 1.0); }`,
    side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const caustiques = new THREE.Mesh(geo, mat); caustiques.frustumCulled = false; caustiques.renderOrder = 2; groupe.add(caustiques);
  return { groupe, maj(t, revele) { mat.uniforms.t.value = t; mat.uniforms.revele.value = revele; } };
}

/**
 * Relief extérieur : couronne cristalline (semis de Poisson + Delaunay) posée sur la dalle, au-delà du mur LED des tribunes.
 * La piste du départ la survole (elle est déjà à plus de 60 cm quand elle franchit le bord intérieur, où le relief est nul).
 * Une nappe de caustiques d'or glisse sur les facettes (uniforme t greffé sur le matériau standard, éclairage conservé).
 */
export function enrichirDecor(THREE, G, { rInt, rExt, relief = 150, envMap = null, graine = 2312 } = {}) {
  if (!DA_NOEL2026) return null;
  const groupe = new THREE.Group(); groupe.name = 'decor-da-noel2026';
  const geo = GEO.triangulerDelaunayPoisson({ THREE, rInt, rExt, pas: (rExt - rInt) / 14, relief, graine,
    couleurs: { creux: 0x0b1528, crete: 0x2a4a7c, givre: 0xbfe9ff, or: 0xefb034 }, tauxOr: 0.1 });
  const u = { tDA: { value: 0 } };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, metalness: 0.35, roughness: 0.42, envMap, envMapIntensity: 0.6 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.tDA = u.tDA;
    sh.vertexShader = 'varying vec3 vPosDA;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvPosDA = position;');
    sh.fragmentShader = 'varying vec3 vPosDA;\nuniform float tDA;\n' + GLSL_WORLEY + '\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      { vec2 wDA = worley(vPosDA.xz / 95.0 + vec2(tDA * 0.05, 0.0), tDA * 0.5);
        float creteDA = 1.0 - smoothstep(0.0, 0.07, wDA.y - wDA.x);
        totalEmissiveRadiance += vec3(1.0, 0.72, 0.30) * creteDA * 0.55 + vColor * 0.55; }`);
  };
  mat.customProgramCacheKey = () => 'decor-da-noel2026';
  const couronne = new THREE.Mesh(geo, mat); couronne.position.y = 0.6; couronne.name = 'couronne-delaunay-v9'; groupe.add(couronne);
  return { groupe, triangles: geo.userData.triangles, maj(t) { u.tDA.value = t; } };
}

/**
 * Éclats de Lloyd du conteneur : une dalle de verre doré à plat sur le tapis, brisée par l'atterrissage lourd.
 * groupe est à ajouter au groupe du conteneur ; maj(tau, yLocal) : tau = secondes depuis la pose (négatif : rien),
 * yLocal = hauteur du tapis dans le repère du groupe (le conteneur rebondit, les éclats partent du tapis).
 */
export function enrichirFret(THREE, { rayon = 22, duree = 0.95, graine = 2317 } = {}) {
  if (!DA_NOEL2026) return null;
  const groupe = new THREE.Group(); groupe.name = 'fret-da-noel2026'; groupe.visible = false;
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.9, roughness: 0.25, transparent: true, opacity: 0.8, side: THREE.DoubleSide,
    emissive: new THREE.Color('#ff9a2a'), emissiveIntensity: 0.3 });
  // beaucoup de petites cellules régulières (2 passes de Lloyd) : une gerbe d'éclats au ras du tapis, qui ne masque pas le conteneur
  const eclats = GEO.creerEclatsLloyd(THREE, { n: 120, rayon, impact: [0, 0], concentration: 0.25, lloyd: 2, epaisseur: 0.3, graine, portee: rayon * 0.85, materiau: mat,
    couleurs: [0xffd98a, 0xd9952a] });
  eclats.mesh.rotation.x = -Math.PI / 2;                                        // plaque à plat : la normale locale +Z devient la verticale
  eclats.mesh.scale.set(1, 1, 0.8);                                            // les éclats glissent vers l'extérieur plus qu'ils ne montent
  groupe.add(eclats.mesh);
  return {
    groupe, cellules: eclats.cellules,
    maj(tau, yLocal) {
      const p = clamp(tau / duree);
      groupe.visible = tau > 0 && p < 1;
      if (!groupe.visible) return;
      groupe.position.y = yLocal + 0.4;
      eclats.eclater(p);
      mat.opacity = 0.8 * Math.min(1, p * 14) * (1 - Math.max(0, p - 0.45) / 0.55);   // naît dans le choc, s'éteint en retombant
    },
  };
}

/**
 * Habillage d'un rift (repère du pivot : rayon 1, plan XY) : couronne de caustiques de Voronoï et ruban des 5 voies autour du
 * cadre hexagonal, et plaque d'éclats de Lloyd qui vole en éclats pendant l'ouverture. maj(t, o) : o = ouverture 0..1 (pure).
 */
export function enrichirRift(THREE, { graine = 2318 } = {}) {
  if (!DA_NOEL2026) return null;
  const groupe = new THREE.Group(); groupe.name = 'rift-da-noel2026';
  const R1 = 1.85;
  const matC = GEO.creerShaderVoronoiRainbow(THREE, { voies: ['#ff3b3b', '#ff9a1a', '#ffe23d', '#35e07a', '#3fa9ff'].map((c) => new THREE.Color(c).getHex()),
    echelle: 8, ruban: [0.76, 0.97], intensite: 1.25, opacite: 0 });
  matC.side = THREE.DoubleSide; matC.fog = false;
  const couronne = new THREE.Mesh(new THREE.RingGeometry(1.17, R1, 72, 1), matC); couronne.renderOrder = 1; groupe.add(couronne);
  const matE = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.9, roughness: 0.2, transparent: true, opacity: 0.92, side: THREE.DoubleSide,
    emissive: new THREE.Color('#ffb648'), emissiveIntensity: 0.7, fog: false });
  const eclats = GEO.creerEclatsLloyd(THREE, { n: 40, rayon: 0.98, impact: [0, 0], concentration: 0.7, lloyd: 1, epaisseur: 0.012, graine, portee: 1.7, materiau: matE });
  eclats.mesh.position.z = 0.03; groupe.add(eclats.mesh);
  return {
    groupe,
    maj(t, o) {
      matC.uniforms.uTime.value = t; matC.uniforms.uOpacite.value = 0.9 * o;
      couronne.rotation.z = -t * 0.35;
      const p = clamp(o);
      eclats.mesh.visible = p > 0.02 && p < 0.995;
      if (eclats.mesh.visible) { eclats.eclater(p); matE.opacity = 0.92 * (1 - Math.max(0, p - 0.6) / 0.4); }
    },
  };
}
