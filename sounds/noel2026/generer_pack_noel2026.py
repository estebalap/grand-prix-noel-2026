#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Pack audio « noel2026 » du Grand Prix de Noël — généré ENTIÈREMENT par synthèse (aucun échantillon, aucun
téléchargement) : créations originales placées sous CC0, et arrangements originaux d'œuvres du domaine public.

  python3 sounds/noel2026/generer_pack_noel2026.py                  → régénère tout le pack + manifeste.json
  python3 sounds/noel2026/generer_pack_noel2026.py --seulement salon_gala,clic
  python3 sounds/noel2026/generer_pack_noel2026.py --controle /chemin/dossier
        → en plus : mesures (durée, LUFS, crête, raccord de boucle) dans controle.json et un spectrogramme PNG par boucle

Dépendances : python3, numpy, scipy, ffmpeg (libvorbis + libmp3lame) dans le PATH ; matplotlib seulement pour --controle.
Déterministe : chaque piste a sa graine fixe ; ffmpeg est appelé en mode « bitexact » ; le manifeste ne contient aucune date.

Pistes (identifiant → contenu) :
  salon_gala      boucle  « Salon de gala » : jazz lounge feutré (contrebasse, balais, piano électrique, vibraphone),
                          grille et mélodie originales de 24 mesures en mi bémol
  carol_cloches   boucle  « Carol of the Bells » (« Chtchedryk », Mykola Leontovytch, 1914 — domaine public) :
                          arrangement original cloches + cordes + pulsation, 48 mesures en sol mineur
  fee_dragee      boucle  « Danse de la fée Dragée » (Casse-Noisette, P. I. Tchaïkovski, 1892 — domaine public) :
                          arrangement libre célesta + pizzicati + nappe, 32 mesures en mi mineur
  veillee         boucle  « Veillée » : « Douce nuit » (Franz Xaver Gruber, 1818 — domaine public), piano feutré, nappe
                          et boîte à musique, 18 mesures en si bémol
  cheminee        boucle  crépitement de cheminée (bruit filtré + craquements poissoniens)
  survol, clic, onglet, valide, erreur, activation, whoosh_habillage, whoosh_bolide, fanfare_coffret, rugir
                          micro-bruitages d'interface

Raccord des boucles : tout est écrit sur une toile CIRCULAIRE (une note qui dépasse la fin revient au début) et la
réverbération est une convolution circulaire (FFT sur la longueur exacte de la boucle) : le signal est périodique par
construction, il n'y a donc ni fondu ni point de montage."""
import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import wave

import numpy as np
from scipy import signal

SR = 44100
ICI = os.path.dirname(os.path.abspath(__file__))
LICENCE = 'CC0-1.0'
CIBLE_LUFS = -18.0

# ───────────────────────────────────────────────────────────────────────────── notes
_DEMI = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}


def n(nom):
    """'Eb4' → numéro MIDI (C4 = 60)."""
    pc, i = _DEMI[nom[0]], 1
    while nom[i] in '#b':
        pc += 1 if nom[i] == '#' else -1
        i += 1
    return 12 * (int(nom[i:]) + 1) + pc


def hz(m):
    return 440.0 * 2.0 ** ((m - 69) / 12.0)


def _temps(x):
    """Positions ternaires écrites « .33 » et « .67 » dans les partitions → tiers exacts (swing)."""
    e = np.floor(x + 1e-9)
    f = x - e
    for dec, vrai in ((0.33, 1 / 3), (0.67, 2 / 3)):
        if abs(f - dec) < 0.006:
            return e + vrai
    return x


# ───────────────────────────────────────────────────────────────────────────── toile (circulaire ou non)
class Toile:
    """Tampon stéréo + départ de réverbération. Circulaire (boucle) : ce qui dépasse la fin est reporté au début."""

    def __init__(self, duree, boucle=True):
        self.N = int(round(duree * SR))
        self.boucle = boucle
        self.sec = np.zeros((self.N, 2))
        self.rev = np.zeros((self.N, 2))

    def poser(self, sig, t, gain=1.0, pan=0.0, rev=0.2):
        if sig.ndim == 1:
            a = (pan + 1) * np.pi / 4
            st = np.stack([sig * np.cos(a), sig * np.sin(a)], axis=1) * 1.4142
        else:
            st = sig * np.array([min(1.0, 1 - pan), min(1.0, 1 + pan)])
        st = st * gain
        i = int(round(t * SR))
        if self.boucle:
            i %= self.N
            while len(st):
                k = min(len(st), self.N - i)
                self.sec[i:i + k] += st[:k]
                self.rev[i:i + k] += st[:k] * rev
                st, i = st[k:], 0
        else:
            if i < 0:
                st, i = st[-i:], 0
            k = min(len(st), self.N - i)
            if k > 0:
                self.sec[i:i + k] += st[:k]
                self.rev[i:i + k] += st[:k] * rev


def reponse_salle(rt=1.8, pre=0.018, graine=1, clarte=1.0, taille=None):
    """Réponse impulsionnelle stéréo synthétique : premières réflexions + queue de bruit dont la décroissance dépend
    de la fréquence (les aigus s'éteignent plus vite, comme dans une vraie salle tapissée)."""
    rng = np.random.default_rng(graine)
    L = int((taille or rt * 1.25) * SR)
    t = np.arange(L) / SR
    ir = np.zeros((L, 2))
    bandes = [(None, 250, 1.15), (250, 1200, 1.0), (1200, 4000, 0.72), (4000, 9000, 0.45 * clarte), (9000, None, 0.25 * clarte)]
    for c in range(2):
        bruit = rng.standard_normal(L)
        for bas, haut, k in bandes:
            if bas is None:
                sos = signal.butter(2, haut, 'lowpass', fs=SR, output='sos')
            elif haut is None:
                sos = signal.butter(2, bas, 'highpass', fs=SR, output='sos')
            else:
                sos = signal.butter(2, [bas, haut], 'bandpass', fs=SR, output='sos')
            ir[:, c] += signal.sosfilt(sos, bruit) * np.exp(-6.908 * t / (rt * k))
        ir[:, c] *= np.minimum(1.0, t / 0.012) ** 1.5            # la queue monte en 12 ms (densité croissante)
        for _ in range(9):                                        # premières réflexions clairsemées
            d = rng.uniform(0.004, 0.07)
            ir[int(d * SR), c] += rng.choice([-1, 1]) * 9.0 * (1 - d / 0.09)
    dec = int(pre * SR)
    ir = np.vstack([np.zeros((dec, 2)), ir])
    return ir / np.sqrt((ir ** 2).sum(axis=0).mean())


def convoluer(x, ir, circulaire):
    """Convolution stéréo ; circulaire = périodique sur la longueur de x (aucune queue à recoller)."""
    if circulaire:
        N = len(x)
        h = np.zeros((N, 2))
        for i in range(0, len(ir), N):                           # une réponse plus longue que la boucle se replie
            bloc = ir[i:i + N]
            h[:len(bloc)] += bloc
        return np.fft.irfft(np.fft.rfft(x, axis=0) * np.fft.rfft(h, axis=0), n=N, axis=0)
    return np.stack([signal.fftconvolve(x[:, c], ir[:, c]) for c in range(2)], axis=1)


def egaliser_circulaire(x, fonction_gain):
    """Filtre à phase nulle appliqué dans le domaine fréquentiel (conserve la périodicité de la boucle)."""
    X = np.fft.rfft(x, axis=0)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    return np.fft.irfft(X * fonction_gain(f)[:, None], n=len(x), axis=0)


def bruit_periodique(N, rng, fonction_gain):
    """Bruit coloré exactement périodique sur N échantillons (mise en forme spectrale d'un bruit blanc)."""
    X = np.fft.rfft(rng.standard_normal(N))
    f = np.fft.rfftfreq(N, 1 / SR)
    y = np.fft.irfft(X * fonction_gain(f), n=N)
    return y / (np.sqrt(np.mean(y ** 2)) + 1e-12)


def db(x):
    return 20 * np.log10(max(float(x), 1e-12))


def rms(x):
    return float(np.sqrt(np.mean(np.square(x))))


# ───────────────────────────────────────────────────────────────────────────── mesure de sonie (UIT-R BS.1770-4)
def lufs(x):
    """Sonie intégrée avec pondération K et double porte (−70 LUFS absolue, −10 LU relative)."""
    if x.ndim == 1:
        x = x[:, None]

    def biquad(kind, fc, Q, G=0.0):
        A = 10 ** (G / 40)
        w = 2 * np.pi * fc / SR
        al = np.sin(w) / (2 * Q)
        c = np.cos(w)
        if kind == 'etagere':
            b = [A * ((A + 1) + (A - 1) * c + 2 * np.sqrt(A) * al), -2 * A * ((A - 1) + (A + 1) * c), A * ((A + 1) + (A - 1) * c - 2 * np.sqrt(A) * al)]
            a = [(A + 1) - (A - 1) * c + 2 * np.sqrt(A) * al, 2 * ((A - 1) - (A + 1) * c), (A + 1) - (A - 1) * c - 2 * np.sqrt(A) * al]
        else:
            b = [(1 + c) / 2, -(1 + c), (1 + c) / 2]
            a = [1 + al, -2 * c, 1 - al]
        return np.array(b) / a[0], np.array(a) / a[0]

    y = x
    for args in (('etagere', 1500.0, 1 / np.sqrt(2), 4.0), ('passe_haut', 38.0, 0.5)):
        b, a = biquad(*args)
        y = signal.lfilter(b, a, y, axis=0)
    bloc, pas = int(0.4 * SR), int(0.1 * SR)
    if len(y) < bloc:
        return -0.691 + 10 * np.log10(np.mean(y ** 2, axis=0).sum() + 1e-12)
    cs = np.vstack([np.zeros((1, y.shape[1])), np.cumsum(y ** 2, axis=0)])
    deb = np.arange(0, len(y) - bloc + 1, pas)
    z = ((cs[deb + bloc] - cs[deb]) / bloc).sum(axis=1)
    l = -0.691 + 10 * np.log10(z + 1e-12)
    z1 = z[l > -70]
    if not len(z1):
        return -70.0
    seuil = -0.691 + 10 * np.log10(z1.mean()) - 10
    z2 = z[(l > -70) & (l > seuil)]
    return float(-0.691 + 10 * np.log10(z2.mean()))


# ───────────────────────────────────────────────────────────────────────────── instruments
def modal(f, duree, partiels, vel=1.0, att=0.002, lacher=None, rng=None):
    """Somme de partiels amortis (rapport, amplitude, constante de temps en s) : cloches, célesta, vibraphone, lames."""
    t = np.arange(int(duree * SR)) / SR
    y = np.zeros(len(t))
    for r, a, tau in partiels:
        if f * r > 0.46 * SR:
            continue
        ph = rng.uniform(0, 2 * np.pi) if rng is not None else 0.0
        y += a * np.sin(2 * np.pi * f * r * t + ph) * np.exp(-t / tau)
    y *= np.minimum(1.0, t / att)
    if lacher is not None:                                       # étouffoir : lacher = (instant, constante de temps)
        y *= np.where(t < lacher[0], 1.0, np.exp(-(t - lacher[0]) / lacher[1]))
    k = min(len(y), int(0.02 * SR))
    y[-k:] *= np.linspace(1, 0, k)
    return y * vel


def celesta(m, vel=0.7, duree=1.6, rng=None):
    f = hz(m)
    k = (523.0 / f) ** 0.35
    y = modal(f, duree, [(1, 1.0, 0.70 * k), (2.0, 0.30, 0.38 * k), (3.0, 0.10, 0.20 * k), (4.07, 0.07, 0.11), (6.3, 0.03, 0.05)], vel, 0.0015, rng=rng)
    c = np.exp(-np.arange(int(0.012 * SR)) / (0.002 * SR)) * (rng.standard_normal(int(0.012 * SR)) if rng is not None else 0)
    y[:len(c)] += 0.05 * vel * signal.lfilter([1, -0.9], [1], c)   # petit choc de marteau feutré
    return y


