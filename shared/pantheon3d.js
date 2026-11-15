/* Panthéon 3D — trophées du Grand Prix chargés depuis leurs VRAIES STL de montage (10_Pantheon_Trophees/generer_pantheon.py).
   Échelle : 1 unité = 10 mm (comme le reste de l'application). Repère STL (z haut, face avant −y) -> Three (y haut, face avant +z).
   construireTrophee(THREE, t, base, { lod }) -> { group, boite, pieces[], eclatement(k), detail(), dispose() }
   lod : charge les versions allégées (<pièce>.lod.stl, ~25 % des triangles) ; detail() recharge ensuite les vraies STL
   (vitrine). Les STL complètes du Panthéon pèsent 15 Mo / 304 000 triangles, les allégées 4 Mo / 83 000.
   La vue éclatée écarte chaque pièce de son centre selon son rôle (figure vers le haut, plaque vers l'avant…). */
import { chargerSTL, materiauFilament } from './stl.js';

export const BASE_PANTHEON = '../shared/pantheon/';
let MANIFESTE = null;

export async function chargerManifeste(base = BASE_PANTHEON) {
  if (MANIFESTE) return MANIFESTE;
  const r = await fetch(base + 'pantheon.json', { cache: 'no-cache' });
  if (!r.ok) throw new Error('pantheon.json introuvable');
  MANIFESTE = await r.json();
  return MANIFESTE;
}

export function materiauPiece(THREE, p) {
  const g = (p.fil && p.fil.gamme) || '';
  return materiauFilament(THREE, {
    hex: p.fil && p.fil.hex,
    silk: /Silk/i.test(g), bois: /Wood/i.test(g), translucide: /PETG/i.test(g) && /Translucide/i.test(p.fil.nom || ''),
  });
}

const ECLATE = { socle: [0, -0.4, 0], cheville: [0, 0.6, 0], plaque: [0, 0, 1.4], pied: [0, 0.8, 0], support: [0, 0.9, 0],
  anneau: [0, 1, 0], levre: [0, 1.6, 0], anse: [1.6, 0.8, 0], calque: [0, 0, 0.9], medaillon: [0, 1.2, 0], figure: [0, 1.4, 0],
  cerclage: [1.2, 0.6, 0], ornement: [1.0, 1.0, 0.6] };

export async function construireTrophee(THREE, t, base = BASE_PANTHEON, { lisse = true, lod = false } = {}) {
  const group = new THREE.Group();
  group.name = t.id;
  const pieces = [];
  const url = (p, allege) => base + (allege && p.stl_lod ? p.stl_lod : p.stl);
  const geos = await Promise.all(t.pieces.map((p) => chargerSTL(THREE, url(p, lod), { echelle: 0.1, lisse })
    .catch(() => (lod && p.stl_lod ? chargerSTL(THREE, url(p, false), { echelle: 0.1, lisse }) : null)).catch(() => null)));
  let complet = !lod || !t.pieces.some((p) => p.stl_lod);
  const lueur = couleurLueur(t);
  t.pieces.forEach((p, i) => {
    if (!geos[i]) return;
    const mat = materiauPiece(THREE, p);
    // Étoiles lumineuses : le PETG translucide est allumé par la bougie LED du socle. Émissif teinté (couleur de la
    // plaque) : le bloom de la scène fait le halo, sans lumière dynamique ni passe supplémentaire.
    if (lueur && /PETG/i.test((p.fil && p.fil.gamme) || '') && mat.emissive) { mat.emissive = new THREE.Color(lueur); mat.emissiveIntensity = 1.1; mat.color.lerp(new THREE.Color(lueur), 0.35); }
    const m = new THREE.Mesh(geos[i], mat);
    m.castShadow = true; m.receiveShadow = true;
    m.userData.piece = p;
    group.add(m);
    pieces.push(m);
  });
  const boite = new THREE.Box3().setFromObject(group);
  const centre = boite.getCenter(new THREE.Vector3());
  // écartement : direction propre au rôle, renforcée par la position de la pièce par rapport au centre
  for (const m of pieces) {
    const b = new THREE.Box3().setFromObject(m).getCenter(new THREE.Vector3());
    const d = ECLATE[m.userData.piece.role] || [0, 1, 0];
    const lat = new THREE.Vector3(b.x - centre.x, 0, b.z - centre.z);
    const sx = Math.abs(lat.x) > 0.05 ? Math.sign(lat.x) : 1;
    m.userData.eclat = new THREE.Vector3(d[0] * sx, d[1], d[2]).multiplyScalar(2.2);
    // les anneaux montent en escalier (chaque anneau plus haut que le précédent)
    if (m.userData.piece.role === 'anneau') m.userData.eclat.y = 0.6 + (b.y - boite.min.y) * 0.35;
  }
  return {
    group, boite, pieces,
    eclatement(k) { for (const m of pieces) m.position.copy(m.userData.eclat).multiplyScalar(k); },
    /** Remplace les géométries allégées par les vraies STL (une seule fois). */
    async detail() {
      if (complet) return;
      complet = true;
      const g2 = await Promise.all(pieces.map((m) => chargerSTL(THREE, url(m.userData.piece, false), { echelle: 0.1, lisse }).catch(() => null)));
      pieces.forEach((m, i) => { if (g2[i]) m.geometry = g2[i]; });
    },
    dispose() { for (const m of pieces) m.material.dispose(); },   // les géométries restent en cache (partagées)
  };
}

