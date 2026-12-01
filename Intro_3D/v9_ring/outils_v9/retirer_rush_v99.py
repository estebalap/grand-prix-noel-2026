#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""V9.9 — retire le « rush » des générations (« Les ancêtres ! Les dinosaures ! La Gen Z ! La Gen Alpha… six-seven ! …sont
conviés ! ») de l'intro V9 Ring, à la demande d'Esteban.

Le film est entièrement piloté par data/plan_v9.json et data/voix_v9.json : ce script ne touche à aucun module.
  - le sous-plan « rush » (76,9 → 82,5 s) devient vide (aucune coupe, aucun titre) ;
  - la couronne des 15 concept-cars et la plongée dans le portail sont conservées, sans le titre « SONT CONVIÉS ! » ;
  - tout ce qui suit est avancé de la durée retirée (5,6 s) : couronne, familles, téléphone, lootbox, gloire, départ ;
  - les cinq pièces de voix rush_* sortent de voix_v9.json, les pièces suivantes sont avancées d'autant.
Les versions V9.8 sont archivées à côté (plan_v9_8_avec_rush.json, voix_v9_8_avec_rush.json) : les recopier sur
plan_v9.json / voix_v9.json rétablit le film précédent. Relancer ensuite sound_v9.py (bande-son) puis render_v9.py.

Usage : python3 outils_v9/retirer_rush_v99.py          (idempotent : refuse de s'appliquer deux fois)"""
import json, os, shutil, sys

ICI = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PLAN, VOIX = os.path.join(ICI, 'data', 'plan_v9.json'), os.path.join(ICI, 'data', 'voix_v9.json')
ARCH_PLAN, ARCH_VOIX = os.path.join(ICI, 'data', 'plan_v9_8_avec_rush.json'), os.path.join(ICI, 'data', 'voix_v9_8_avec_rush.json')


def main():
    plan = json.load(open(PLAN, encoding='utf-8'))
    voix = json.load(open(VOIX, encoding='utf-8'))
    ru = plan['rush']
    if not ru.get('cuts'):
        print('Déjà appliqué : le rush est vide dans plan_v9.json.'); return 0
    t0, t1 = float(ru['debut']), float(ru['fin'])
    delta = round(t1 - t0, 6)
    assert abs(float(plan['couronne']['debut']) - t1) < 1e-9, 'la couronne doit suivre le rush'
    for src, dst in ((PLAN, ARCH_PLAN), (VOIX, ARCH_VOIX)):
        if not os.path.exists(dst): shutil.copyfile(src, dst)

    def avancer(x):
        """Tout instant FILM situé à la fin du rush ou après est avancé de delta (le plan ne contient que des temps au-delà de 60)."""
        if isinstance(x, bool): return x
        if isinstance(x, (int, float)): return round(x - delta, 3) if x >= t1 - 1e-9 else x
        if isinstance(x, list): return [avancer(v) for v in x]
        if isinstance(x, dict): return {k: avancer(v) for k, v in x.items()}
        return x

    neuf = avancer(plan)
    neuf['version'] = 'v9.9'
    neuf['rush'] = {'debut': t0, 'ordre': [], 'cuts': [], 'titres': [], 'fin': t0,
                    'note': 'V9.9 : rush des générations retiré (demande d\'Esteban) ; archive : plan_v9_8_avec_rush.json'}
    neuf['couronne']['titre'] = ''
    arene = next(s for s in neuf['segments'] if s['id'] == 'arene')
    arene['sous'] = [s for s in arene['sous'] if s['id'] != 'rush']
    neuf['note_temps'] = 'V9.9 : rush des générations retiré, tout ce qui suivait 82,5 s est avancé de %.1f s (durée %.1f s).' % (delta, neuf['duree'])

    pieces = []
    for p in voix['pieces']:
        if p['id'].startswith('rush_'): continue
        if float(p['t_film']) >= t1 - 1e-9: p = {**p, 't_film': round(float(p['t_film']) - delta, 3)}
        pieces.append(p)
    voix['pieces'] = pieces
    voix['version'] = 'v9.9'

    # garde-fous : continuité des plages et identité temps film = temps interne pour l'arène (exigée par sound_v9.py)
    for a, b, c, d in arene['remap']: assert abs(a - c) < 1e-9 and abs(b - d) < 1e-9
    plages = sorted((m[0], m[1]) for s in neuf['segments'] for m in s['remap'])
    assert plages[0][0] == 0 and abs(plages[-1][1] - neuf['duree']) < 1e-9
    for (a, b), (c, d) in zip(plages, plages[1:]): assert abs(b - c) < 1e-9, 'trou ou recouvrement entre %s et %s' % (b, c)
    assert abs(neuf['couronne']['debut'] - t0) < 1e-9 and abs(neuf['duree'] - (plan['duree'] - delta)) < 1e-9

    json.dump(neuf, open(PLAN, 'w', encoding='utf-8', newline='\n'), ensure_ascii=False, indent=1)
    json.dump(voix, open(VOIX, 'w', encoding='utf-8', newline='\n'), ensure_ascii=False, indent=1)
    print('V9.9 : rush retiré (%.1f s). Durée %.1f → %.1f s ; %d pièces de voix.' % (delta, plan['duree'], neuf['duree'], len(pieces)))
    return 0


if __name__ == '__main__':
    sys.exit(main())
