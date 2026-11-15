/* Couche « Gala du 23 décembre » du reveal Fret (habillage « noel2026 »), three.js r128.

   Ce module n'est JAMAIS importé statiquement : shared/reveal_fret.js le charge par import() dynamique, et seulement quand
   <html data-skin> vaut « noel2026 » au lancement d'une séquence. Les habillages « nintendo » et « neon » ne le téléchargent
   donc pas (ni shared/geometrie_da_3d.js, ni shared/sublimation_voitures_3d.js) et gardent exactement leur scène.

   Tout ce qui est fait ici s'AJOUTE à la mise en scène du reveal (aucun objet existant n'est supprimé ni remplacé) :
     - hangar / conteneur : carte d'environnement « Salon & Gala » sur la tôle, hémisphère et clé du bolide réchauffées,
       contre-jour d'âtre ambre au ras du sol, nappe de caustiques de Voronoï dorées autour du conteneur (additive, fondue
       vers le bord : le béton et ses marquages restent lisibles) ;
     - ouverture : salve d'éclats de Voronoï relaxés (Lloyd) devant le rideau, en UN InstancedMesh, pilotée par l'instant
       que lui donne le reveal (D.ouvre de chronologie.js) — aucune horloge propre ;
     - bolide : vernis multicouche, paillettes, Fresnel doré (sublimerBolideNoel2026), SANS le kit lumineux du socle (voir
       sublimer()) ; en mode Fret, une lueur sous-caisse à la couleur de la rareté monte une fois le bolide posé ;
     - trailer : au passage dans l'univers du bolide (basculer()), tout ce qui appartient au hangar s'éteint ; seul le vernis
       du bolide reste (l'univers manga le remplace lui-même par son cel-shading) ;
     - MODE DRAME : ni vernis ni éclats (une épave reste une épave, le scellé ne vole pas en éclats) ; la féerie du hangar
       s'éteint avec le pétard mouillé.

   Budget : une lumière ponctuelle sans ombre, trois appels de dessin au plus (nappe, éclats, lueur), aucune allocation par
   image (maj() ne prend que des nombres), aucun Math.random (graine dérivée du code du bolide). */
import { creerShaderVoronoiRainbow, creerEclatsLloyd } from './geometrie_da_3d.js';
import { envNoel2026, sublimerBolideNoel2026, libererSublimation } from './sublimation_voitures_3d.js';

const borne = (x) => Math.max(0, Math.min(1, x));
const graineDe = (txt) => { let a = 2166136261; for (const c of String(txt)) a = Math.imul(a ^ c.charCodeAt(0), 16777619) >>> 0; return a >>> 0; };

/**
 * Monte la couche Gala dans la scène du reveal.
 * opts : scene, trailer, drame, code (du bolide : graine des éclats), couleur (rareté, style CSS ou hex), D (chronologie du
 *        reveal : ouvre, pose), cotes du conteneur { L, P, H, dalle, hO, xO }.
 */