def vibraphone(m, vel=0.7, tenue=1.0, rng=None):
    """Lame d'aluminium (1er partiel accordé à 4 fois la fondamentale) + résonateur à trémolo, étouffée à la fin de la tenue."""
    f = hz(m)
    k = (392.0 / f) ** 0.4
    d = tenue + 1.2
    y = modal(f, d, [(1, 1.0, 2.6 * k), (4.0, 0.22 * vel + 0.08, 0.55 * k), (10.1, 0.05 * vel, 0.12)], vel, 0.003, lacher=(tenue, 0.28), rng=rng)
    t = np.arange(len(y)) / SR
    y *= 1 + 0.16 * np.sin(2 * np.pi * 4.3 * t + (rng.uniform(0, 6.28) if rng is not None else 0))
    m_ = int(0.02 * SR)
    choc = signal.lfilter(*signal.butter(2, 900, fs=SR), rng.standard_normal(m_)) * np.exp(-np.arange(m_) / (0.004 * SR))
    y[:m_] += 0.25 * vel * choc
    return y


def piano_electrique(m, vel=0.6, tenue=1.0, rng=None):
    """Piano électrique à lamelles : modulation de fréquence 1:1 dont l'indice retombe + tintement d'attaque."""
    f = hz(m)
    d = tenue + 0.5
    t = np.arange(int(d * SR)) / SR
    k = (261.0 / f) ** 0.3
    indice = (0.35 + 1.9 * vel * vel) * np.exp(-t / (0.55 * k)) + 0.22
    y = np.sin(2 * np.pi * f * t + indice * np.sin(2 * np.pi * f * 1.0007 * t))
    y += 0.10 * vel * np.sin(2 * np.pi * f * 14.0 * t) * np.exp(-t / 0.045) if f * 14 < 0.45 * SR else 0
    y *= np.exp(-t / (2.4 * k)) * np.minimum(1, t / 0.004)
    y *= np.where(t < tenue, 1.0, np.exp(-(t - tenue) / 0.11))
    trem = 0.5 * np.sin(2 * np.pi * 4.9 * t + (rng.uniform(0, 6.28) if rng is not None else 0))   # trémolo panoramique
    st = np.stack([y * (1 - 0.22 * trem), y * (1 + 0.22 * trem)], axis=1)
    st[-200:] *= np.linspace(1, 0, 200)[:, None]
    return st * vel


def corde_pincee(m, vel=0.7, tenue=0.6, brillance=1.0, corps=900.0, rng=None, harmoniques=12, tau0=1.5):
    """Corde pincée (contrebasse, pizzicato, harpe) : harmoniques dont les aigus meurent plus vite, léger glissé d'attaque."""
    f = hz(m)
    d = tenue + 0.35
    t = np.arange(int(d * SR)) / SR
    ph = 2 * np.pi * np.cumsum(f * (1 + 0.010 * np.exp(-t / 0.025))) / SR
    y = np.zeros(len(t))
    for k in range(1, harmoniques + 1):
        if k * f > 0.45 * SR:
            break
        a = abs(np.sin(k * np.pi * 0.19)) / k ** (1.25 / brillance) / np.sqrt(1 + (k * f / (corps * 2.2)) ** 4)
        y += a * np.sin(k * ph + 0.3 * k) * np.exp(-t * (1 + 0.42 * k) / (tau0 * (110.0 / f) ** 0.25))
    m_ = int(0.018 * SR)
    if rng is not None:
        y[:m_] += 0.35 * signal.lfilter(*signal.butter(2, corps * 0.4, fs=SR), rng.standard_normal(m_)) * np.exp(-np.arange(m_) / (0.005 * SR))
    y *= np.minimum(1, t / 0.003)
    y *= np.where(t < tenue, 1.0, np.exp(-(t - tenue) / 0.07))
    y[-200:] *= np.linspace(1, 0, 200)
    return y * vel


def piano_feutre(m, vel=0.5, tenue=2.0, rng=None):
    """Piano droit feutré : deux cordes désaccordées de ±1,3 cent, légère inharmonicité, double décroissance."""
    f0 = hz(m)
    d = tenue + 1.0
    t = np.arange(int(d * SR)) / SR
    y = np.zeros(len(t))
    k_t = (261.0 / f0) ** 0.5
    for cents in (-1.3, 1.3):
        f = f0 * 2 ** (cents / 1200)
        for k in range(1, 13):
            fk = k * f * np.sqrt(1 + 0.00035 * k * k)
            if fk > 0.45 * SR:
                break
            a = np.exp(-0.42 * (k - 1) / (0.55 + vel)) / k ** 0.6
            env = 0.7 * np.exp(-t * (0.6 + 0.5 * k) / (1.1 * k_t)) + 0.3 * np.exp(-t / (4.0 * k_t))
            y += a * np.sin(2 * np.pi * fk * t + (rng.uniform(0, 6.28) if rng is not None else k)) * env
    m_ = int(0.03 * SR)
    if rng is not None:
        y[:m_] += 0.12 * signal.lfilter(*signal.butter(2, 500, fs=SR), rng.standard_normal(m_)) * np.exp(-np.arange(m_) / (0.008 * SR))
    y *= np.minimum(1, t / 0.006)
    y *= np.where(t < tenue, 1.0, np.exp(-(t - tenue) / 0.22))
    y[-400:] *= np.linspace(1, 0, 400)
    return y * vel


PARTIELS_CLOCHE = [(0.5, 0.22, 3.2), (1.0, 1.0, 2.4), (1.2, 0.55, 1.9), (1.5, 0.22, 1.3), (2.0, 0.70, 1.5), (2.51, 0.22, 0.9), (3.0, 0.25, 0.7), (4.16, 0.14, 0.45), (5.43, 0.08, 0.3)]
PARTIELS_CLOCHETTE = [(1, 1.0, 0.95), (2.0, 0.16, 0.5), (2.76, 0.30, 0.32), (5.40, 0.13, 0.11), (8.93, 0.05, 0.05)]
PARTIELS_BOITE = [(1, 1.0, 1.25), (2.0, 0.08, 0.5), (6.27, 0.10, 0.12), (17.5, 0.02, 0.03)]

_TABLES = {}


def _table(H, coupure_h, pente):
    cle = (H, round(coupure_h * 2) / 2, pente)
    if cle not in _TABLES:
        ph = np.arange(2048) / 2048
        k = np.arange(1, H + 1)
        a = 1 / k ** pente / np.sqrt(1 + (k / cle[1]) ** 4)
        tab = (a[:, None] * np.sin(2 * np.pi * k[:, None] * ph[None, :])).sum(axis=0)
        _TABLES[cle] = tab / np.max(np.abs(tab))
    return _TABLES[cle]


def cordes(m, duree, vel=0.6, att=0.3, rel=0.5, voix=4, desaccord=9.0, coupure=2400.0, vibrato=0.003, pente=1.0, rng=None):
    """Pupitre de cordes / nappe : plusieurs dents de scie à bande limitée (table d'onde), désaccordées, vibrées, étalées en stéréo."""
    f = hz(m)
    N = int((duree + rel) * SR)
    t = np.arange(N) / SR
    H = max(1, min(48, int(0.45 * SR / f)))
    tab = _table(H, max(1.5, coupure / f), pente)
    grille = np.arange(2049) / 2048
    tab = np.append(tab, tab[0])
    out = np.zeros((N, 2))
    for v in range(voix):
        x = v / (voix - 1) - 0.5 if voix > 1 else 0.0
        cents = 2 * x * desaccord + rng.uniform(-1.5, 1.5)
        vib = vibrato * np.sin(2 * np.pi * (5.1 + rng.uniform(-0.5, 0.5)) * t + rng.uniform(0, 6.28)) * np.minimum(1, t / 0.5)
        ph = (rng.uniform() + np.cumsum(f * 2 ** (cents / 1200) * (1 + vib)) / SR) % 1.0
        s = np.interp(ph, grille, tab)
        a = (x * 0.85 + 1) * np.pi / 4
        out[:, 0] += s * np.cos(a)
        out[:, 1] += s * np.sin(a)
    env = np.ones(N)
    na, nr = max(2, int(att * SR)), max(2, int(rel * SR))
    env[:na] = 0.5 - 0.5 * np.cos(np.pi * np.arange(na) / na)
    env[-nr:] *= 0.5 + 0.5 * np.cos(np.pi * np.arange(nr) / nr)
    return out * env[:, None] * vel / np.sqrt(voix)


def clarinette_basse(m, duree, vel=0.5):
    f = hz(m)
    t = np.arange(int((duree + 0.05) * SR)) / SR
    y = sum(a * np.sin(2 * np.pi * f * k * t) for k, a in ((1, 1.0), (3, 0.42), (5, 0.20), (7, 0.08), (2, 0.05)))
    env = np.minimum(1, t / 0.018) * np.minimum(1, (t[-1] - t) / 0.03)
    return y * env * vel


def grelots(vel, rng, secousses=2):
    """Grelots de traîneau : essaim de petites cloches très aiguës, deux ou trois micro-chocs par secousse."""
    N = int(0.22 * SR)
    t = np.arange(N) / SR
    y = np.zeros(N)
    for s in range(secousses):
        t0 = s * 0.028 + rng.uniform(0, 0.006)
        for _ in range(7):
            f = rng.uniform(3200, 9500)
            e = np.where(t >= t0, np.exp(-(t - t0) / rng.uniform(0.018, 0.06)), 0.0)
            y += rng.uniform(0.3, 1.0) * np.sin(2 * np.pi * f * t + rng.uniform(0, 6.28)) * e
    return y * vel / 7


def grosse_caisse_douce(vel=0.6, f0=92.0, f1=41.0):
    t = np.arange(int(0.30 * SR)) / SR
    f = f1 + (f0 - f1) * np.exp(-t / 0.035)
    y = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.085)
    y[-300:] *= np.linspace(1, 0, 300)
    return y * vel


def souffle(duree, bas, haut, rng, ordre=2):
    """Bruit blanc filtré passe-bande (balais, cymbale, whoosh)."""
    x = rng.standard_normal(int(duree * SR))
    return signal.sosfilt(signal.butter(ordre, [bas, haut], 'bandpass', fs=SR, output='sos'), x)


def cymbale_ride(vel, rng):
    N = int(0.9 * SR)
    t = np.arange(N) / SR
    y = souffle(0.9, 5200, 13000, rng) * np.exp(-t / 0.22) * 0.5
    for f in (3120, 4340, 5210, 6190, 7460, 8830):
        y += 0.13 * np.sin(2 * np.pi * f * rng.uniform(0.985, 1.015) * t + rng.uniform(0, 6.28)) * np.exp(-t / rng.uniform(0.25, 0.5))
    y *= np.minimum(1, t / 0.001)
    y[-400:] *= np.linspace(1, 0, 400)
    return y * vel


def balai_frappe(vel, rng):
    N = int(0.16 * SR)
    t = np.arange(N) / SR
    y = souffle(0.16, 900, 6500, rng) * (np.exp(-t / 0.022) + 0.25 * np.exp(-t / 0.07))
    y += 0.35 * np.sin(2 * np.pi * 190 * t) * np.exp(-t / 0.03)       # peau de caisse claire, à peine
    return y * vel


# ───────────────────────────────────────────────────────────────────────────── mixage et finition
def mixer(pistes, niveaux, salle, duree_boucle=True, cible=CIBLE_LUFS, rev_gain=0.5, brillance=0.0):
    """pistes : {nom: Toile} ; niveaux : {nom: ('rms' | 'crete', dB)}. Chaque piste est d'abord amenée à son niveau
    cible (le mixage ne dépend donc pas du volume « brut » des instruments), puis somme + réverbération + finition.
    brillance : gain (dB) d'une étagère douce au-dessus de 2,8 kHz, pour que l'ambiance reste lisible sur de petites enceintes."""
    N = next(iter(pistes.values())).N
    sec = np.zeros((N, 2))
    rev = np.zeros((N, 2))
    bilan = {}
    for nom, toile in pistes.items():
        mode, niveau = niveaux[nom]
        ref = rms(toile.sec) if mode == 'rms' else float(np.max(np.abs(toile.sec)))
        if ref < 1e-9:
            continue
        g = 10 ** (niveau / 20) / ref
        sec += toile.sec * g
        rev += toile.rev * g
        bilan[nom] = float(round(db(rms(toile.sec * g)), 1))
    mouille = convoluer(rev, salle, duree_boucle)
    if not duree_boucle:
        sec = np.vstack([sec, np.zeros((len(mouille) - len(sec), 2))])
    y = sec + mouille * rev_gain
    if duree_boucle:
        etagere = 10 ** (brillance / 20) - 1
        y = egaliser_circulaire(y, lambda f: (f ** 2 / (f ** 2 + 28.0 ** 2)) * (1 / np.sqrt(1 + (f / 15500.0) ** 8)) * (1 + etagere * f ** 2 / (f ** 2 + 2800.0 ** 2)))
    y *= 10 ** ((cible - lufs(y)) / 20)
    y = np.tanh(y * 1.15) / 1.15 if np.max(np.abs(y)) > 0.84 else y      # chaleur sans mémoire : la boucle reste périodique
    y *= 10 ** ((cible - lufs(y)) / 20)
    plafond = 10 ** (-1.5 / 20)
    if np.max(np.abs(y)) > plafond:
        y *= plafond / np.max(np.abs(y))
    return y, bilan


