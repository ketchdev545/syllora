"""Outils CTC en numpy : vraisemblance par lots, alignement forcé (Viterbi),
décodage glouton. Aucune dépendance à torch : testable et rapide sur CPU."""
from __future__ import annotations

import numpy as np

NEG_INF = -1e30


def _extended(labels: list[int], blank: int) -> list[int]:
    ext = [blank]
    for l in labels:
        ext += [l, blank]
    return ext


def ctc_log_likelihood_batch(log_probs: np.ndarray, label_seqs: list[list[int]],
                             blank: int = 0, chunk: int = 256) -> np.ndarray:
    """log P(séquence | audio) pour chaque séquence. log_probs : (T, V)."""
    T = log_probs.shape[0]
    out = np.full(len(label_seqs), NEG_INF, dtype=np.float64)
    lp_all = log_probs.astype(np.float64)
    for start in range(0, len(label_seqs), chunk):
        seqs = label_seqs[start:start + chunk]
        B = len(seqs)
        exts = [_extended(s, blank) for s in seqs]
        S = max(len(e) for e in exts)
        ext = np.full((B, S), blank, dtype=np.int64)
        valid = np.zeros((B, S), dtype=bool)
        lens = np.array([len(e) for e in exts])
        for b, e in enumerate(exts):
            ext[b, :len(e)] = e
            valid[b, :len(e)] = True
        # saut de 2 autorisé si non-blank et différent du label 2 positions avant
        skip = np.zeros((B, S), dtype=bool)
        skip[:, 2:] = (ext[:, 2:] != blank) & (ext[:, 2:] != ext[:, :-2])
        skip &= valid

        alpha = np.full((B, S), NEG_INF)
        lp0 = lp_all[0][ext]
        alpha[:, 0] = lp0[:, 0]
        if S > 1:
            alpha[:, 1] = np.where(lens > 1, lp0[:, 1], NEG_INF)
        for t in range(1, T):
            a1 = np.full_like(alpha, NEG_INF)
            a1[:, 1:] = alpha[:, :-1]
            a2 = np.full_like(alpha, NEG_INF)
            a2[:, 2:] = alpha[:, :-2]
            a2 = np.where(skip, a2, NEG_INF)
            m = np.maximum(np.maximum(alpha, a1), a2)
            m_safe = np.where(m <= NEG_INF / 2, 0.0, m)
            s = np.exp(alpha - m_safe) + np.exp(a1 - m_safe) + np.exp(a2 - m_safe)
            new = np.where(m <= NEG_INF / 2, NEG_INF, m_safe + np.log(np.maximum(s, 1e-300)))
            alpha = np.where(valid, new + lp_all[t][ext], NEG_INF)
        idx = np.arange(B)
        last = alpha[idx, lens - 1]
        prev = np.where(lens >= 2, alpha[idx, np.maximum(lens - 2, 0)], NEG_INF)
        res = np.logaddexp(last, prev)
        # séquences trop longues pour l'audio : impossibles
        need = np.array([len(s) + sum(1 for i in range(1, len(s)) if s[i] == s[i - 1]) for s in seqs])
        res = np.where(need > T, NEG_INF, res)
        out[start:start + B] = res
    return out


def forced_align(log_probs: np.ndarray, labels: list[int], blank: int = 0) -> list[tuple[int, int]]:
    """Alignement Viterbi. Renvoie pour chaque label (début, fin) en trames,
    fin exclue. Les blancs qui suivent un label lui sont rattachés jusqu'au
    début du label suivant (durées plus réalistes que les « pics » CTC)."""
    T = log_probs.shape[0]
    if not labels:
        return []
    ext = np.array(_extended(labels, blank))
    S = len(ext)
    lp = log_probs[:, ext].astype(np.float64)
    skip = np.zeros(S, dtype=bool)
    skip[2:] = (ext[2:] != blank) & (ext[2:] != ext[:-2])
    delta = np.full(S, NEG_INF)
    delta[0] = lp[0, 0]
    delta[1] = lp[0, 1]
    back = np.zeros((T, S), dtype=np.int8)
    for t in range(1, T):
        c0 = delta
        c1 = np.full(S, NEG_INF); c1[1:] = delta[:-1]
        c2 = np.full(S, NEG_INF); c2[2:] = delta[:-2]
        c2 = np.where(skip, c2, NEG_INF)
        stack = np.stack([c0, c1, c2])
        arg = stack.argmax(0)
        delta = stack[arg, np.arange(S)] + lp[t]
        back[t] = arg
    s = int(S - 1 if delta[S - 1] >= delta[S - 2] else S - 2)
    path = np.empty(T, dtype=np.int64)
    for t in range(T - 1, -1, -1):
        path[t] = s
        s -= int(back[t, s])
    # première trame de chaque label (état impair 2i+1)
    starts = [None] * len(labels)
    for t, st in enumerate(path):
        if st % 2 == 1:
            i = st // 2
            if starts[i] is None:
                starts[i] = t
    # labels sans trame (ne devrait pas arriver) : interpolation
    for i in range(len(starts)):
        if starts[i] is None:
            starts[i] = starts[i - 1] + 1 if i > 0 and starts[i - 1] is not None else 0
    last_nonblank = max(t for t, st in enumerate(path) if st % 2 == 1) + 1
    spans = []
    for i, st in enumerate(starts):
        end = starts[i + 1] if i + 1 < len(starts) else last_nonblank
        spans.append((st, max(end, st + 1)))
    # le dernier label s'arrête à sa dernière trame non-blanche
    li = len(labels) - 1
    last_frames = [t for t, st in enumerate(path) if st == 2 * li + 1]
    spans[-1] = (spans[-1][0], last_frames[-1] + 1)
    return spans


def greedy_decode(log_probs: np.ndarray, blank: int = 0) -> list[tuple[int, int, int]]:
    """Décodage libre (ce que le modèle « entend » sans connaître le texte).
    Renvoie [(token, trame_début, trame_fin)]."""
    best = log_probs.argmax(-1)
    out: list[tuple[int, int, int]] = []
    prev = blank
    for t, tok in enumerate(best):
        tok = int(tok)
        if tok != blank and tok != prev:
            out.append([tok, t, t + 1])
        elif tok != blank and tok == prev and out:
            out[-1][2] = t + 1
        prev = tok
    return [tuple(x) for x in out]