export function creerGalaReveal(THREE, renderer, { scene, trailer = false, drame = false, code = '', couleur = '#efb034', D, L = 9.54, P = 4.4, H = 4.16, dalle = 0.3, hO = 3, xO = 4.77 }) {
  const env = envNoel2026(THREE, renderer);
  const groupe = new THREE.Group(); groupe.name = 'gala_noel2026'; scene.add(groupe);
  const jetables = [];
  const garde = (x) => { jetables.push(x); return x; };

  /* --- 1. sol : nappe de caustiques dorées autour du conteneur. Le shader du socle est repris tel quel, à deux réglages
     près faits sur CETTE instance : ruban des voies repoussé hors du disque, et bord franc remplacé par un fondu radial
     (sans lui, la nappe s'arrêterait net sur le béton). Mélange additif sur fond noir : seules les crêtes d'or s'ajoutent. */
  const OP_NAPPE = 0.34;
  const matNappe = garde(creerShaderVoronoiRainbow(THREE, { fond: 0x000000, or: 0xffc661, echelle: 15, ruban: [2, 3], intensite: 1, opacite: OP_NAPPE }));
  matNappe.fragmentShader = matNappe.fragmentShader.replace('float bord = 1.0 - smoothstep(0.985, 1.0, r);', 'float bord = pow(1.0 - smoothstep(0.18, 1.0, r), 1.5);');
  matNappe.blending = THREE.AdditiveBlending; matNappe.fog = false;
  const nappe = new THREE.Mesh(garde(new THREE.CircleGeometry(16, 48)), matNappe);
  nappe.rotation.x = -Math.PI / 2; nappe.position.set(3.0, 0.016, 0.4); nappe.renderOrder = -1; nappe.name = 'nappe-caustiques';   // sous les ombres de contact et les marquages
  groupe.add(nappe);

  /* --- 2. contre-jour d'âtre : ambre, bas, derrière le conteneur (réchauffe l'arête de la tôle et le bas de caisse) */
  const F_ATRE = 0.85;
  const atre = new THREE.PointLight(0xff9a45, F_ATRE, 34, 1.6); atre.position.set(-7.5, 1.4, -6.5); atre.name = 'atre-gala'; groupe.add(atre);

  /* --- 3. salve d'éclats à l'ouverture : plaque de verre doré devant le rideau (normale vers la sortie), qui vole en éclats */
  const DUREE_ECLATS = 1.25;
  const matEclats = garde(new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.9, roughness: 0.2, envMap: env, envMapIntensity: 1.5,
    emissive: new THREE.Color(0xd98a10), emissiveIntensity: 0.7, transparent: true, opacity: 0.92, side: THREE.DoubleSide, depthWrite: false }));
  let eclats = null, tEclats = -1, eclatsFinis = false;
  if (!drame) {
    eclats = creerEclatsLloyd(THREE, { n: 44, rayon: Math.min(1.35, hO * 0.42), impact: [0.1, -0.15], concentration: 0.7, lloyd: 1, epaisseur: 0.035, graine: graineDe('eclats|' + code),
      materiau: matEclats, couleurs: [0xffdc7a, 0xe0921a], portee: 3.6 });
    eclats.mesh.rotation.y = Math.PI / 2; eclats.mesh.position.set(xO + 0.16, dalle + hO * 0.6, 0); eclats.mesh.visible = false; eclats.mesh.name = 'eclats-lloyd';
    groupe.add(eclats.mesh);
  }

  /* --- 4. lueur sous-caisse à la couleur de la rareté (mode Fret, bolide posé). Remplace le halo du kit du socle, qui est
     attaché au groupe du bolide et ne suit ni la dalle du conteneur, ni le saut du seuil, ni le miroir du trailer. */
  let lueur = null, matLueur = null;
  if (!trailer && !drame) {
    matLueur = garde(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      uniforms: { uCouleur: { value: new THREE.Color(couleur) }, uForce: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'precision highp float; varying vec2 vUv; uniform vec3 uCouleur; uniform float uForce; void main(){ vec2 p = vUv * 2.0 - 1.0; float a = pow(max(0.0, 1.0 - length(p)), 1.3) * uForce; gl_FragColor = vec4(uCouleur * a, 1.0); }',
    }));
    lueur = new THREE.Mesh(garde(new THREE.PlaneGeometry(2, 2)), matLueur);
    lueur.rotation.x = -Math.PI / 2; lueur.position.y = 0.03; lueur.renderOrder = 3; lueur.visible = false; lueur.name = 'lueur-sous-caisse';
    groupe.add(lueur);
  }

  const paires = [];                      // [matériau d'origine, clone verni] : les animations des modèles écrivent dans l'original
  const tole = new Set();                 // matériaux du conteneur passés sous la carte « Gala »
  const memo = { cleV: null, cleVCouleur: null };
  /* Le reflet de Fresnel du socle est ADDITIF et constant (0,2) : sur un podium éclairé c'est juste, mais dans les inserts macro du
     conteneur (pénombre) il grisait le dessous de caisse. Son uniforme est donc partagé ici et suit la pénombre du reveal. */
  const F_FRESNEL = 0.2, uFresnel = { value: F_FRESNEL };
  let univers = false;

  return {
    env, groupe,
    /** Hémisphère du hangar : ciel ivoire doré, sol ambre sombre (plus aucune dominante froide ou violette). */
    rechaufferHangar(hemi) { hemi.color.set(0xa89474); hemi.groundColor.set(0x2a1409); },
    /** Clé d'accompagnement du bolide : blanc chaud (rendue au blanc au passage dans l'univers du trailer). */
    rechaufferCle(lum) { if (!lum) return; memo.cleV = lum; memo.cleVCouleur = lum.color.clone(); lum.color.set(0xfff0d6); },
    /** Reflets de la tôle, du rideau, des montants et des rivets : carte « Salon & Gala » (à appeler avant la compilation). */
    refleter(mats, force = 0.42) { for (const m of mats) { if (!m) continue; m.envMap = env; if (force != null) m.envMapIntensity = force; m.needsUpdate = true; tole.add(m); } },
    /**
     * Vernit le bolide. kit: false, volontairement : l'ombre, le halo et les faisceaux du socle sont posés une fois pour
     * toutes dans le repère du groupe ; or ici le bolide roule sur la dalle (30 cm au-dessus du sol), saute le seuil, se
     * cabre, est doublé par un miroir dans certains univers, et le reveal a déjà ses propres phares volumétriques, son ombre
     * et ses ombres de contact par roue. MODE DRAME : rien (l'épave garde ses matériaux, que son contrat 3D repeint).
     */
    sublimer(modele) {
      if (drame || !modele || !modele.groupe) return false;
      sublimerBolideNoel2026(modele.groupe, { THREE, envMap: env, kit: false, paillettes: true });
      const st = modele.groupe.userData.noel2026;
      // le socle règle ses clones pour un podium de studio (intensité 1,45) ; dans la pénombre du hangar, on revient à 1,15
      if (st) for (const [src, clone] of st.clones) {
        if (clone === src) continue;
        if (clone.isMeshPhysicalMaterial && clone.envMapIntensity > 1.15) clone.envMapIntensity = 1.15;
        if (clone.isMeshPhysicalMaterial && clone.onBeforeCompile) { const greffe = clone.onBeforeCompile; clone.onBeforeCompile = (sh, r) => { greffe(sh, r); if (sh.uniforms.uFresnelNoel) sh.uniforms.uFresnelNoel = uFresnel; }; }
        if (src.emissive && clone.emissive) paires.push([src, clone]);
      }
      return true;
    },
    /** Top de l'ouverture (scellé qui cède), à l'instant t de la chronologie du reveal. */
    ouvrir(t) { if (eclats && tEclats < 0) { tEclats = t; eclats.mesh.visible = true; eclats.eclater(0.02); } },
    /** Trailer : le décor appartient désormais à l'univers du bolide. Le Gala du hangar s'éteint (rien n'est retiré de la
        scène : ni recompilation, ni à-coup) ; envMats = liste [matériau, intensité de base] tenue par le reveal. */
    basculer(envMats) {
      univers = true;
      nappe.visible = false; atre.intensity = 0;
      if (memo.cleV) memo.cleV.color.copy(memo.cleVCouleur);
      if (envMats) for (const e of envMats) if (tole.has(e[0])) e[1] = 0;
      for (const m of tole) m.envMapIntensity = 0;
    },
    /**
     * Une image. t, dt : horloge du reveal ; noir : pénombre courante (0..1 : inserts macro, chute de tension) ;
     * xV : abscisse du bolide ; demiL, demiP : demi-longueur et demi-largeur du bolide (lueur sous-caisse).
     */
    maj(t, dt, noir, xV, demiL, demiP) {
      // MODE DRAME : la féerie retombe avec le pétard mouillé
      const vie = drame ? 1 - borne((t - D.ouvre) / 0.6) : 1, jour = (1 - 0.9 * borne(noir)) * vie;
      uFresnel.value = F_FRESNEL * (1 - 0.92 * borne(noir)) * (univers ? 0.6 : 1);
      if (!univers) {
        matNappe.uniforms.uTime.value = t * 0.6;
        matNappe.uniforms.uOpacite.value = OP_NAPPE * jour;
        nappe.visible = jour > 0.004;
        atre.intensity = F_ATRE * jour;
      }
      if (eclats && tEclats >= 0 && !eclatsFinis) {
        const p = (t - tEclats) / DUREE_ECLATS;
        if (p >= 1) { eclatsFinis = true; eclats.mesh.visible = false; } else eclats.eclater(0.02 + 0.98 * p);
      }
      if (lueur) {
        const k = borne((t - D.pose) / 0.9);
        lueur.visible = k > 0;
        if (k > 0) { lueur.position.x = xV; lueur.scale.set(demiL * 1.75, demiP * 3.4, 1); matLueur.uniforms.uForce.value = 0.42 * k * (0.9 + 0.1 * Math.sin(t * 1.7)); }
      }
      // phares, gyrophares, braises… animés par le modèle dans ses matériaux d'origine : les clones vernis suivent
      for (let i = 0; i < paires.length; i++) { const s = paires[i][0], c = paires[i][1]; c.emissive.copy(s.emissive); c.emissiveIntensity = s.emissiveIntensity; c.opacity = s.opacity; }
    },
    /** Fin de séquence : rend au bolide ses matériaux d'origine (avant modele.dispose()) et libère toute la couche. */
    liberer(modele) {
      if (modele && modele.groupe) libererSublimation(modele.groupe);
      paires.length = 0;
      if (eclats) eclats.dispose();
      for (const x of jetables) { try { x.dispose(); } catch (e) { /* rien */ } }
      scene.remove(groupe);
      try { env.dispose(); } catch (e) { /* rien */ }
    },
    /** Repères du banc image par image (pasFixe). */
    etat() { return { univers, eclats: eclats ? { t0: tEclats, finis: eclatsFinis, instances: eclats.triangles, visible: eclats.mesh.visible } : null, nappe: nappe.visible ? matNappe.uniforms.uOpacite.value : 0, atre: atre.intensity, lueur: matLueur ? matLueur.uniforms.uForce.value : null, vernis: paires.length }; },
  };
}