# ═════════════════════════════════════════════════════════════════════════════ 1. « Salon de gala » (création originale)
ACCORDS_JAZZ = {  # nom : (fondamentale de basse, intervalles pour la basse, voicing sans fondamentale du piano électrique)
    'Ebmaj9': ('Eb2', (0, 4, 7, 11), ('G3', 'Bb3', 'D4', 'F4')),
    'Cm9': ('C2', (0, 3, 7, 10), ('Eb3', 'G3', 'Bb3', 'D4')),
    'Fm9': ('F2', (0, 3, 7, 10), ('Ab3', 'C4', 'Eb4', 'G4')),
    'Bb13': ('Bb1', (0, 4, 7, 10), ('Ab3', 'C4', 'D4', 'G4')),
    'Gm7': ('G2', (0, 3, 7, 10), ('F3', 'Bb3', 'C4', 'D4')),
    'C7b9': ('C2', (0, 4, 7, 10), ('E3', 'Bb3', 'Db4', 'G4')),
    'Bb13sus': ('Bb1', (0, 5, 7, 10), ('Ab3', 'C4', 'Eb4', 'G4')),
    'Bb7b9': ('Bb1', (0, 4, 7, 10), ('Ab3', 'B3', 'D4', 'G4')),
    'Abmaj9': ('Ab1', (0, 4, 7, 11), ('G3', 'Bb3', 'C4', 'Eb4')),
    'Db9': ('Db2', (0, 4, 7, 10), ('F3', 'Ab3', 'B3', 'Eb4')),
    'Ebmaj9/G': ('G2', (0, 3, 8, 12), ('Bb3', 'D4', 'F4', 'G4')),
    'Gbdim7': ('Gb2', (0, 3, 6, 9), ('A3', 'C4', 'Eb4', 'Gb4')),
    'Am7b5': ('A1', (0, 3, 6, 10), ('G3', 'C4', 'Eb4', 'G4')),
    'D7b9': ('D2', (0, 4, 7, 10), ('F#3', 'C4', 'Eb4', 'A4')),
    'Gm9': ('G2', (0, 3, 7, 10), ('F3', 'A3', 'Bb3', 'D4')),
    'C13': ('C2', (0, 4, 7, 10), ('E3', 'A3', 'Bb3', 'D4')),
    'Abm6': ('Ab1', (0, 3, 7, 9), ('F3', 'Ab3', 'B3', 'Eb4')),
    'Eb/Bb': ('Bb1', (0, 5, 9, 12), ('G3', 'Bb3', 'Eb4', 'F4')),
    'F9': ('F2', (0, 4, 7, 10), ('Eb3', 'G3', 'A3', 'C4')),
    'Bb13b9': ('Bb1', (0, 4, 7, 10), ('Ab3', 'B3', 'D4', 'G4')),
    'Eb69': ('Eb2', (0, 4, 7, 9), ('G3', 'C4', 'F4', 'Bb4')),
    'Bb7alt': ('Bb1', (0, 4, 8, 10), ('Ab3', 'D4', 'Gb4', 'Db5')),
}
GRILLE_JAZZ = [  # 24 mesures à 4 temps : A (exposé, basse à la blanche), B (walking + ride), C (reprise plus haute, retour)
    [('Ebmaj9', 4)], [('Cm9', 4)], [('Fm9', 4)], [('Bb13', 4)], [('Gm7', 4)], [('C7b9', 4)], [('Fm9', 4)], [('Bb13sus', 2), ('Bb7b9', 2)],
    [('Abmaj9', 4)], [('Db9', 4)], [('Ebmaj9/G', 4)], [('Gbdim7', 4)], [('Fm9', 4)], [('Bb13', 4)], [('Ebmaj9', 4)], [('Am7b5', 2), ('D7b9', 2)],
    [('Gm9', 4)], [('C13', 4)], [('Fm9', 4)], [('Abm6', 4)], [('Eb/Bb', 4)], [('Cm9', 2), ('F9', 2)], [('Fm9', 2), ('Bb13b9', 2)], [('Eb69', 2), ('Bb7alt', 2)],
]
MELODIE_JAZZ = [  # une chaîne par mesure : « temps(1 à 4,99):note:durée en temps » ; .33 / .67 = croches ternaires
    '2:G4:.67 2.67:Bb4:.33 3:D5:1.5 4.67:C5:1.33', '2:Bb4:.67 2.67:G4:.33 3:Eb4:2',
    '1.67:F4:.33 2:Ab4:.67 2.67:C5:.33 3:Eb5:1 4:G5:.67 4.67:F5:1.33', '2:D5:.67 2.67:C5:.33 3:Ab4:.67 3.67:G4:1.33',
    '2:Bb4:.67 2.67:D5:.33 3:F5:1 4:D5:.67 4.67:E5:1.33', '2:Db5:.67 2.67:Bb4:.33 3:G4:1 4:E4:.67 4.67:G4:2.33',
    '3:Ab4:.67 3.67:C5:1.33', '1:Eb5:1.5 2.67:D5:.33 3:B4:1 4:Ab4:.67 4.67:G4:1.33',
    '2:Bb4:.67 2.67:C5:.33 3:Eb5:2', '1.67:Eb5:.33 2:F5:.67 2.67:Eb5:.33 3:B4:1 4:Ab4:1',
    '1:Bb4:1.5 2.67:G4:.33 3:F4:.67 3.67:D5:1.33', '2:Eb5:.67 2.67:C5:.33 3:A4:1 4:Gb4:.67 4.67:Ab4:1.33',
    '2:C5:.67 2.67:Eb5:.33 3:G5:2', '1.67:G5:.33 2:F5:.67 2.67:D5:.33 3:C5:.67 3.67:Ab4:.33 4:G4:.67 4.67:F4:1.33',
    '2:G4:2 4:Bb4:1', '1:C5:1 2:Eb5:.67 2.67:G5:.33 3:F#5:1 4:Eb5:.67 4.67:D5:1.33',
    '2:F5:.67 2.67:A5:.33 3:Bb5:1.5 4.67:A5:.33', '1:G5:1 2:E5:.67 2.67:D5:.33 3:Bb4:1 4:A4:1',
    '1.67:C5:.33 2:Eb5:.67 2.67:G5:.33 3:Ab5:1 4:G5:.67 4.67:Eb5:1.33', '2:B4:.67 2.67:Ab4:.33 3:F4:2',
    '1:G4:.67 1.67:Bb4:.33 2:Eb5:1 3:D5:.67 3.67:Bb4:1.33', '2:G4:.67 2.67:Bb4:.33 3:A4:1 4:C5:.67 4.67:Eb5:1.33',
    '2:C5:.67 2.67:Ab4:.33 3:G4:1 4:B4:.67 4.67:Bb4:2.6', '',
]
COMPING = {  # motifs rythmiques du piano électrique sur une mesure à un seul accord : (temps, durée, anticipe l'accord suivant ?)
    'tenu': [(0, 3.4, False)],
    'charleston': [(0, 1.4, False), (1.667, 1.6, False)],
    'syncope': [(0.667, 1.1, False), (2, 0.9, False), (3.667, 0.9, True)],
    'reponse': [(1, 0.8, False), (2.667, 1.1, False)],
    'pousse': [(0, 0.8, False), (1.667, 0.9, False), (3, 0.5, False), (3.667, 0.9, True)],
}
ORDRE_COMPING = ['tenu', 'tenu', 'tenu', 'charleston', 'tenu', 'charleston', 'tenu', None,
                 'charleston', 'syncope', 'reponse', 'charleston', 'pousse', 'syncope', 'charleston', None,
                 'pousse', 'reponse', 'syncope', 'tenu', 'charleston', None, None, None]


