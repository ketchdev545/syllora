"""Qualité de prononciation par phonème (GOP, « Goodness of Pronunciation »)
en version « sans alignement » sur un modèle CTC.

Pour chaque phonème attendu p on compare la vraisemblance de la phrase
canonique à celle des variantes où p est remplacé par chaque autre phonème
de la langue, ou supprimé :

    LPR(p) = log P(canonique | audio) - max_q log P(variante_q | audio)

LPR > 0 : le modèle préfère nettement le bon son.  LPR < 0 : il entend
plutôt un autre son (q), qu'on renvoie à l'élève comme « entendu ».
Méthode robuste aux approximations d'alignement (cf. travaux récents sur
le GOP sans alignement pour les modèles CTC)."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Optional

import numpy as np

from .ctc import ctc_log_likelihood_batch, greedy_decode
from .phonetics import articulatory_distance


@dataclass
class Unit:
    ipa: str
    tokens: list[int]


@dataclass
class PhoneGOP:
    lpr: float                 # log-ratio canonique / meilleure alternative
    log_posterior: float       # log P(canonique) parmi toutes les variantes
    heard: Optional[str]       # meilleure alternative (None = suppression)
    heard_is_deletion: bool


def _score_unit(ll0: float, alts: list[tuple[float, Optional[str]]], unit: Unit) -> PhoneGOP:
    if not alts or not np.isfinite(ll0) or ll0 <= -1e29:
        return PhoneGOP(-10.0, -10.0, None, True) if alts else PhoneGOP(10.0, 0.0, unit.ipa, False)
    vals = np.array([v for v, _ in alts])
    j = int(vals.argmax())
    best_v, best_ipa = alts[j]
    lpr = float(ll0 - best_v)
    logpost = float(ll0 - np.logaddexp.reduce(np.concatenate([[ll0], vals])))
    if lpr >= 0:
        return PhoneGOP(lpr, logpost, unit.ipa, False)
    return PhoneGOP(lpr, logpost, best_ipa, best_ipa is None)


def _variants(units: list[Unit], i: int, candidates: dict[str, list[int]], allow_deletion: bool,
              lo: int, hi: int) -> tuple[list[list[int]], list[Optional[str]]]:
    """Séquence canonique des unités lo..hi puis ses variantes pour l'unité i."""
    before = [t for u in units[lo:i] for t in u.tokens]
    after = [t for u in units[i + 1:hi] for t in u.tokens]
    seqs = [before + units[i].tokens + after]
    names: list[Optional[str]] = []
    for ipa, toks in candidates.items():
        if toks == units[i].tokens:
            continue
        seqs.append(before + toks + after)
        names.append(ipa)
    if allow_deletion and (before or after):
        seqs.append(before + after)
        names.append(None)
    return seqs, names


def compute_gop(log_probs: np.ndarray, units: list[Unit], candidates: dict[str, list[int]],
                blank: int, allow_deletion: bool = True,
                unit_frames: Optional[list[tuple[int, int]]] = None, context: int = 2) -> list[PhoneGOP]:
    """Si `unit_frames` (trames de chaque unité, issues de l'alignement
    forcé) est fourni, le calcul se fait sur une fenêtre locale de
    ±`context` phonèmes : même principe, ~50x plus rapide sur CPU. Sinon,
    calcul exact sur la phrase entière."""
    T = log_probs.shape[0]
    res: list[PhoneGOP] = []
    if unit_frames is None:
        seqs_all, owners = [], []
        flat = [t for u in units for t in u.tokens]
        seqs_all.append(flat)
        for i in range(len(units)):
            seqs, names = _variants(units, i, candidates, allow_deletion and len(units) > 1, 0, len(units))
            seqs_all += seqs[1:]
            owners += [(i, n) for n in names]
        ll = ctc_log_likelihood_batch(log_probs, seqs_all, blank=blank)
        alts: list[list] = [[] for _ in units]
        for (i, n), v in zip(owners, ll[1:]):
            alts[i].append((v, n))
        return [_score_unit(ll[0], alts[i], units[i]) for i in range(len(units))]

    for i in range(len(units)):
        lo, hi = max(0, i - context), min(len(units), i + context + 1)
        f0 = max(0, unit_frames[lo][0] - 2)
        f1 = min(T, unit_frames[hi - 1][1] + 2)
        seqs, names = _variants(units, i, candidates, allow_deletion, lo, hi)
        ll = ctc_log_likelihood_batch(log_probs[f0:f1], seqs, blank=blank)
        if ll[0] <= -1e29:  # fenêtre trop courte : on élargit à la phrase entière
            ll = ctc_log_likelihood_batch(log_probs, _variants(units, i, candidates, allow_deletion, 0, len(units))[0], blank=blank)
        res.append(_score_unit(float(ll[0]), list(zip(ll[1:], names)), units[i]))
    return res


@dataclass
class Insertion:
    after_unit: int            # index du phonème attendu qui précède (-1 = début)
    ipa: str
    start_frame: int
    end_frame: int


def detect_insertions(log_probs: np.ndarray, units: list[Unit], id2tok: dict[int, str],
                      blank: int) -> list[Insertion]:
    """Décodage libre + alignement pondéré par la distance articulatoire :
    les sons en trop (« euh », voyelle d'appui, répétition) ressortent comme
    insertions."""
    hyp = greedy_decode(log_probs, blank)
    ref = [u.ipa for u in units]
    hyp_ipa = [id2tok.get(t, "?") for t, _, _ in hyp]
    n, m = len(ref), len(hyp_ipa)
    D = np.zeros((n + 1, m + 1))
    D[:, 0] = np.arange(n + 1)
    D[0, :] = np.arange(m + 1)
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            sub = articulatory_distance(ref[i - 1], hyp_ipa[j - 1]) if ref[i - 1] != hyp_ipa[j - 1] else 0.0
            D[i, j] = min(D[i - 1, j] + 1, D[i, j - 1] + 1, D[i - 1, j - 1] + sub)
    i, j, out = n, m, []
    while i > 0 or j > 0:
        if i > 0 and j > 0:
            sub = articulatory_distance(ref[i - 1], hyp_ipa[j - 1]) if ref[i - 1] != hyp_ipa[j - 1] else 0.0
            if np.isclose(D[i, j], D[i - 1, j - 1] + sub):
                i, j = i - 1, j - 1
                continue
        if j > 0 and np.isclose(D[i, j], D[i, j - 1] + 1):
            tok, s, e = hyp[j - 1]
            out.append(Insertion(i - 1, hyp_ipa[j - 1], s, e))
            j -= 1
            continue
        i -= 1
    return list(reversed(out))
