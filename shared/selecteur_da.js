/* Sélecteur universel de Direction Artistique — Grand Prix de Noël.
   Script CLASSIQUE (pas un module) à charger dans <head>, juste après le petit script d'habillage d'origine :
     <script src="../shared/selecteur_da.js"></script>      (ou "shared/selecteur_da.js" depuis la racine)
   Il fonctionne sur n'importe quelle page, sans dépendance, sans ressource externe.

   Trois habillages, tous conservés :
     noel2026  « Noël 2026 »  féerie mécanique et gala du 23 décembre (shared/da_noel2026.css)
     nintendo  « Console »    console de salon (shared/nintendo.css)
     neon      « Néon »       néon Art-Déco d'origine (shared/tokens.css seul)

   Choix de l'habillage, par ordre de priorité : ?skin= dans l'adresse (mémorisé), sinon localStorage "gp.skin",
   sinon DEFAUT. Appliqué tout de suite sur <html data-skin="…"> (avant le premier affichage : aucun flash).
   Pilule flottante en bas à gauche, posée au-dessus des barres basses de la page (onglets du Pocket Pit, bandeau de la
   TV), repliable (état mémorisé dans "gp.skin.pilule", repliée par défaut sur téléphone), masquée si l'adresse contient
   ?capture=1 ou ?noswitch=1 (ou pour tout le site avec PILULE_ACTIVE = false ci-dessous). Touche K (hors champ de saisie) : noel2026 → nintendo → neon → …
   Tous les onglets ouverts se synchronisent en direct (BroadcastChannel "gp_skin_sync" + événement "storage").
   API : window.GP_DA = { skins, lire(), appliquer(id), suivant() } ; événement "gp:skin-change" sur window à chaque
   changement (detail : { skin, origine }) — c'est lui que suivent les scènes 3D, les voitures et l'ambiance sonore.
   Son de l'habillage « noel2026 » : ce script charge lui-même le module shared/son_da_noel2026.js (adresse relative à
   celle de ce script, aucune page à modifier) dès que l'habillage est noel2026, sauf avec ?capture=1. La pilule porte
   alors un bouton 🔇 / 🔊 (muet par défaut, choix mémorisé dans "gp.son.noel2026"), masqué dans les autres habillages. */