def salon_gala():
    rng = np.random.default_rng(20261223)
    bpm = 92.0
    T = 60.0 / bpm
    mesures = len(GRILLE_JAZZ)
    duree = mesures * 4 * T
    P = {k: Toile(duree) for k in ('basse', 'pe', 'vibra', 'balais', 'ride', 'pied')}

    # suite à plat des accords : (temps de début, durée, nom)
    suite = []
    for i, mes in enumerate(GRILLE_JAZZ):
        b = i * 4.0
        for nom, nb in mes:
            suite.append((b, nb, nom))
            b += nb
    def fond(nom):
        return n(ACCORDS_JAZZ[nom][0])

    # ── contrebasse : blanche (section A) puis walking (B, C) avec note d'approche chromatique vers l'accord suivant
    prec = fond(suite[0][2])
    for j, (b, nb, nom) in enumerate(suite):
        f0, inter = fond(nom), ACCORDS_JAZZ[nom][1]
        suiv = fond(suite[(j + 1) % len(suite)][2])
        mes = int(b // 4)
        approche = suiv + (1 if prec >= suiv else -1)
        if approche < 28:
            approche += 2
        if mes < 8 and nb == 4:                                   # section A : « two-feel »
            lignes = [(0, 1.85, f0, 0.85), (2, 1.3, f0 + inter[2] if f0 + inter[2] <= 50 else f0 + inter[2] - 12, 0.7)]
            if mes % 2 == 1:
                lignes.append((3.667, 0.33, approche, 0.55))
        elif nb == 4:
            t2 = f0 + inter[1] if (mes + j) % 2 == 0 else f0 + inter[2]
            t3 = f0 + inter[2] if (mes + j) % 2 == 0 else f0 + (inter[3] if inter[3] < 12 else 12)
            if (mes % 4) == 2:
                t2, t3 = f0 + inter[2], f0 + 12 if f0 + 12 <= 50 else f0 + inter[1]
            lignes = [(0, 0.95, f0, 0.9), (1, 0.95, t2, 0.72), (2, 0.95, t3, 0.8), (3, 0.95, approche, 0.74)]
            if mes in (9, 13, 18, 21):                            # croche de liaison ternaire avant le 3e temps
                lignes.append((1.667, 0.3, t2 - 2 if inter[1] == 4 else t2 - 1, 0.5))
        else:
            lignes = [(0, 0.95, f0, 0.9), (1, 0.95, approche if mes < 23 else f0 + inter[2], 0.72)]
        for tb, d, note, v in lignes:
            while note > 51:
                note -= 12
            while note < 28:
                note += 12
            retard = rng.uniform(0.0, 0.012)                      # le contrebassiste joue légèrement au fond du temps
            P['basse'].poser(corde_pincee(note, v * rng.uniform(0.92, 1.0), d * T * 0.92, brillance=0.85, corps=700, rng=rng, tau0=1.9),
                             (b + tb) * T + retard, pan=-0.08, rev=0.10)
            prec = note

    # ── piano électrique : voicings sans fondamentale, mise en place syncopée
    for j, (b, nb, nom) in enumerate(suite):
        mes = int(b // 4)
        suiv = suite[(j + 1) % len(suite)][2]
        motif = COMPING[ORDRE_COMPING[mes]] if (nb == 4 and ORDRE_COMPING[mes]) else [(0, nb * 0.85, False)]
        for tb, d, anticipe in motif:
            voicing = ACCORDS_JAZZ[suiv if anticipe else nom][2]
            v = 0.42 + (0.10 if mes >= 8 else 0) + (0.06 if tb == 0 else 0)
            for k, note in enumerate(voicing):
                P['pe'].poser(piano_electrique(n(note), v * rng.uniform(0.85, 1.0), d * T, rng=rng),
                              (b + tb) * T + k * 0.007 + rng.uniform(0, 0.006), pan=-0.25 + 0.12 * k, rev=0.30)

    # ── vibraphone : la mélodie (plus de vélocité sur les notes longues, section C un peu plus timbrée)
    for mes, ligne in enumerate(MELODIE_JAZZ):
        for mot in ligne.split():
            tb, note, d = mot.split(':')
            tb, d = _temps(float(tb)) - 1, _temps(float(d))
            v = 0.50 + 0.12 * min(d, 1.5) + (0.07 if mes >= 16 else 0) + rng.uniform(-0.04, 0.04)
            P['vibra'].poser(vibraphone(n(note), v, d * T * 0.98, rng=rng), (mes * 4 + tb) * T + rng.uniform(-0.006, 0.008), pan=0.22, rev=0.42)
            if mes >= 16 and d >= 1.0:                            # doublure discrète à l'octave sur les tenues de la reprise
                P['vibra'].poser(vibraphone(n(note) + 12, v * 0.22, d * T * 0.9, rng=rng), (mes * 4 + tb) * T + 0.012, pan=0.34, rev=0.5)

    # ── balais : frottement continu qui « tourne » sur chaque temps + frappes sur 2 et 4
    N = P['balais'].N
    t = np.arange(N) / SR
    frot = bruit_periodique(N, rng, lambda f: np.sqrt((f / 2600.0) ** 2 / (1 + (f / 2600.0) ** 4)) * (f > 500))
    phase = (t / T) % 1.0
    tour = 0.30 + 0.70 * np.exp(-((phase - 0.14) / 0.20) ** 2) + 0.35 * np.exp(-((phase - 0.667) / 0.10) ** 2)
    sect = np.interp((t / (4 * T)) % mesures, [0, 7.5, 8, 15.5, 16, 23, 24], [0.75, 0.85, 1.0, 1.0, 1.0, 0.9, 0.75])
    P['balais'].sec[:, 0] += frot * tour * sect * 0.9
    P['balais'].sec[:, 1] += np.roll(frot, 331) * tour * sect * 0.9
    P['balais'].rev += P['balais'].sec * 0.18
    for mes in range(mesures):
        for tb, v in ((1, 0.8), (3, 1.0)):
            P['balais'].poser(balai_frappe(v * rng.uniform(0.8, 1.0), rng) * 7.0, (mes * 4 + tb) * T + rng.uniform(0, 0.008), pan=-0.15, rev=0.2)
        if mes in (7, 15, 23):                                    # petite relance de fin de section
            for tb in (3.333, 3.667):
                P['balais'].poser(balai_frappe(0.55, rng) * 7.0, (mes * 4 + tb) * T, pan=-0.15, rev=0.2)
        # ride « ding, ding-a-ding » dès la section B ; pied de charleston sur 2 et 4 partout
        if mes >= 8:
            for tb, v in ((0, 0.9), (1, 0.7), (1.667, 0.45), (2, 0.85), (3, 0.7), (3.667, 0.45)):
                P['ride'].poser(cymbale_ride(v * rng.uniform(0.85, 1.0) * (0.8 if mes >= 22 else 1.0), rng), (mes * 4 + tb) * T + rng.uniform(0, 0.006), pan=0.38, rev=0.22)
        for tb in (1, 3):
            y = souffle(0.07, 6000, 12000, rng) * np.exp(-np.arange(int(0.07 * SR)) / (0.012 * SR))
            P['pied'].poser(y, (mes * 4 + tb) * T, pan=0.3, rev=0.1)

    niveaux = {'basse': ('rms', -21.0), 'pe': ('rms', -25.0), 'vibra': ('rms', -22.5), 'balais': ('rms', -33.0), 'ride': ('rms', -35.5), 'pied': ('rms', -44.0)}
    return mixer(P, niveaux, reponse_salle(1.25, 0.012, graine=11, clarte=0.8), rev_gain=0.42, brillance=2.0)


# ═════════════════════════════════════════════════════════════════════════════ 2. « Carol of the Bells » (Leontovytch, 1914)
def carol_cloches():
    rng = np.random.default_rng(1914)
    noire = 60.0 / 172.0
    M = 3 * noire                                                 # une mesure à 3/4
    mesures = 48
    P = {k: Toile(mesures * M) for k in ('clochettes', 'celesta', 'cloche', 'graves', 'cordes', 'chant', 'pouls', 'pied', 'grelots')}
    MOTIF = [(0, 1, 'Bb4'), (1, .5, 'A4'), (1.5, .5, 'Bb4'), (2, 1, 'G4')]          # l'ostinato de quatre notes
    TIERCE = [(0, 1, 'D5'), (1, .5, 'C5'), (1.5, .5, 'D5'), (2, 1, 'Bb4')]         # sa doublure à la tierce supérieure
    BASSE_DESC = ['G2', 'F2', 'Eb2', 'D2']                                           # tétracorde descendant
    ACCORDS = {'Gm': ('G3', 'Bb3', 'D4'), 'Bb/F': ('F3', 'Bb3', 'D4'), 'Ebmaj7': ('Eb3', 'G3', 'Bb3', 'D4'), 'D': ('D3', 'F#3', 'A3', 'D4'),
               'Bb': ('F3', 'Bb3', 'D4'), 'F/A': ('F3', 'A3', 'C4'), 'D/F#': ('F#3', 'A3', 'D4'), 'Eb': ('G3', 'Bb3', 'Eb4'),
               'Bb/D': ('F3', 'Bb3', 'D4'), 'Cm': ('G3', 'C4', 'Eb4'), 'D7': ('F#3', 'A3', 'C4', 'D4')}

    def motif(mes, notes, instr, vel, transpo=0, pan=0.0, rev=0.4):
        for tb, d, note in notes:
            m = n(note) + transpo
            v = vel * (1.0 if tb == 0 else 0.78) * rng.uniform(0.92, 1.0)
            t0 = mes * M + tb * noire + rng.uniform(0, 0.004)
            if instr == 'celesta':
                P['celesta'].poser(celesta(m, v, 1.3, rng), t0, pan=pan, rev=rev)
            else:
                P['clochettes'].poser(modal(hz(m), 1.6, PARTIELS_CLOCHETTE, v, 0.001, rng=rng), t0, pan=pan, rev=rev)

    def nappe(mes, nb, notes, vel, coupure=1800, att=0.5):
        for k, note in enumerate(notes):
            P['cordes'].poser(cordes(n(note), nb * M - 0.05, vel, att, 0.45, 4, 9, coupure, rng=rng), mes * M, pan=-0.3 + 0.2 * k, rev=0.5)

    def grave(mes, nb, note, vel, coupure=1100):
        P['graves'].poser(cordes(n(note), nb * M - 0.06, vel, 0.12, 0.3, 3, 6, coupure, 0.002, rng=rng), mes * M, pan=0.12, rev=0.3)

    def pouls(mes, note, vel, plein=True):
        """Pulsation : croches de basse synthétique feutrée + grosse caisse douce sur le premier temps."""
        for c in range(6):
            v = vel * (1.0 if c == 0 else 0.62 if c % 2 == 0 else 0.45)
            P['pouls'].poser(corde_pincee(n(note), v, noire * 0.42, brillance=0.7, corps=420, rng=rng, harmoniques=6, tau0=0.6), mes * M + c * noire / 2, rev=0.05)
        P['pied'].poser(grosse_caisse_douce(vel), mes * M, rev=0.04)
        if plein:
            P['pied'].poser(grosse_caisse_douce(vel * 0.5), mes * M + 2 * noire, rev=0.04)

    def secoue(mes, vel, temps=(0, 1, 2)):
        for tb in temps:
            P['grelots'].poser(grelots(vel * (1.0 if tb == 0 else 0.65) * rng.uniform(0.8, 1.0), rng), mes * M + tb * noire + rng.uniform(0, 0.006), pan=0.35, rev=0.3)

    def chant(mes, tb, d, note, vel):
        P['chant'].poser(cordes(n(note), d * noire - 0.04, vel, 0.14, 0.3, 5, 11, 3200, 0.004, rng=rng), mes * M + tb * noire, pan=-0.12, rev=0.5)

    # A (mes. 0–3) : l'ostinato seul, au célesta, sur une quinte tenue
    for mes in range(0, 4):
        motif(mes, MOTIF, 'celesta', 0.55, pan=-0.1)
    nappe(0, 4, ('G2', 'D3'), 0.30, 900, 1.2)
    # B (mes. 4–11) : basse descendante, puis la tierce supérieure
    for mes in range(4, 12):
        motif(mes, MOTIF, 'celesta', 0.6, pan=-0.1)
        grave(mes, 1, BASSE_DESC[mes % 4], 0.5)
        if mes >= 8:
            motif(mes, TIERCE, 'clochettes', 0.5, pan=0.2)
    nappe(4, 8, ('G3', 'D4'), 0.26, 1200, 1.5)
    # C (mes. 12–19) : la pulsation entre, cordes tenues, contre-chant
    prog = ['Gm', 'Bb/F', 'Ebmaj7', 'D']
    for mes in range(12, 20):
        motif(mes, MOTIF, 'clochettes', 0.62, pan=-0.15)
        motif(mes, TIERCE, 'clochettes', 0.5, pan=0.2)
        nappe(mes, 1, ACCORDS[prog[mes % 4]], 0.42, 1900, 0.25)
        grave(mes, 1, BASSE_DESC[mes % 4], 0.55)
        pouls(mes, BASSE_DESC[mes % 4], 0.6, plein=False)
        secoue(mes, 0.5, (0,) if mes < 16 else (0, 2))
    for mes, tb, d, note in [(12, 0, 6, 'D5'), (14, 0, 3, 'Bb4'), (15, 0, 2, 'A4'), (15, 2, 1, 'F#4'), (16, 0, 3, 'G5'), (17, 0, 3, 'F5'), (18, 0, 2, 'Eb5'), (18, 2, 1, 'D5'), (19, 0, 1, 'D5'), (19, 1, 1, 'C5'), (19, 2, 1, 'A4')]:
        chant(mes, tb, d, note, 0.5)
    # D (mes. 20–27) : éclaircie au relatif majeur, cordes en croches détachées
    prog2 = [('Bb', 'Bb2'), ('F/A', 'A2'), ('Gm', 'G2'), ('D/F#', 'F#2'), ('Eb', 'Eb2'), ('Bb/D', 'D2'), ('Cm', 'C2'), ('D7', 'D2')]
    HAUT = [(0, 1, 'F5'), (1, .5, 'Eb5'), (1.5, .5, 'F5'), (2, 1, 'D5')]
    for i, mes in enumerate(range(20, 28)):
        acc, bas = prog2[i]
        motif(mes, TIERCE, 'clochettes', 0.66, pan=-0.15)
        if acc != 'D7' and acc != 'D/F#':
            motif(mes, HAUT, 'celesta', 0.5, pan=0.25)
        else:
            motif(mes, [(0, 1, 'F#5'), (1, .5, 'E5'), (1.5, .5, 'F#5'), (2, 1, 'D5')], 'celesta', 0.5, pan=0.25)
        for c in range(6):                                        # spiccato : accords en croches, accent sur le temps
            for k, note in enumerate(ACCORDS[acc]):
                P['cordes'].poser(cordes(n(note) + 12, noire * 0.28, 0.5 * (1.0 if c % 2 == 0 else 0.7), 0.012, 0.09, 3, 7, 3000, 0, rng=rng),
                                  mes * M + c * noire / 2, pan=-0.3 + 0.2 * k, rev=0.4)
        grave(mes, 1, bas, 0.6)
        pouls(mes, bas, 0.7)
        secoue(mes, 0.6)
    # E (mes. 28–31) : pédale de dominante, la gamme monte en croches, deux fois, crescendo
    GAMME = ['D4', 'E4', 'F#4', 'G4', 'A4', 'Bb4', 'C5', 'D5', 'C5', 'Bb4', 'A4', 'F#4']
    for rep, mes in enumerate((28, 30)):
        for c, note in enumerate(GAMME):
            v = 0.5 + 0.04 * c + 0.15 * rep
            t0 = mes * M + c * noire / 2
            P['clochettes'].poser(modal(hz(n(note) + 12), 1.2, PARTIELS_CLOCHETTE, v * 0.8, 0.001, rng=rng), t0, pan=-0.2, rev=0.4)
            P['chant'].poser(cordes(n(note) + 12 * rep, noire * 0.42, v * 0.85, 0.015, 0.1, 5, 10, 3400, 0, rng=rng), t0, pan=0.1, rev=0.45)
        nappe(mes, 2, ('D3', 'A3', 'C4', 'F#4'), 0.4 + 0.12 * rep, 2000 + 600 * rep, 0.3)
        grave(mes, 2, 'D2', 0.6 + 0.1 * rep)
        for k in (0, 1):
            pouls(mes + k, 'D2', 0.7 + 0.1 * rep)
            secoue(mes + k, 0.65 + 0.1 * rep)
    P['cloche'].poser(modal(hz(n('D3')), 4.5, PARTIELS_CLOCHE, 0.7, 0.002, rng=rng), 28 * M, rev=0.6)
    # F (mes. 32–39) : tutti — ostinato sur trois octaves, grande cloche, cordes pleines
    for mes in range(32, 40):
        motif(mes, MOTIF, 'clochettes', 0.75, pan=-0.2)
        motif(mes, MOTIF, 'clochettes', 0.5, transpo=12, pan=0.25)
        motif(mes, TIERCE, 'celesta', 0.62, pan=0.1)
        nappe(mes, 1, ACCORDS[prog[mes % 4]], 0.55, 2600, 0.15)
        nappe(mes, 1, (ACCORDS[prog[mes % 4]][-1].replace('4', '5'),), 0.3, 3000, 0.2)
        grave(mes, 1, BASSE_DESC[mes % 4], 0.75, 1400)
        pouls(mes, BASSE_DESC[mes % 4], 0.85)
        secoue(mes, 0.8)
        if mes % 2 == 0:
            P['cloche'].poser(modal(hz(n('G3')), 4.5, PARTIELS_CLOCHE, 0.8 if mes % 4 == 0 else 0.55, 0.002, rng=rng), mes * M, pan=0.05, rev=0.6)
    for mes, tb, d, note in [(32, 0, 3, 'G5'), (33, 0, 3, 'F5'), (34, 0, 3, 'Eb5'), (35, 0, 2, 'D5'), (35, 2, 1, 'F#5'), (36, 0, 3, 'Bb5'), (37, 0, 3, 'A5'), (38, 0, 3, 'G5'), (39, 0, 2, 'F#5'), (39, 2, 1, 'D5')]:
        chant(mes, tb, d, note, 0.62)
    # G (mes. 40–47) : on redescend ; les quatre dernières mesures rendent l'ostinato seul au début de la boucle
    for mes in range(40, 48):
        motif(mes, MOTIF, 'celesta', 0.6 if mes < 44 else 0.52, pan=-0.1)
        if mes < 44:
            motif(mes, TIERCE, 'clochettes', 0.42, pan=0.2)
            grave(mes, 1, BASSE_DESC[mes % 4], 0.5)
            pouls(mes, BASSE_DESC[mes % 4], 0.45, plein=False)
            secoue(mes, 0.35, (0,))
    nappe(40, 4, ('G3', 'Bb3', 'D4'), 0.34, 1500, 0.4)
    nappe(44, 4, ('G2', 'D3'), 0.30, 900, 1.0)
    P['cloche'].poser(modal(hz(n('G3')), 4.5, PARTIELS_CLOCHE, 0.5, 0.002, rng=rng), 40 * M, pan=0.05, rev=0.6)

    niveaux = {'clochettes': ('rms', -24.0), 'celesta': ('rms', -25.0), 'cloche': ('crete', -13.0), 'graves': ('rms', -24.5), 'cordes': ('rms', -24.0),
               'chant': ('rms', -26.5), 'pouls': ('rms', -25.5), 'pied': ('crete', -11.5), 'grelots': ('crete', -22.0)}
    return mixer(P, niveaux, reponse_salle(2.3, 0.022, graine=14, clarte=1.0), rev_gain=0.5, brillance=4.0)


# ═════════════════════════════════════════════════════════════════════════════ 3. « Danse de la fée Dragée » (Tchaïkovski, 1892)
def fee_dragee():
    rng = np.random.default_rng(1892)
    noire = 60.0 / 66.0
    M = 2 * noire                                                 # mesure à 2/4
    mesures = 32
    P = {k: Toile(mesures * M) for k in ('celesta', 'pizz', 'basse', 'nappe', 'clar', 'harpe')}
    H = {  # harmonie : (basse, accord pincé)
        'Em': ('E2', ('B3', 'E4', 'G4')), 'Em/D': ('D3', ('B3', 'E4', 'G4')), 'A7/C#': ('C#3', ('A3', 'E4', 'G4')), 'Am/C': ('C3', ('A3', 'C4', 'E4')),
        'B7': ('B2', ('A3', 'B3', 'D#4', 'F#4')), 'B': ('B2', ('B3', 'D#4', 'F#4')), 'C': ('C3', ('G3', 'C4', 'E4')), 'E7/G#': ('G#2', ('B3', 'D4', 'E4')),
        'Am': ('A2', ('A3', 'C4', 'E4')), 'Am/G': ('G2', ('A3', 'C4', 'E4')), 'D7/F#': ('F#2', ('A3', 'C4', 'D4')), 'Dm/F': ('F2', ('A3', 'D4', 'F4')),
        'E7': ('E2', ('G#3', 'B3', 'D4', 'E4')), 'Em/B': ('B2', ('B3', 'E4', 'G4')),
    }
    # le thème (célesta) : (temps dans la mesure, durée, note) — doubles croches piquées, comme dans la partition
    T1 = [[(0, .25, 'G5'), (.25, .25, 'E5'), (.5, .25, 'G5'), (.75, .25, 'F#5'), (1, .5, 'D#5'), (1.5, .5, 'E5')],
          [(0, .25, 'D5'), (.25, .25, 'D5'), (.5, .5, 'D5'), (1, .25, 'C#5'), (1.25, .25, 'C#5'), (1.5, .5, 'C#5')],
          [(0, .25, 'C5'), (.25, .25, 'C5'), (.5, .5, 'C5'), (1, .25, 'B4'), (1.25, .25, 'E5'), (1.5, .25, 'C5'), (1.75, .25, 'E5')],
          [(0, 1.0, 'B4')]]
    T1b = T1[:2] + [[(0, .25, 'C5'), (.25, .25, 'C5'), (.5, .5, 'C5'), (1, .25, 'B4'), (1.25, .25, 'E5'), (1.5, .25, 'D#5'), (1.75, .25, 'F#5')],
                    [(0, .5, 'E5'), (.5, .25, 'G5'), (.75, .25, 'B5'), (1, 1.0, 'E6')]]
    T2 = [[(0, .25, 'F#5'), (.25, .25, 'D#5'), (.5, .25, 'F#5'), (.75, .25, 'E5'), (1, .5, 'C#5'), (1.5, .5, 'D#5')],
          [(0, .25, 'E5'), (.25, .25, 'E5'), (.5, .5, 'E5'), (1, .25, 'D#5'), (1.25, .25, 'D#5'), (1.5, .5, 'D#5')],
          [(0, .25, 'D5'), (.25, .25, 'D5'), (.5, .5, 'D5'), (1, .25, 'C5'), (1.25, .25, 'E5'), (1.5, .25, 'A5'), (1.75, .25, 'E5')],
          [(0, 1.0, 'F#5')]]
    T3 = [[(0, .25, 'C6'), (.25, .25, 'A5'), (.5, .25, 'C6'), (.75, .25, 'B5'), (1, .5, 'G#5'), (1.5, .5, 'A5')],
          [(0, .25, 'G5'), (.25, .25, 'G5'), (.5, .5, 'G5'), (1, .25, 'F#5'), (1.25, .25, 'F#5'), (1.5, .5, 'F#5')],
          [(0, .25, 'F5'), (.25, .25, 'F5'), (.5, .5, 'F5'), (1, .25, 'E5'), (1.25, .25, 'A5'), (1.5, .25, 'F5'), (1.75, .25, 'A5')],
          [(0, 1.0, 'E5')]]
    H1 = [[('Em', 'Em/B')], [('Em/D', 'A7/C#')], [('Am/C', 'B7')], [('Em', 'Em/B')]]
    H1b = [[('Em', 'Em/B')], [('Em/D', 'A7/C#')], [('Am/C', 'B7')], [('Em', 'Em')]]
    H2 = [[('B', 'B')], [('C', 'B7')], [('E7/G#', 'Am')], [('B', 'B7')]]
    H3 = [[('Am', 'Am')], [('Am/G', 'D7/F#')], [('Dm/F', 'E7')], [('Am', 'B7')]]

    def accomp(mes, a1, a2, vel=0.5, avec_basse=True):
        """Pizzicati « basse – accord – basse – accord » en croches."""
        for demi, nom in ((0, a1), (1, a2)):
            bas, acc = H[nom]
            t0 = mes * M + demi * noire
            if avec_basse:
                P['basse'].poser(corde_pincee(n(bas), vel * 1.0, 0.5, brillance=0.9, corps=600, rng=rng, tau0=1.0), t0 + rng.uniform(0, 0.006), pan=0.1, rev=0.25)
            for k, note in enumerate(acc):
                P['pizz'].poser(corde_pincee(n(note), vel * 0.8 * rng.uniform(0.85, 1), 0.22, brillance=1.15, corps=1500, rng=rng, tau0=0.55),
                                t0 + noire / 2 + k * 0.004 + rng.uniform(0, 0.005), pan=-0.35 + 0.22 * k, rev=0.35)

    def theme(mes0, phrases, vel=0.62, octave=False, pan=-0.05):
        for i, mesure in enumerate(phrases):
            for tb, d, note in mesure:
                v = vel * (1.0 if tb in (0, 1) else 0.86) * rng.uniform(0.93, 1.0)
                t0 = (mes0 + i) * M + tb * noire + rng.uniform(0, 0.004)
                P['celesta'].poser(celesta(n(note), v, 0.5 + d * 1.1, rng), t0, pan=pan, rev=0.5)
                if octave:
                    P['celesta'].poser(celesta(n(note) + 12, v * 0.45, 0.5 + d, rng), t0 + 0.004, pan=pan + 0.3, rev=0.6)

    def trait_clarinette(mes, depart='B3', vel=0.5):
        """Le trait descendant qui répond au célesta (clarinette basse dans la partition), en triples croches."""
        gamme = [n(x) for x in ('B3', 'A3', 'G3', 'F#3', 'E3', 'D3', 'C3', 'B2')]
        dec = n(depart) - n('B3')
        for k, m in enumerate(gamme):
            P['clar'].poser(clarinette_basse(m + dec, noire / 8 * 1.05, vel * (0.75 + 0.03 * k)), mes * M + noire + k * noire / 8, pan=0.3, rev=0.35)

    def tenue(mes, nb, notes, vel=0.3, coupure=1500):
        for k, note in enumerate(notes):
            P['nappe'].poser(cordes(n(note), nb * M - 0.05, vel, 0.6, 0.6, 4, 8, coupure, 0.0025, pente=1.3, rng=rng), mes * M, pan=-0.25 + 0.25 * k, rev=0.55)

    def harpe(mes, tb, notes, vel=0.4, pas=0.25):
        for k, note in enumerate(notes):
            P['harpe'].poser(corde_pincee(n(note), vel * (0.8 + 0.05 * k), 1.2, brillance=1.3, corps=2400, rng=rng, tau0=1.3), mes * M + (tb + k * pas) * noire, pan=0.3 - 0.08 * k, rev=0.5)

    # introduction (mes. 0–3)
    for mes in range(0, 4):
        accomp(mes, 'Em', 'Em/B', 0.42 if mes < 2 else 0.48)
    tenue(0, 4, ('E3', 'B3'), 0.28, 1100)
    harpe(3, 1.0, ('B4', 'E5', 'G5', 'B5'), 0.3)
    # exposition (mes. 4–11)
    theme(4, T1)
    for i, h in enumerate(H1):
        accomp(4 + i, *h[0])
    trait_clarinette(7)
    theme(8, T1b)
    for i, h in enumerate(H1b):
        accomp(8 + i, *h[0])
    tenue(4, 8, ('E3', 'B3'), 0.22, 1000)
    # développement libre sur la dominante (mes. 12–15) puis à la sous-dominante (mes. 16–19)
    theme(12, T2, 0.6)
    for i, h in enumerate(H2):
        accomp(12 + i, *h[0], vel=0.52)
    trait_clarinette(15, 'B3', 0.45)
    tenue(12, 4, ('B3', 'F#4'), 0.24, 1300)
    theme(16, T3, 0.64, pan=0.05)
    for i, h in enumerate(H3):
        accomp(16 + i, *h[0], vel=0.55)
        harpe(16 + i, 0, [H[h[0][0]][1][0], H[h[0][0]][1][1], H[h[0][0]][1][2], H[h[0][0]][1][1].replace('4', '5')], 0.32)
    tenue(16, 4, ('A3', 'E4'), 0.26, 1400)
    trait_clarinette(19, 'B3', 0.5)
    # reprise à l'octave avec contre-chant des cordes (mes. 20–27)
    theme(20, T1, 0.66, octave=True)
    for i, h in enumerate(H1):
        accomp(20 + i, *h[0], vel=0.55)
    for mes, tb, d, note in [(20, 0, 2, 'B4'), (21, 0, 1, 'B4'), (21, 1, 1, 'A4'), (22, 0, 1, 'A4'), (22, 1, 1, 'F#4'), (23, 0, 2, 'G4')]:
        P['nappe'].poser(cordes(n(note), d * noire - 0.03, 0.42, 0.18, 0.35, 5, 9, 2400, 0.004, rng=rng), mes * M + tb * noire, pan=0.1, rev=0.55)
    trait_clarinette(23)
    theme(24, T1b, 0.66, octave=True)
    for i, h in enumerate(H1b):
        accomp(24 + i, *h[0], vel=0.55)
        harpe(24 + i, 0, [H[h[0][0]][1][0], H[h[0][0]][1][1], H[h[0][0]][1][2]], 0.3, pas=0.167)
    for mes, tb, d, note in [(24, 0, 2, 'G4'), (25, 0, 1, 'G4'), (25, 1, 1, 'G4'), (26, 0, 1, 'E4'), (26, 1, 1, 'F#4'), (27, 0, 2, 'E4')]:
        P['nappe'].poser(cordes(n(note), d * noire - 0.03, 0.4, 0.18, 0.35, 5, 9, 2400, 0.004, rng=rng), mes * M + tb * noire, pan=0.1, rev=0.55)
    tenue(20, 8, ('E3', 'B3'), 0.22, 1000)
    # coda (mes. 28–31) : arpèges de célesta qui retombent, demi-cadence qui ramène l'introduction
    CODA = [('Em', ('E6', 'B5', 'G5', 'E5')), ('Em', ('B5', 'G5', 'E5', 'B4')), ('Am/C', ('C6', 'A5', 'E5', 'C5')), ('B7', ('A5', 'F#5', 'D#5', 'B4'))]
    for i, (acc, notes) in enumerate(CODA):
        mes = 28 + i
        accomp(mes, acc, acc if acc != 'Em' else 'Em/B', vel=0.5 - 0.03 * i)
        for k, note in enumerate(notes):
            P['celesta'].poser(celesta(n(note), 0.55 - 0.03 * i, 1.4, rng), mes * M + k * noire / 2, pan=-0.2 + 0.13 * k, rev=0.6)
    tenue(28, 4, ('E3', 'B3'), 0.26, 1100)
    trait_clarinette(31, 'B3', 0.42)

    niveaux = {'celesta': ('rms', -22.0), 'pizz': ('rms', -27.5), 'basse': ('rms', -25.0), 'nappe': ('rms', -27.0), 'clar': ('rms', -33.0), 'harpe': ('rms', -31.0)}
    return mixer(P, niveaux, reponse_salle(2.0, 0.02, graine=18, clarte=1.1), rev_gain=0.5, brillance=4.0)


# ═════════════════════════════════════════════════════════════════════════════ 4. « Veillée » — Douce nuit (Gruber, 1818)
def veillee():
    rng = np.random.default_rng(1818)
    c = 0.46                                                      # durée d'une croche ; mesure à 6/8
    M = 6 * c
    mesures = 18
    P = {k: Toile(mesures * M) for k in ('piano', 'main_g', 'nappe', 'boite', 'basse')}
    TR = -2                                                       # écrit en do, joué en si bémol
    # mélodie : (durée en croches, note) par mesure
    MEL = [[(1.5, 'G4'), (.5, 'A4'), (1, 'G4'), (3, 'E4')], [(1.5, 'G4'), (.5, 'A4'), (1, 'G4'), (3, 'E4')],
           [(2, 'D5'), (1, 'D5'), (3, 'B4')], [(2, 'C5'), (1, 'C5'), (3, 'G4')],
           [(2, 'A4'), (1, 'A4'), (1.5, 'C5'), (.5, 'B4'), (1, 'A4')], [(1.5, 'G4'), (.5, 'A4'), (1, 'G4'), (3, 'E4')],
           [(2, 'A4'), (1, 'A4'), (1.5, 'C5'), (.5, 'B4'), (1, 'A4')], [(1.5, 'G4'), (.5, 'A4'), (1, 'G4'), (3, 'E4')],
           [(2, 'D5'), (1, 'D5'), (1.5, 'F5'), (.5, 'D5'), (1, 'B4')], [(3, 'C5'), (3, 'E5')],
           [(1, 'C5'), (1, 'G4'), (1, 'E4'), (1.5, 'G4'), (.5, 'F4'), (1, 'D4')], [(6, 'C4')]]
    # harmonie (en do) : par mesure, une ou deux demi-mesures (basse, arpège de main gauche, notes de la nappe)
    A = {'C': ('C2', ('C3', 'G3', 'E4', 'G3', 'C4', 'G3'), ('E3', 'G3', 'D4')), 'C/E': ('E2', ('E3', 'G3', 'C4', 'G3', 'E4', 'G3'), ('G3', 'C4', 'E4')),
         'G7': ('G2', ('G2', 'D3', 'F3', 'B3', 'F3', 'D3'), ('F3', 'B3', 'D4')), 'G9sus': ('G2', ('G2', 'D3', 'F3', 'C4', 'A3', 'F3'), ('F3', 'A3', 'C4')),
         'F': ('F2', ('F2', 'C3', 'A3', 'C3', 'E4', 'C4'), ('A3', 'C4', 'E4')), 'F6': ('F2', ('F2', 'C3', 'A3', 'D4', 'C4', 'A3'), ('A3', 'C4', 'D4')),
         'Fm6': ('F2', ('F2', 'C3', 'Ab3', 'D4', 'C4', 'Ab3'), ('Ab3', 'C4', 'D4')), 'Dm7': ('D2', ('D3', 'A3', 'C4', 'F4', 'C4', 'A3'), ('F3', 'A3', 'C4')),
         'Am7': ('A2', ('A2', 'E3', 'G3', 'C4', 'G3', 'E3'), ('G3', 'C4', 'E4')), 'C/G': ('G2', ('G2', 'E3', 'G3', 'C4', 'G3', 'E3'), ('E3', 'G3', 'C4'))}
    HARM = [['C'], ['C/E'], ['G9sus', 'G7'], ['C'], ['F'], ['C/E'], ['F6', 'Fm6'], ['C'], ['Dm7', 'G7'], ['C', 'Am7'], ['C/G', 'G7'], ['C']]

    def mesure_harm(mes, noms, vel=0.34, tenue_nappe=True):
        for i, nom in enumerate(noms):
            bas, arp, tenues = A[nom]
            nbc = 6 // len(noms)
            t0 = mes * M + i * nbc * c
            notes = arp if len(noms) == 1 else arp[:3]
            for k, note in enumerate(notes):
                v = vel * (1.0 if k == 0 else 0.72 if k == 3 else 0.6) * rng.uniform(0.9, 1.0)
                P['main_g'].poser(piano_feutre(n(note) + TR, v, c * (2.5 if k else 4), rng), t0 + k * c + rng.uniform(0, 0.012), pan=-0.22 + 0.05 * k, rev=0.4)
            P['basse'].poser(modal(hz(n(bas) + TR), nbc * c + 0.8, [(1, 1.0, 2.5), (2, 0.25, 1.2)], 0.5, 0.05), t0, rev=0.15)
            if tenue_nappe:
                for k, note in enumerate(tenues):
                    P['nappe'].poser(cordes(n(note) + TR, nbc * c - 0.02, 0.3, 0.9 if len(noms) == 1 else 0.5, 0.9, 4, 8, 1300, 0.002, pente=1.4, rng=rng),
                                     t0, pan=-0.3 + 0.3 * k, rev=0.6)

    # introduction (2 mesures) : la main gauche seule installe le bercement
    mesure_harm(0, ['C'], 0.30)
    mesure_harm(1, ['C/E'], 0.30)
    # le chant (12 mesures) — piano feutré ; la boîte à musique le double à l'octave à partir de la 9e mesure
    for i, mesure in enumerate(MEL):
        mes = 2 + i
        mesure_harm(mes, HARM[i])
        pos = 0.0
        for d, note in mesure:
            v = 0.50 + 0.03 * min(d, 3) + (0.05 if i in (8, 9) else 0) + rng.uniform(-0.03, 0.03)
            t0 = mes * M + pos * c + rng.uniform(0, 0.014)
            P['piano'].poser(piano_feutre(n(note) + TR, v, d * c * 1.05 + 0.25, rng), t0, pan=0.12, rev=0.5)
            if i >= 8:
                P['boite'].poser(modal(hz(n(note) + TR + 12), 2.2, PARTIELS_BOITE, 0.5, 0.001, rng=rng), t0 + 0.02, pan=0.35, rev=0.65)
            pos += d
    # coda (4 mesures) : la boîte à musique redit seule « dors en paix », cadence plagale mineure, puis le bercement revient
    mesure_harm(14, ['C'], 0.30)
    mesure_harm(15, ['Fm6'], 0.28)
    mesure_harm(16, ['C'], 0.28)
    mesure_harm(17, ['C/E'], 0.26)
    pos = 0.0
    for d, note in [(1, 'C5'), (1, 'G4'), (1, 'E4'), (1.5, 'G4'), (.5, 'F4'), (1, 'D4'), (6, 'C4')]:
        P['boite'].poser(modal(hz(n(note) + TR + 12), 2.4, PARTIELS_BOITE, 0.5, 0.001, rng=rng), 14 * M + pos * c * 1.0 + rng.uniform(0, 0.01), pan=0.3, rev=0.7)
        pos += d
    for k, note in enumerate(('G5', 'E5', 'C5')):                 # trois gouttes de boîte à musique avant le retour
        P['boite'].poser(modal(hz(n(note) + TR + 12), 2.4, PARTIELS_BOITE, 0.32, 0.001, rng=rng), 17 * M + (1 + 1.5 * k) * c, pan=0.1 + 0.15 * k, rev=0.7)

    niveaux = {'piano': ('rms', -22.0), 'main_g': ('rms', -26.0), 'nappe': ('rms', -27.5), 'boite': ('rms', -31.0), 'basse': ('rms', -27.0)}
    return mixer(P, niveaux, reponse_salle(2.6, 0.025, graine=24, clarte=0.75), rev_gain=0.55, brillance=3.0)


# ═════════════════════════════════════════════════════════════════════════════ 5. Cheminée
def cheminee():
    """Feu de bois : grondement de flamme (bruit brun qui respire), souffle, craquements poissoniens, quelques claquements."""
    rng = np.random.default_rng(2512)
    duree = 24.0
    N = int(duree * SR)
    t = np.arange(N) / SR

    def respiration(nb, prof):                                    # modulation lente, périodique sur la boucle
        y = np.ones(N)
        for _ in range(nb):
            y += prof * np.sin(2 * np.pi * rng.integers(1, 14) * t / duree + rng.uniform(0, 6.28))
        return np.clip(y, 0.15, None)

    out = np.zeros((N, 2))
    for canal in range(2):
        grondement = bruit_periodique(N, rng, lambda f: 1 / (1 + (f / 55.0) ** 2) * (f > 18) / np.sqrt(1 + (f / 260.0) ** 4))
        vent = bruit_periodique(N, rng, lambda f: np.sqrt((f / 700.0) ** 2 / (1 + (f / 700.0) ** 4)) / np.sqrt(1 + (f / 3500.0) ** 4))
        out[:, canal] = 0.30 * grondement * respiration(5, 0.16) + 0.22 * vent * respiration(6, 0.2)
    crepit = Toile(duree)
    nb = rng.poisson(13.0 * duree)                                # ~13 craquements par seconde, instants uniformes = processus de Poisson
    for _ in range(nb):
        t0 = rng.uniform(0, duree)
        amp = min(rng.lognormal(-1.6, 0.9), 2.2)
        m = int(rng.uniform(0.004, 0.02) * SR)
        y = rng.standard_normal(m) * np.exp(-np.arange(m) / (rng.uniform(0.0006, 0.004) * SR))
        fc = rng.uniform(1200, 7000)
        y = signal.sosfilt(signal.butter(2, [fc * 0.6, min(fc * 1.9, 18000)], 'bandpass', fs=SR, output='sos'), y)
        crepit.poser(y * amp, t0, pan=rng.uniform(-0.6, 0.6), rev=0.25)
    for _ in range(rng.poisson(0.45 * duree)):                    # claquements de bûche, plus graves et plus rares
        t0 = rng.uniform(0, duree)
        m = int(0.07 * SR)
        y = rng.standard_normal(m) * np.exp(-np.arange(m) / (0.009 * SR))
        y = signal.sosfilt(signal.butter(2, [250, 2200], 'bandpass', fs=SR, output='sos'), y)
        crepit.poser(y * rng.uniform(1.0, 2.0), t0, pan=rng.uniform(-0.4, 0.4), rev=0.4)
    salle = reponse_salle(0.35, 0.004, graine=5, clarte=0.7)
    y = out * 0.055 + (crepit.sec + 0.35 * convoluer(crepit.rev, salle, True)) * 0.10
    y = egaliser_circulaire(y, lambda f: f ** 2 / (f ** 2 + 30.0 ** 2))
    y *= 10 ** ((-27.0 - lufs(y)) / 20)                           # fond discret : −27 LUFS
    plafond = 10 ** (-3 / 20)
    y = np.clip(y, -plafond, plafond) if np.max(np.abs(y)) > plafond else y
    return y, {}


# ═════════════════════════════════════════════════════════════════════════════ 6. Micro-bruitages d'interface
def _finir(y, crete_db=-3.0, queue=0.03, salle=None, rev=0.0):
    """Réverbération courte optionnelle, coupe de la queue sous −46 dB, fondu de sortie, normalisation de crête (mono)."""
    if salle is not None and rev > 0:
        w = signal.fftconvolve(y, salle[:, 0])
        y = np.concatenate([y, np.zeros(len(w) - len(y))]) + rev * w
    seuil = np.max(np.abs(y)) * 10 ** (-46 / 20)
    fin = np.nonzero(np.abs(y) > seuil)[0]
    y = y[:min(len(y), (fin[-1] if len(fin) else 0) + int(queue * SR))]
    k = min(len(y), int(0.012 * SR))
    y[-k:] *= np.linspace(1, 0, k) ** 2
    y[:32] *= np.linspace(0, 1, 32)
    return y * (10 ** (crete_db / 20) / np.max(np.abs(y)))


def _salle_courte(graine):
    return reponse_salle(0.5, 0.006, graine=graine, clarte=1.2)


def b_survol():
    rng = np.random.default_rng(1)
    y = modal(2637.0, 0.3, [(1, 1.0, 0.09), (2.01, 0.35, 0.05), (2.76, 0.25, 0.035), (4.1, 0.12, 0.02)], 1.0, 0.001, rng=rng)
    y += 0.4 * np.concatenate([np.zeros(int(0.03 * SR)), modal(3951.0, 0.27, [(1, 1.0, 0.06), (2.4, 0.2, 0.03)], 1.0, 0.001, rng=rng)])[:len(y)]
    return _finir(y, -9.0, salle=_salle_courte(31), rev=0.25)


def b_clic():
    rng = np.random.default_rng(2)
    N = int(0.14 * SR)
    t = np.arange(N) / SR
    y = 0.9 * np.sin(2 * np.pi * 1318.5 * t) * np.exp(-t / 0.028) + 0.5 * np.sin(2 * np.pi * 1975.5 * t) * np.exp(-t / 0.02)
    y += 0.25 * np.sin(2 * np.pi * 3322.0 * t) * np.exp(-t / 0.012) + 0.9 * np.sin(2 * np.pi * 196.0 * t) * np.exp(-t / 0.014)
    choc = signal.lfilter(*signal.butter(2, 2500, 'highpass', fs=SR), rng.standard_normal(N)) * np.exp(-t / 0.0015)
    return _finir(y + 0.6 * choc, -5.0, queue=0.01)


def b_onglet():
    rng = np.random.default_rng(3)
    N = int(0.16 * SR)
    t = np.arange(N) / SR
    y = np.sin(2 * np.pi * 880.0 * t) * np.exp(-t / 0.03) + 0.5 * np.sin(2 * np.pi * 1320.0 * t) * np.exp(-t / 0.035)
    y += 0.7 * np.sin(2 * np.pi * 300.0 * t) * np.exp(-t / 0.01)
    y += 0.3 * signal.lfilter(*signal.butter(2, [700, 3000], 'bandpass', fs=SR), rng.standard_normal(N)) * np.exp(-t / 0.004)
    return _finir(y, -7.0, queue=0.01)


def b_valide():
    rng = np.random.default_rng(4)
    y = np.zeros(int(0.6 * SR))
    for k, (note, t0, v) in enumerate((('B5', 0.0, 0.8), ('E6', 0.085, 1.0), ('B6', 0.17, 0.4))):
        s = celesta(n(note), v, 0.42, rng)
        i = int(t0 * SR)
        y[i:i + len(s)] += s[:len(y) - i]
    return _finir(y, -5.0, salle=_salle_courte(34), rev=0.3)


def b_erreur():
    N = int(0.36 * SR)
    t = np.arange(N) / SR
    y = np.zeros(N)
    for f, t0 in ((311.1, 0.0), (233.1, 0.13)):                   # deux notes feutrées qui descendent d'une quarte : « non », sans agressivité
        e = np.where(t >= t0, np.minimum(1, (t - t0) / 0.008) * np.exp(-(t - t0) / 0.07), 0.0)
        y += e * (np.sin(2 * np.pi * f * t) + 0.25 * np.sin(2 * np.pi * 2 * f * t) + 0.12 * np.sin(2 * np.pi * 3 * f * t))
    return _finir(y, -6.0, salle=_salle_courte(35), rev=0.15)


def b_activation():
    rng = np.random.default_rng(6)
    y = np.zeros(int(0.9 * SR))
    for k, note in enumerate(('G5', 'B5', 'D6', 'G6')):
        s = celesta(n(note), 0.7 + 0.08 * k, 0.6, rng)
        i = int(k * 0.07 * SR)
        y[i:i + len(s)] += s
    return _finir(y, -5.0, salle=_salle_courte(36), rev=0.35)


def _whoosh(duree, f0, f1, rng, pic=0.55):
    """Souffle dont la bande passante glisse de f0 à f1 (filtre à état variable calculé échantillon par échantillon)."""
    N = int(duree * SR)
    x = rng.standard_normal(N)
    fc = f0 * (f1 / f0) ** (np.arange(N) / N)
    g = 2 * np.sin(np.pi * np.minimum(fc, 9000) / SR)
    q = 0.55
    bas = bande = 0.0
    y = np.empty(N)
    for i in range(N):
        bas += g[i] * bande
        haut = x[i] - bas - q * bande
        bande += g[i] * haut
        y[i] = bande
    tt = np.arange(N) / N
    env = np.where(tt < pic, (tt / pic) ** 2.2, ((1 - tt) / (1 - pic)) ** 1.6)
    return y * env


def b_whoosh_habillage():
    rng = np.random.default_rng(7)
    y = _whoosh(0.5, 260, 5200, rng)
    t = np.arange(len(y)) / SR
    y += 0.10 * np.sin(2 * np.pi * np.cumsum(300 * (5200 / 300) ** (t / t[-1] * 0.6)) / SR) * np.sin(np.pi * t / t[-1]) ** 2
    return _finir(y, -6.0, salle=_salle_courte(37), rev=0.2)


def b_whoosh_bolide():
    rng = np.random.default_rng(8)
    y = np.concatenate([_whoosh(0.34, 380, 6500, rng, pic=0.7), np.zeros(int(0.26 * SR))])
    for k in range(9):                                            # scintillement : pluie de clochettes très aiguës après le passage
        t0 = 0.20 + k * 0.032 + rng.uniform(0, 0.012)
        s = modal(rng.choice([3136.0, 3729.3, 4186.0, 4698.6, 5587.7, 6271.9]), 0.2, [(1, 1.0, 0.05), (2.76, 0.3, 0.02)], rng.uniform(0.25, 0.6) * (1 - k / 14), 0.001, rng=rng)
        i = int(t0 * SR)
        k_ = min(len(s), len(y) - i)
        y[i:i + k_] += s[:k_] * 0.6
    return _finir(y, -5.0, salle=_salle_courte(38), rev=0.25)


def b_fanfare_coffret():
    """Fanfare courte de coffret collector : deux appels de cuivres puis l'accord de do majeur qui s'ouvre, cloche et paillettes."""
    rng = np.random.default_rng(9)
    y = np.zeros((int(1.9 * SR), 2))

    def cuivre(note, t0, d, v):
        f = hz(n(note))
        N = int((d + 0.12) * SR)
        t = np.arange(N) / SR
        s = np.zeros(N)
        ouverture = 2.5 + 9.0 * v * np.minimum(1, t / 0.04) * np.exp(-t / (d * 1.6))     # le timbre s'éclaire à l'attaque puis se referme
        for k in range(1, 15):
            if k * f < 0.45 * SR:
                s += np.sin(2 * np.pi * k * f * (1 + 0.002 * np.sin(2 * np.pi * 5.5 * t)) * t + 0.2 * k) / k * np.clip(ouverture - k * 0.8, 0, 1)
        s *= np.minimum(1, t / 0.022) * np.where(t < d, 1.0, np.exp(-(t - d) / 0.035))
        i = int(t0 * SR)
        k_ = min(N, len(y) - i)
        pan = (n(note) - 67) / 40.0
        y[i:i + k_, 0] += s[:k_] * v * (1 - pan)
        y[i:i + k_, 1] += s[:k_] * v * (1 + pan)

    for note in ('G3', 'C4', 'E4', 'G4'):
        cuivre(note, 0.0, 0.11, 0.7)
        cuivre(note, 0.16, 0.11, 0.75)
    for note, v in (('C3', 0.8), ('G3', 0.7), ('C4', 0.9), ('E4', 0.9), ('G4', 0.95), ('C5', 1.0)):
        cuivre(note, 0.32, 0.85, v)
    mono = y.mean(axis=1)
    cl = modal(hz(n('C5')), 1.5, PARTIELS_CLOCHE, 0.5, 0.002, rng=rng)
    i = int(0.32 * SR)
    mono[i:i + len(cl)] += cl[:len(mono) - i] * 1.6
    for k in range(14):
        s = modal(rng.choice([2093.0, 2637.0, 3136.0, 4186.0, 5274.0]), 0.3, [(1, 1.0, 0.07), (2.76, 0.3, 0.03)], rng.uniform(0.2, 0.5), 0.001, rng=rng)
        i = int((0.36 + k * 0.045 + rng.uniform(0, 0.02)) * SR)
        mono[i:i + len(s)] += s[:len(mono) - i] * 0.5
    return _finir(mono, -3.0, salle=reponse_salle(0.9, 0.01, graine=39), rev=0.3)


def b_rugir():
    """Rugissement stylisé d'appoint : régime qui monte puis retombe, harmoniques de moteur, grain d'échappement, saturation douce."""
    rng = np.random.default_rng(10)
    N = int(1.25 * SR)
    t = np.arange(N) / SR
    regime = np.interp(t, [0, 0.07, 0.42, 0.62, 1.25], [52, 70, 178, 150, 58])       # fréquence d'allumage (Hz)
    ph = 2 * np.pi * np.cumsum(regime) / SR
    y = np.zeros(N)
    for k, a in ((0.5, 0.55), (1, 1.0), (1.5, 0.35), (2, 0.6), (3, 0.42), (4, 0.3), (5, 0.2), (6, 0.16), (8, 0.1)):
        y += a * np.sin(k * ph + rng.uniform(0, 6.28))
    y *= 0.72 + 0.28 * np.sign(np.sin(ph / 2)) * np.abs(np.sin(ph / 2)) ** 0.5      # irrégularité d'un cylindre sur deux
    grain = signal.sosfilt(signal.butter(2, [500, 3800], 'bandpass', fs=SR, output='sos'), rng.standard_normal(N))
    y += 0.5 * grain * (0.3 + 0.7 * np.maximum(0, np.sin(ph)) ** 3) * np.interp(t, [0, 0.4, 1.25], [0.3, 1.0, 0.25])
    env = np.interp(t, [0, 0.03, 0.4, 0.7, 1.25], [0, 0.6, 1.0, 0.75, 0.0])
    y = np.tanh(2.4 * y * env)
    y = signal.sosfilt(signal.butter(2, 5200, 'lowpass', fs=SR, output='sos'), y)
    return _finir(y, -3.0, salle=_salle_courte(40), rev=0.12)


# ═════════════════════════════════════════════════════════════════════════════ catalogue
PISTES = [
    # id, fonction, type, titre, gain de lecture conseillé, œuvre d'origine (ou None), débits (ogg, mp3) en kb/s
    ('salon_gala', salon_gala, 'ambiance', 'Salon de gala', 0.85, None, (96, 96)),
    ('carol_cloches', carol_cloches, 'ambiance', 'Carol of the Bells, cloches et cordes', 0.8,
     {'titre': 'Chtchedryk (« Carol of the Bells »)', 'compositeur': 'Mykola Leontovytch', 'annee': 1914, 'statut': 'domaine public'}, (96, 96)),
    ('fee_dragee', fee_dragee, 'ambiance', 'Fée Dragée', 0.85,
     {'titre': 'Danse de la fée Dragée (Casse-Noisette, op. 71)', 'compositeur': 'Piotr Ilitch Tchaïkovski', 'annee': 1892, 'statut': 'domaine public'}, (96, 96)),
    ('veillee', veillee, 'ambiance', 'Veillée', 0.9,
     {'titre': 'Douce nuit, sainte nuit (Stille Nacht)', 'compositeur': 'Franz Xaver Gruber', 'annee': 1818, 'statut': 'domaine public'}, (80, 80)),
    ('cheminee', cheminee, 'fond', 'Crépitement de cheminée', 0.7, None, (64, 64)),
    ('survol', b_survol, 'bruitage', 'Tintement cristallin (survol)', 0.30, None, (64, 64)),
    ('clic', b_clic, 'bruitage', 'Clic doré', 0.50, None, (64, 64)),
    ('onglet', b_onglet, 'bruitage', "Changement d'onglet", 0.45, None, (64, 64)),
    ('valide', b_valide, 'bruitage', 'Validation', 0.55, None, (64, 64)),
    ('erreur', b_erreur, 'bruitage', 'Erreur douce', 0.50, None, (64, 64)),
    ('activation', b_activation, 'bruitage', 'Son activé', 0.55, None, (64, 64)),
    ('whoosh_habillage', b_whoosh_habillage, 'bruitage', "Changement d'habillage", 0.50, None, (64, 64)),
    ('whoosh_bolide', b_whoosh_bolide, 'bruitage', 'Changement de bolide (souffle + scintillement)', 0.55, None, (64, 64)),
    ('fanfare_coffret', b_fanfare_coffret, 'bruitage', 'Fanfare de coffret collector', 0.65, None, (64, 64)),
    ('rugir', b_rugir, 'bruitage', "Rugissement stylisé d'appoint", 0.60, None, (64, 64)),
]


def ecrire_wav(chemin, y):
    y = np.asarray(y)
    if y.ndim == 1:
        y = y[:, None]
    rng = np.random.default_rng(len(y))                           # tramage triangulaire déterministe (±1 pas de quantification)
    tr = (rng.random(y.shape) - rng.random(y.shape)) / 32768.0
    pcm = np.clip(np.round((y + tr) * 32767.0), -32768, 32767).astype('<i2')
    with wave.open(chemin, 'wb') as w:
        w.setnchannels(y.shape[1])
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())


def encoder(wav, sortie, debit):
    codec = ['-c:a', 'libvorbis'] if sortie.endswith('.ogg') else ['-c:a', 'libmp3lame']
    cmd = ['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-i', wav, '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact',
           *codec, '-b:a', f'{debit}k', sortie]
    subprocess.run(cmd, check=True)


def decoder(chemin):
    """Relit un fichier encodé (via ffmpeg) : tableau flottant (N, canaux)."""
    brut = subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-i', chemin, '-f', 's16le', '-acodec', 'pcm_s16le', '-ar', str(SR), '-'],
                          check=True, capture_output=True).stdout
    canaux = int(subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=channels', '-of', 'csv=p=0', chemin],
                                check=True, capture_output=True, text=True).stdout.strip())
    return np.frombuffer(brut, dtype='<i2').astype(np.float64).reshape(-1, canaux) / 32768.0