/* Petite carte « néon » pour un trophée : nom + attribution (utilisée par la TV pendant la cérémonie). */
function couleurLueur(t) {
  const fig = t.pieces.find((x) => x.role === 'figure');
  if (!fig || !/Translucide/i.test((fig.fil && fig.fil.nom) || '')) return null;
  const pl = t.pieces.find((x) => x.role === 'plaque');
  return (pl && pl.fil && pl.fil.hex) || '#ffd34d';
}

export function couleurTrophee(t) {
  const l = couleurLueur(t);
  if (l) return l;
  const p = t.pieces.find((x) => x.role === 'figure' || x.role === 'anneau' || x.role === 'medaillon') || t.pieces[0];
  return (p && p.fil && p.fil.hex) || '#ffd34d';
}

/* ============================================================================ HABILLAGE « noel2026 » DU PANTHÉON
   Les teintes de filament des trophées (materiauPiece) ne sont JAMAIS touchées : elles représentent les vraies bobines
   de la P1S. L'habillage n'ajoute que le podium, le sol et la lumière ; tout est masqué dans « nintendo » et « neon ».
   Les briques de la DA sont importées DYNAMIQUEMENT : ce module reste sans dépendance supplémentaire pour ses autres
   utilisateurs (Showroom, films d'Intro_3D). */

const estRoseOuCyan = (c) => { const h = c.getHSL({ h: 0, s: 0, l: 0 }); return h.s > 0.4 && ((h.h > 0.45 && h.h < 0.6) || (h.h > 0.82 && h.h < 0.98)); };

/**
 * Habillage « noel2026 » de la salle d'honneur et de la vitrine. À appeler UNE fois, à la fin de la création de la scène
 * (sol, liserés, lumières, disque et halo de la vitrine déjà posés ; aucun trophée encore chargé).
 * opts : vitrine (groupe de la vitrine : son disque et son halo d'origine sont masqués, un podium creerPlateauNoel2026
 *        prend leur place), plateau (groupe tournant qui porte le trophée : jamais masqué), rayonVitrine (9),
 *        centreSalle [x, z] et rayonSalle : disque de caustiques au centre de la salle, fige (true : désactivé, rendus
 *        ?capture=1 du catalogue et des tutoriels).
 * Renvoie { maj(t, dt, enVitrine), dispose() }.
 */