(function () {
  'use strict';
  if (window.GP_DA) return;                                   // jamais deux fois sur la même page

  var CLE = 'gp.skin', CLE_PILULE = 'gp.skin.pilule', CANAL = 'gp_skin_sync', DEFAUT = 'noel2026';
  var CLE_SON = 'gp.son.noel2026', SKIN_SON = 'noel2026', MODULE_SON = 'son_da_noel2026.js';
  var ADRESSE_SCRIPT = (document.currentScript && document.currentScript.src) || '';   // à lire pendant l'exécution du script
  var PILULE_ACTIVE = true;        // mettre false pour retirer la pilule de toutes les pages (la touche K et ?skin= restent actifs)
  var BARRES_BASSES = '#tabs, #ticker, #barre';   // barres collées en bas d'écran (onglets du Pocket Pit, bandeau de la TV, barre de commande du reveal) : la pilule se pose au-dessus
  var SKINS = [
    { id: 'noel2026', icone: '🎄', nom: 'Noël 2026', detail: 'Féerie mécanique, gala du 23 décembre' },
    { id: 'nintendo', icone: '🍄', nom: 'Console', detail: 'Console de salon' },
    { id: 'neon', icone: '⚡', nom: 'Néon', detail: 'Néon Art-Déco' },
  ];
  var racine = document.documentElement;
  var valide = function (id) { for (var i = 0; i < SKINS.length; i++) if (SKINS[i].id === id) return true; return false; };
  var stock = {
    lire: function (cle) { try { return localStorage.getItem(cle); } catch (e) { return null; } },
    ecrire: function (cle, v) { try { localStorage.setItem(cle, v); } catch (e) { /* stockage indisponible (navigation privée) */ } },
  };
  var params; try { params = new URLSearchParams(location.search); } catch (e) { params = { get: function () { return null; } }; }
  var masque = !PILULE_ACTIVE || params.get('capture') === '1' || params.get('noswitch') === '1';

  /* ---------------------------------------------------------------- choix initial, appliqué immédiatement */
  var demande = params.get('skin');
  var courant = valide(demande) ? demande : (valide(stock.lire(CLE)) ? stock.lire(CLE) : DEFAUT);
  if (valide(demande)) stock.ecrire(CLE, demande);
  racine.dataset.skin = courant;

  var canal = null;
  try { if ('BroadcastChannel' in window) canal = new BroadcastChannel(CANAL); } catch (e) { canal = null; }

  var pilule = null, annonce = null, minuterieAnnonce = 0;

  /* ---------------------------------------------------------------- son de l'habillage « noel2026 »
     Le module est un <script type="module"> ajouté une seule fois (un navigateur sans modules l'ignore, sans erreur) :
     il tient l'ambiance et les bruitages, reste muet tant que le son n'a pas été activé, et publie window.GP_SON. */
  var boutonSon = null, sonDemande = false;
  function chargerSon() {
    if (sonDemande || params.get('capture') === '1' || courant !== SKIN_SON || !document.head) return;
    var src = ADRESSE_SCRIPT;
    if (!src) { var sc = document.querySelector('script[src*="selecteur_da.js"]'); src = sc ? sc.src : ''; }
    if (!src) return;
    sonDemande = true;
    try {
      var el = document.createElement('script');
      el.type = 'module'; el.src = new URL(MODULE_SON, src).href;
      document.head.appendChild(el);
    } catch (e) { /* adresse illisible : pas de son, le reste du sélecteur fonctionne */ }
  }
  function sonActif() { return window.GP_SON && window.GP_SON.actif ? !!window.GP_SON.actif() : stock.lire(CLE_SON) === '1'; }
  function majSon() {
    if (!boutonSon) return;
    var on = sonActif();
    boutonSon.setAttribute('aria-pressed', on ? 'true' : 'false');
    boutonSon.textContent = on ? '🔊' : '🔇';
    boutonSon.title = on ? 'Son activé (ambiance et bruitages de Noël) — cliquer pour couper' : 'Son coupé — cliquer pour activer l\'ambiance et les bruitages de Noël';
  }
  window.addEventListener('gp:son-etat', majSon);

  function majPilule() {
    if (!pilule) return;
    var boutons = pilule.querySelectorAll('button[data-skin-choix]');
    for (var i = 0; i < boutons.length; i++) {
      var actif = boutons[i].getAttribute('data-skin-choix') === courant;
      boutons[i].classList.toggle('actif', actif);
      boutons[i].setAttribute('aria-pressed', actif ? 'true' : 'false');
    }
    pilule.setAttribute('data-skin-actif', courant);
    majSon();
  }
  function annoncer() {
    if (!annonce) return;
    for (var i = 0; i < SKINS.length; i++) if (SKINS[i].id === courant) annonce.textContent = SKINS[i].icone + ' ' + SKINS[i].nom;
    annonce.classList.add('visible');
    clearTimeout(minuterieAnnonce);
    minuterieAnnonce = setTimeout(function () { annonce.classList.remove('visible'); }, 1400);
  }

  /* origine : 'local' (clic, touche K, API) → mémorise + diffuse ; 'distant' (autre onglet) → applique seulement */
  function appliquer(id, origine) {
    if (!valide(id)) return courant;
    var change = id !== courant || racine.dataset.skin !== id;
    courant = id;
    if (racine.dataset.skin !== id) racine.dataset.skin = id;
    if (origine !== 'distant') {
      stock.ecrire(CLE, id);
      if (canal) { try { canal.postMessage({ skin: id }); } catch (e) { /* canal fermé */ } }
    }
    majPilule();
    chargerSon();
    if (change) {
      if (origine !== 'silencieux') annoncer();
      /* « gp:skin-change » : les scènes 3D, les voitures et l'ambiance sonore s'y abonnent pour basculer en direct
         (« gp:skin » est l'ancien nom du même événement, conservé) */
      try {
        window.dispatchEvent(new CustomEvent('gp:skin-change', { detail: { skin: id, origine: origine || 'local' } }));
        window.dispatchEvent(new CustomEvent('gp:skin', { detail: { skin: id, origine: origine || 'local' } }));
      } catch (e) { /* très vieux navigateur */ }
    }
    return courant;
  }
  function suivant() {
    var i = 0; for (var k = 0; k < SKINS.length; k++) if (SKINS[k].id === courant) i = k;
    return appliquer(SKINS[(i + 1) % SKINS.length].id, 'local');
  }

  /* ---------------------------------------------------------------- synchronisation entre onglets */
  if (canal) canal.onmessage = function (ev) { if (ev && ev.data && valide(ev.data.skin)) appliquer(ev.data.skin, 'distant'); };
  window.addEventListener('storage', function (ev) { if (ev.key === CLE && valide(ev.newValue)) appliquer(ev.newValue, 'distant'); });
  /* un autre script de la page a changé data-skin (ancien raccourci de la TV, console…) : on suit et on diffuse */
  if ('MutationObserver' in window) {
    new MutationObserver(function () {
      var v = racine.dataset.skin;
      if (v === courant) return;
      if (valide(v)) appliquer(v, 'local'); else racine.dataset.skin = courant;
    }).observe(racine, { attributes: true, attributeFilter: ['data-skin'] });
  }

  /* ---------------------------------------------------------------- touche K
     Capture sur window + arrêt de la propagation : l'ancien raccourci K de tv.js (bascule à deux habillages) ne
     s'exécute plus en double ; c'est ce sélecteur qui fait tourner les trois. */
  window.addEventListener('keydown', function (ev) {
    if (ev.defaultPrevented || ev.ctrlKey || ev.metaKey || ev.altKey || ev.repeat) return;
    if ((ev.key || '').toLowerCase() !== 'k') return;
    var c = ev.target, nom = c && c.tagName ? c.tagName.toUpperCase() : '';
    if (nom === 'INPUT' || nom === 'TEXTAREA' || nom === 'SELECT' || (c && c.isContentEditable)) return;
    ev.stopImmediatePropagation();
    suivant();
  }, true);

  /* ---------------------------------------------------------------- pilule flottante */
  var CSS = [
    '#gp-da-switcher{position:fixed;left:max(10px,env(safe-area-inset-left));bottom:max(10px,env(safe-area-inset-bottom));z-index:9999;display:flex;align-items:center;gap:4px;padding:4px;',
    'border-radius:999px;background:rgba(6,10,22,.86);border:1px solid rgba(255,228,158,.42);box-shadow:0 8px 24px rgba(0,0,0,.5),inset 0 1px 0 rgba(255,255,255,.12);',
    'font:700 12px/1 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#f4efe2;letter-spacing:.02em;-webkit-user-select:none;user-select:none;opacity:.62;transition:opacity .25s}',
    '#gp-da-switcher:hover,#gp-da-switcher:focus-within{opacity:1}',
    '#gp-da-switcher button{all:unset;box-sizing:border-box;cursor:pointer;display:inline-flex;align-items:center;gap:5px;height:28px;padding:0 10px;border-radius:999px;white-space:nowrap;',
    'font:inherit;color:inherit;transition:transform .4s cubic-bezier(.22,1,.36,1),background .2s,color .2s}',
    '#gp-da-switcher button:hover{background:rgba(255,255,255,.12)}',
    '#gp-da-switcher button:active{transform:scale(.92);transition-duration:.06s}',
    '#gp-da-switcher button:focus-visible{outline:2px solid #ffe596;outline-offset:1px}',
    '#gp-da-switcher button.actif{background:linear-gradient(180deg,#fff6d2,#efb034);color:#2a1500}',
    '#gp-da-switcher[data-skin-actif="nintendo"] button.actif{background:linear-gradient(180deg,#fff,#ffd400);color:#1a1200}',
    '#gp-da-switcher[data-skin-actif="neon"] button.actif{background:linear-gradient(180deg,#bff3ff,#4cc9f0);color:#04202e}',
    '#gp-da-switcher .gp-da-poignee{padding:0 9px;font-size:13px}',
    '#gp-da-switcher .gp-da-choix{display:flex;gap:2px}',
    '#gp-da-switcher.replie .gp-da-choix{display:none}',
    '#gp-da-switcher .gp-da-touche{font:600 10px/1 ui-monospace,Consolas,monospace;opacity:.6;padding:0 8px 0 4px}',
    '#gp-da-switcher.replie .gp-da-touche{display:none}',
    '#gp-da-switcher .gp-da-son{padding:0 8px;font-size:14px}',
    '#gp-da-switcher .gp-da-son[aria-pressed="true"]{background:rgba(255,229,150,.2)}',
    '#gp-da-switcher:not([data-skin-actif="noel2026"]) .gp-da-son{display:none}',
    '#gp-da-annonce{position:fixed;left:50%;bottom:max(64px,calc(env(safe-area-inset-bottom) + 64px));z-index:9999;transform:translate(-50%,12px);opacity:0;pointer-events:none;',
    'padding:9px 18px;border-radius:999px;background:rgba(6,10,22,.92);border:1px solid rgba(255,228,158,.5);color:#fff6dc;font:700 14px/1 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;',
    'box-shadow:0 10px 30px rgba(0,0,0,.5);transition:opacity .25s,transform .45s cubic-bezier(.22,1,.36,1)}',
    '#gp-da-annonce.visible{opacity:1;transform:translate(-50%,0)}',
    '@media (max-width:520px){#gp-da-switcher button{padding:0 8px}#gp-da-switcher .gp-da-nom{display:none}#gp-da-switcher .gp-da-touche{display:none}}',
    '@media print{#gp-da-switcher,#gp-da-annonce{display:none!important}}',
  ].join('');

  function construire() {
    if (masque || pilule || !document.body) return;
    var style = document.createElement('style');
    style.id = 'gp-da-style'; style.textContent = CSS;
    document.head.appendChild(style);

    pilule = document.createElement('div');
    pilule.id = 'gp-da-switcher';
    pilule.setAttribute('role', 'group');
    pilule.setAttribute('aria-label', 'Habillage du site');

    var poignee = document.createElement('button');
    poignee.type = 'button'; poignee.className = 'gp-da-poignee';
    poignee.setAttribute('data-skin-poignee', '');
    poignee.title = 'Habillage (touche K) — cliquer pour replier ou déplier';
    poignee.textContent = '🎨 DA';
    pilule.appendChild(poignee);

    var choix = document.createElement('div');
    choix.className = 'gp-da-choix';
    SKINS.forEach(function (s) {
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('data-skin-choix', s.id);
      b.title = s.detail;
      var ic = document.createElement('span'); ic.textContent = s.icone; ic.setAttribute('aria-hidden', 'true');
      var nm = document.createElement('span'); nm.className = 'gp-da-nom'; nm.textContent = s.nom;
      b.appendChild(ic); b.appendChild(nm);
      b.setAttribute('aria-label', 'Habillage ' + s.nom);
      b.addEventListener('click', function (ev) { ev.stopPropagation(); appliquer(s.id, 'local'); });
      choix.appendChild(b);
    });
    pilule.appendChild(choix);

    /* bouton son : seulement dans l'habillage « noel2026 » (masqué ailleurs par la feuille de style ci-dessus) */
    boutonSon = document.createElement('button');
    boutonSon.type = 'button'; boutonSon.className = 'gp-da-son';
    boutonSon.setAttribute('data-son-bascule', '');
    boutonSon.setAttribute('aria-label', 'Son d\'ambiance de Noël');
    boutonSon.addEventListener('click', function (ev) {
      ev.stopPropagation();
      var on = !sonActif();
      if (window.GP_SON && window.GP_SON.activer) window.GP_SON.activer(on);
      else { stock.ecrire(CLE_SON, on ? '1' : '0'); chargerSon(); }   // module pas encore arrivé : il lira ce choix en démarrant
      majSon();
    });
    pilule.appendChild(boutonSon);

    var touche = document.createElement('span');
    touche.className = 'gp-da-touche'; touche.textContent = 'K'; touche.title = 'Touche K : habillage suivant';
    pilule.appendChild(touche);

    var memo = stock.lire(CLE_PILULE);
    var replie = memo ? memo === 'replie' : Math.min(window.innerWidth, window.innerHeight) < 520;
    pilule.classList.toggle('replie', replie);
    poignee.setAttribute('aria-expanded', replie ? 'false' : 'true');
    poignee.addEventListener('click', function (ev) {
      ev.stopPropagation();
      var r = !pilule.classList.contains('replie');
      pilule.classList.toggle('replie', r);
      poignee.setAttribute('aria-expanded', r ? 'false' : 'true');
      stock.ecrire(CLE_PILULE, r ? 'replie' : 'deplie');
    });
    /* les clics et appuis sur la pilule ne doivent pas déclencher les gestes de la page (clic = lancer l'ouverture…) */
    ['pointerdown', 'mousedown', 'touchstart', 'click', 'keydown', 'keyup'].forEach(function (t) {
      pilule.addEventListener(t, function (ev) { if (t !== 'keydown' || (ev.key || '').toLowerCase() !== 'k') ev.stopPropagation(); });
    });

    annonce = document.createElement('div');
    annonce.id = 'gp-da-annonce';
    annonce.setAttribute('role', 'status'); annonce.setAttribute('aria-live', 'polite');

    document.body.appendChild(pilule);
    document.body.appendChild(annonce);
    majPilule();
    /* ne jamais recouvrir une barre basse : on mesure son bord haut et on pose la pilule juste au-dessus */
    var placer = function () {
      var bas = 0, barres = document.querySelectorAll(BARRES_BASSES);
      for (var i = 0; i < barres.length; i++) {
        var r = barres[i].getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && r.bottom > window.innerHeight - 4 && r.top > window.innerHeight * 0.6) bas = Math.max(bas, window.innerHeight - r.top);
      }
      pilule.style.bottom = bas ? Math.round(bas + 8) + 'px' : '';
      annonce.style.bottom = bas ? Math.round(bas + 56) + 'px' : '';
    };
    placer();
    window.addEventListener('resize', placer);
    setTimeout(placer, 600); setTimeout(placer, 2500);          // les barres sont remplies par le script de la page après coup
    if ('MutationObserver' in window) {
      var attente = 0;
      new MutationObserver(function () { clearTimeout(attente); attente = setTimeout(placer, 120); }).observe(document.body, { childList: true, subtree: false });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', construire); else construire();
  chargerSon();

  window.GP_DA = {
    skins: SKINS.map(function (s) { return s.id; }),
    lire: function () { return courant; },
    appliquer: function (id) { return appliquer(id, 'local'); },
    suivant: suivant,
  };
})();