def raccord(y):
    """Qualité du point de bouclage : saut d'amplitude et de pente entre le dernier et le premier échantillon, rapportés
    à l'écart-type des mêmes grandeurs partout ailleurs dans le signal (1 = un passage comme les autres ; < 3 = inaudible)."""
    m = y.mean(axis=1) if y.ndim > 1 else y
    d1 = np.diff(m)
    d2 = np.diff(m, 2)
    saut = abs(m[0] - m[-1])
    pente = abs((m[1] - m[0]) - 2 * (m[0] - m[-1]) + (m[-1] - m[-2])) / 2
    return {'saut': float(saut), 'saut_sigma': float(saut / (np.std(d1) + 1e-12)), 'pente_sigma': float(pente / (np.std(d2) + 1e-12))}


def spectrogramme(y, chemin, titre):
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    m = y.mean(axis=1) if y.ndim > 1 else y
    f, t, S = signal.spectrogram(m, SR, nperseg=4096, noverlap=3072)
    fig, ax = plt.subplots(figsize=(16, 6), dpi=80)
    ax.pcolormesh(t, f, 10 * np.log10(S + 1e-14), vmin=-125, vmax=-45, cmap='magma', shading='auto')
    ax.set_yscale('log')
    ax.set_ylim(35, 16000)
    ax.set_xlabel('temps (s)')
    ax.set_ylabel('fréquence (Hz)')
    ax.set_title(titre)
    fig.tight_layout()
    fig.savefig(chemin)
    plt.close(fig)