export function habillerPantheonNoel2026(THREE, renderer, scene, { vitrine = null, plateau = null, rayonVitrine = 9, centreSalle = [0, 14], rayonSalle = 14, fige = false } = {}) {
  // d'origine : liserés arc-en-ciel (dont une bande violette), hémisphère à sol violet, contre-jours rose et cyan
  const origine = scene.children.filter((o) => (o.isMesh && o.geometry && o.geometry.type === 'RingGeometry') || o.isHemisphereLight || (o.isPointLight && estRoseOuCyan(o.color)));
  if (vitrine) for (const o of vitrine.children) if (o.isMesh && o !== plateau) origine.push(o);
  let salleDA = null, vitrineDA = null, podium = null, parterre = null, ombre = null, actif = false, DA = null, env = null, stop = () => {}, libere = false, jetables = [];
  const construire = () => {
    const envN = DA.envNoel2026(THREE, renderer);
    // ---- salle d'honneur : parterre de caustiques au centre, liseré des 5 voies, couronne cristalline au fond
    salleDA = new THREE.Group(); salleDA.name = 'pantheon-noel2026';
    parterre = DA.creerPlateauNoel2026(THREE, renderer, { rayon: rayonSalle, couronne: 0, particules: 60, envMap: envN, graine: 2312, nom: 'parterre-salle' });
    parterre.position.set(centreSalle[0], 0.04, centreSalle[1]); salleDA.add(parterre);
    ['#ff4d6d', '#ff9f43', '#ffd166', '#3ddc97', '#4cc9f0'].forEach((h, i) => {                       // les 5 voies, sans la bande violette
      const geo = new THREE.RingGeometry(50 + i * 0.7, 50.45 + i * 0.7, 128, 1, Math.PI * 0.02, Math.PI * 0.96);
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(h).multiplyScalar(1.6), side: THREE.DoubleSide });
      const r = new THREE.Mesh(geo, mat); r.rotation.x = -Math.PI / 2; r.position.y = 0.02; salleDA.add(r); jetables.push(geo, mat);
    });
    { const geo = new THREE.RingGeometry(53.6, 53.95, 128, 1, Math.PI * 0.02, Math.PI * 0.96), mat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd88a').multiplyScalar(1.9), side: THREE.DoubleSide });
      const r = new THREE.Mesh(geo, mat); r.rotation.x = -Math.PI / 2; r.position.y = 0.02; salleDA.add(r); jetables.push(geo, mat); }
    const geoC = DA.triangulerDelaunayPoisson({ THREE, rInt: 57, rExt: 89, pas: 3.4, relief: 9, graine: 1223, tauxOr: 0.05,
      couleurs: { creux: 0x060b16, crete: 0x13223d, givre: 0xbfe9ff, or: 0x6e4a12 } });
    const matC = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, metalness: 0.12, roughness: 0.78, envMap: envN, envMapIntensity: 0.16 });
    const couronne = new THREE.Mesh(geoC, matC); couronne.position.y = 0.03; couronne.name = 'couronne-delaunay-pantheon'; salleDA.add(couronne); jetables.push(geoC, matC);
    salleDA.add(new THREE.HemisphereLight(0xfff0dc, 0x1a0c0e, 0.38));
    const carmin = new THREE.PointLight(0xff3b4f, 1.15, 120); carmin.position.set(-45, 14, -25); salleDA.add(carmin);
    const orL = new THREE.PointLight(0xffc040, 1.15, 120); orL.position.set(45, 14, -25); salleDA.add(orL);
    scene.add(salleDA);
    // ---- vitrine : podium « Gala du 23 décembre » sous le trophée + ombre de contact
    if (vitrine) {
      vitrineDA = new THREE.Group(); vitrineDA.name = 'vitrine-noel2026';
      podium = DA.creerPlateauNoel2026(THREE, renderer, { rayon: rayonVitrine, couronne: 8, relief: 1.6, particules: 70, envMap: envN, graine: 2026, nom: 'podium-vitrine' });
      vitrineDA.add(podium);
      ombre = DA.creerOmbreContact(THREE, { rx: rayonVitrine * 0.5, rz: rayonVitrine * 0.5, opacite: 0.6 }); ombre.position.y = 0.03; vitrineDA.add(ombre); jetables.push(ombre.geometry, ombre.material);
      vitrine.add(vitrineDA);
    }
  };
  Promise.all([import('./geometrie_da_3d.js'), import('./sublimation_voitures_3d.js'), import('./caisses3d.js')]).then(([geo, sub, caisses]) => {
    if (libere) return;
    DA = { ...geo, envNoel2026: sub.envNoel2026 }; env = caisses.appliquerEnvHabillage;
    stop = DA.surChangementSkin((skin) => {
      actif = skin === 'noel2026' && !fige;
      if (actif && !salleDA) construire();
      if (salleDA) salleDA.visible = actif;
      if (vitrineDA) vitrineDA.visible = actif;
      for (const o of origine) o.visible = !actif;
      env(scene, actif ? 'noel2026' : 'nintendo');
    });
  }).catch((e) => console.error('Habillage « noel2026 » du panthéon indisponible :', e));
  return {
    /** t, dt en secondes ; enVitrine : seul le podium visible est animé. */
    maj(t, dt, enVitrine) {
      if (!actif) return;
      parterre.visible = !enVitrine;                       // le parterre de la salle laisse la place au podium de la vitrine
      if (enVitrine) { if (podium) podium.userData.maj(t); } else parterre.userData.maj(t);
    },
    dispose() {
      libere = true; stop(); actif = false;
      for (const o of origine) o.visible = true;
      if (env) env(scene, 'nintendo');
      if (parterre) parterre.userData.dispose();
      if (podium) podium.userData.dispose();
      for (const j of jetables) j.dispose();
      if (salleDA) scene.remove(salleDA);
      if (vitrineDA && vitrine) vitrine.remove(vitrineDA);
    },
  };
}
