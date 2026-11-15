# Progression — DA `noel2026` « Féerie Mécanique & Gala du 23 Décembre » (11–12 novembre 2026)

Troisième habillage du site, à côté de `nintendo` et `neon` (inchangés). Activé par `<html data-skin="noel2026">`.

## Socle `shared/` (à tenir à jour aussi dans `3_Application/web/shared/`)
- `da_noel2026.css` : jetons, composants et sections par page, tout scopé `:root[data-skin="noel2026"]`.
- `selecteur_da.js` : pilule `#gp-da-switcher` (3 habillages + bouton son), touche K, `?skin=`, synchronisation entre
  onglets, événement `gp:skin-change`. Réglages en tête : `DEFAUT`, `PILULE_ACTIVE`, `BARRES_BASSES`.
- `fx.js` : calque Noël de l'atmosphère (voile nuit d'hiver, constellation Poisson + Delaunay, âtre, braises).
- `geometrie_da_3d.js` : `triangulerDelaunayPoisson`, `creerShaderVoronoiRainbow` (Worley F1 / F2 − F1),
  `creerEclatsLloyd` (un InstancedMesh), `creerOmbreContact`, `creerPlateauNoel2026`, `surChangementSkin`.
- `sublimation_voitures_3d.js` : `envNoel2026`, `sublimerBolideNoel2026` / `restaurerBolideOriginal`,
  `tickNoel2026`, `rugirNoel2026` (vernis, paillettes, Fresnel doré, ombre, halo sous-caisse, phares, cabrage).
- `son_da_noel2026.js` + `sounds/noel2026/` : pack synthétique CC0 (4 boucles, cheminée, 10 bruitages), muet par
  défaut, `window.GP_SON`, événement `gp:son`. Régénérable : `python3 sounds/noel2026/generer_pack_noel2026.py`.

## Scènes 3D (bascule en direct, scènes d'origine intactes en `nintendo` / `neon`)
- `stage3d.js` : podium `noel2026`, `showBolide3D(code, car)`, `rugir()`, état `window.__showroom`. Sert aussi à la TV
  (entracte, cérémonie). `bolides3d.js` : `vue360` en `noel2026`. `concept_cars.js` : INCHANGÉ.
- `showroom/showroom.js` + `.css` : l'onglet Bolides affiche chaque bolide en 3D sur le plateau central, dans les
  3 habillages (nouvelle mise en page de cet onglet, commune aux trois).
- `caisses3d.js`, `arsenal3d.js`, `pantheon3d.js` (+ branchements dans `caisses.js`, `labo.js`, `pantheon.js`).
- `Intro_3D/v9_ring/` : enrichissement OPT-IN (`?da=noel2026`), nouveau `da_noel2026_v9.js`. Sans le drapeau, le film
  rend les mêmes images qu'avant (8 instants comparés par SHA-256 au commit précédent : identiques).

## Reveal « conteneur Fret » et rendu vidéo (15 novembre)
- `shared/reveal_fret.js` (+ nouveau `shared/reveal_fret_noel2026.js`, chargé seulement en `noel2026`) : reflets
  `envNoel2026`, éclairage chaud, caustiques de Voronoï au sol, salve d'éclats de Lloyd à l'ouverture, bolide verni,
  textes en verre nuit et feuille d'or. Les couleurs de rareté et les univers du mode trailer ne sont pas repeints ;
  MODE DRAME et crash inchangés. En `nintendo` / `neon` : 18 instants comparés par SHA-256 au commit précédent
  (B01, modes fret et trailer), tous identiques.
- Clip d'un bolide avec l'habillage : `reveal/?code=B01&moteur=trailer&skin=noel2026&capture=1&enregistrer=1`.
  Les clips existants de `web/videos/cars/` montrent toujours l'ancien rendu : à recapturer sur le PC (GPU).
- `Intro_3D/v9_ring/render_v9.py --da noel2026` : rend l'intro V9 avec l'enrichissement ; les sorties portent le
  suffixe `_noel2026` (les références ne sont pas écrasées). Lanceur PC : `Intro_3D\LANCER_TRAILER_V9_NOEL2026.bat`.
  Aucun rendu vidéo n'a pu être fait dans le cloud (pas de GPU, pas de mix audio).

## Contrôles
- `node Intro_3D/outils/verifier_da_noel2026.js` (statique) et `… --relais <url> --pin 1234 --jetons <fichier>` :
  14 pages × 3 habillages + contrôles 3D, son, bascule en direct. Absences tolérées, listées en tête du script et
  identiques avant le chantier : `/api/v2/*` (pas de relais en statique), `photos/*`, `sounds/manifest.json`.
- `node Intro_3D/outils/planche_da_noel2026.js --relais <url> --jetons <fichier>` : planche 7 vues × 3 habillages,
  `docs_claude/PLANCHE_COMPARATIVE_DA_NOEL2026.png`.
- `node Intro_3D/outils/verifier_webgl.js --tolerer-son` : code 2 dans le conteneur cloud, à l'identique sur le commit
  précédent — alerte pilote « GPU stall due to ReadPixels » du rendu logiciel sur les deux aperçus, et 404 de
  `Intro_3D/audio_v6/audio/mix_v6.wav` (mix absent du dépôt par conception). À relancer sur le PC, mix restauré.

## Points ouverts
- Sans choix mémorisé, le site s'ouvre en `noel2026` (avant : `nintendo`) : constante `DEFAUT` du sélecteur.
- La pilule est visible par tous tant que `PILULE_ACTIVE` vaut `true` (ou sans `?noswitch=1` dans le lien).
- Aucune musique commerciale n'a été téléchargée : le pack est entièrement synthétisé (œuvres du domaine public
  arrangées : Leontovytch 1914, Tchaïkovski 1892, Gruber 1818). Mixage non jugé à l'oreille.
- `00_Lab_Vision_2.0\Intro_3D\v9_ring\` ne contient pas encore le code V9 sur le PC : lancer
  `SYNCHRONISER_DEPUIS_GITHUB.bat` après publication (ou recopier `depot_github_2026\Intro_3D\v9_ring\`).
- Non vérifié : GPU réel, téléphone réel, Safari, cérémonie TV complète, rendu vidéo V9 avec le drapeau.