def main():
    ap = argparse.ArgumentParser(description='Génère le pack audio « noel2026 » (synthèse pure, CC0).')
    ap.add_argument('--seulement', default='', help='identifiants séparés par des virgules (le manifeste existant est complété)')
    ap.add_argument('--controle', default='', help='dossier où écrire controle.json et un spectrogramme PNG par boucle')
    ap.add_argument('--sortie', default=ICI, help='dossier du pack (défaut : celui du script)')
    args = ap.parse_args()
    if not shutil.which('ffmpeg'):
        sys.exit('ffmpeg introuvable dans le PATH')
    choix = [x for x in args.seulement.split(',') if x]
    os.makedirs(args.sortie, exist_ok=True)
    chemin_manifeste = os.path.join(args.sortie, 'manifeste.json')
    pistes = {}
    if choix and os.path.exists(chemin_manifeste):
        with open(chemin_manifeste, encoding='utf-8') as fh:
            pistes = json.load(fh).get('pistes', {})
    controle = {}
    if args.controle:
        os.makedirs(args.controle, exist_ok=True)
    tmp = tempfile.mkdtemp(prefix='pack_noel2026_')
    try:
        for ident, fonction, genre, titre, gain, oeuvre, debits in PISTES:
            if choix and ident not in choix:
                continue
            resultat = fonction()
            y, bilan = resultat if isinstance(resultat, tuple) else (resultat, {})
            boucle = genre in ('ambiance', 'fond')
            wav = os.path.join(tmp, ident + '.wav')
            ecrire_wav(wav, y)
            fichiers, octets = {}, {}
            for ext, debit in zip(('ogg', 'mp3'), debits):
                nom = f'{ident}.{ext}'
                encoder(wav, os.path.join(args.sortie, nom), debit)
                fichiers[ext] = nom
                octets[ext] = os.path.getsize(os.path.join(args.sortie, nom))
            mono = y.mean(axis=1) if y.ndim > 1 else y
            fiche = {'type': genre, 'titre': titre, 'fichiers': fichiers, 'octets': octets, 'duree': round(len(y) / SR, 5), 'echantillons': int(len(y)),
                     'canaux': 1 if y.ndim == 1 else 2, 'boucle': boucle, 'gain': gain, 'lufs': round(lufs(y), 1), 'crete_db': round(db(np.max(np.abs(y))), 1),
                     'licence': LICENCE, 'origine': 'synthèse originale (generer_pack_noel2026.py)'}
            if oeuvre:
                fiche['oeuvre'] = oeuvre
            pistes[ident] = fiche
            print(f"{ident:18s} {fiche['duree']:8.3f} s  {fiche['lufs']:6.1f} LUFS  crête {fiche['crete_db']:5.1f} dBFS  rms {db(rms(mono)):6.1f} dB  "
                  f"ogg {octets['ogg'] / 1024:6.0f} Kio  mp3 {octets['mp3'] / 1024:6.0f} Kio", flush=True)
            if bilan:
                print('                   pistes (dB RMS après équilibrage) :', bilan, flush=True)
            if args.controle:
                c = {'duree': fiche['duree'], 'lufs': fiche['lufs'], 'crete_db': fiche['crete_db'], 'rms_db': round(db(rms(mono)), 1),
                     'ecretage': int(np.sum(np.abs(y) >= 0.999)), 'octets': octets}
                spectre = np.abs(np.fft.rfft(mono)) ** 2
                freqs = np.fft.rfftfreq(len(mono), 1 / SR)
                total = spectre.sum()
                c['energie_par_bande_pct'] = {nomb: round(float(100 * spectre[(freqs >= a) & (freqs < b)].sum() / total), 1)
                                              for nomb, a, b in (('20-120', 20, 120), ('120-500', 120, 500), ('500-2k', 500, 2000), ('2k-6k', 2000, 6000), ('6k-20k', 6000, 20000))}
                if boucle:
                    c['raccord_source'] = raccord(y)
                    for ext in ('ogg', 'mp3'):
                        z = decoder(os.path.join(args.sortie, fichiers[ext]))
                        c[f'raccord_{ext}'] = dict(raccord(z), echantillons=int(len(z)), ecart_echantillons=int(len(z) - len(y)), crete_db=round(db(np.max(np.abs(z))), 1))
                    spectrogramme(y, os.path.join(args.controle, f'spectro_{ident}.png'), f'{ident} — {titre}')
                controle[ident] = c
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    ordre = [p[0] for p in PISTES]
    pistes = {k: pistes[k] for k in ordre if k in pistes}
    manifeste = {'pack': 'noel2026', 'version': 1, 'licence': LICENCE, 'echantillonnage': SR, 'genere_par': 'generer_pack_noel2026.py',
                 'note': "Créations originales par synthèse (CC0) ; les œuvres arrangées sont du domaine public. Le code ne demande jamais un fichier absent de cette liste.",
                 'octets_total': sum(sum(p['octets'].values()) for p in pistes.values()), 'pistes': pistes}
    with open(chemin_manifeste, 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(manifeste, fh, ensure_ascii=False, indent=1)
        fh.write('\n')
    print(f"manifeste : {len(pistes)} pistes, {manifeste['octets_total'] / 1048576:.2f} Mio au total")
    if args.controle:
        with open(os.path.join(args.controle, 'controle.json'), 'w', encoding='utf-8') as fh:
            json.dump(controle, fh, ensure_ascii=False, indent=1)


if __name__ == '__main__':
    main()
