"""Outils de test : un faux modèle acoustique piloté par un « plan de
parole » et un synthétiseur audio cohérent avec ce plan (mêmes durées,
pauses, accent tonique), pour tester toute la chaîne sans télécharger de
modèle."""
from __future__ import annotations

import json
from importlib import resources

import numpy as np
import pytest

from prononcia.phonetics import is_vowel

FD = 0.02
SR = 16000


def build_vocab() -> dict[str, int]:
    inv = json.loads(resources.files("prononcia.data").joinpath("inventories.json").read_text("utf-8"))
    toks = sorted({t for v in inv.values() for t in v} | {"e", "ɛ", "ʔ", "ɐ"})
    vocab = {"<pad>": 0, "<s>": 1, "</s>": 2, "<unk>": 3}
    for t in toks:
        vocab.setdefault(t, len(vocab))
    return vocab


class FakeModel:
    def __init__(self):
        self.vocab = build_vocab()
        self.blank = 0
        self.frame_duration = FD
        self.next_lp = None

    def log_probs(self, wav):
        assert self.next_lp is not None
        return self.next_lp


def plan_to_logprobs(plan, vocab, seed=0):
    """plan : liste de (ipa|None, durée_s). None = silence."""
    rng = np.random.default_rng(seed)
    rows = []
    V = len(vocab)
    for ipa, dur in plan:
        n = max(2, int(round(dur / FD)))
        for k in range(n):
            p = rng.dirichlet(np.ones(V) * 0.3) * 0.05
            if ipa is not None and k < 2:
                p[vocab[ipa]] += 0.95
            else:
                p[0] += 0.95
            rows.append(np.log(p / p.sum()))
    return np.array(rows)


def plan_to_wav(plan, stressed_idx=(), f0_end=None, seed=0):
    """Synthèse grossière : voyelles = son harmonique voisé, consonnes =
    bruit faible, silences = quasi-silence. Les voyelles d'index
    `stressed_idx` (dans le plan) sont plus longues/fortes/aiguës."""
    rng = np.random.default_rng(seed)
    out = []
    total = sum(d for _, d in plan)
    t_acc = 0.0
    for i, (ipa, dur) in enumerate(plan):
        n = int(round(dur * SR))
        t = (np.arange(n) / SR) + t_acc
        if ipa is None:
            x = rng.normal(0, 0.0005, n)
        elif is_vowel(ipa):
            base = 150.0
            if f0_end == "rise":
                base = 130 + 110 * (t / total) ** 2
            elif f0_end == "fall":
                base = 200 - 80 * (t / total) ** 2
            boost = i in stressed_idx
            f0 = base * (1.25 if boost else 1.0) * (1 + 0.03 * np.sin(2 * np.pi * 3 * t))
            ph = 2 * np.pi * np.cumsum(f0) / SR
            x = sum(np.sin(k * ph) / k for k in range(1, 6)) * (0.5 if boost else 0.2)
        else:
            x = rng.normal(0, 0.03, n)
        out.append(x)
        t_acc += dur
    return np.concatenate(out).astype(np.float32)


@pytest.fixture
def fake():
    return FakeModel()
