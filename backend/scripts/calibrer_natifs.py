"""Étalonnage sur des enregistrements de NATIFS (aucun entraînement).

On fait passer quelques centaines de phrases lues par des natifs dans
l'évaluateur et on mémorise, pour chaque phonème, la distribution du score
brut (LPR). Ensuite, un élève est noté « par rapport à un natif typique ».
On mesure aussi le débit, le rythme (nPVI) et la variabilité mélodique
des natifs.

Sources possibles :
  1) Common Voice (Mozilla) : dossier de la langue contenant validated.tsv et clips/
       python scripts/calibrer_natifs.py --langue it --common-voice D:/cv/it --n 400
  2) Ton propre dossier : fichiers audio + .txt du même nom (phrase lue)
       python scripts/calibrer_natifs.py --langue nl --dossier D:/natifs_nl

Résultat : prononcia/data/calibration/<langue>.json (chargé automatiquement).
Compter ~1 à 2 s par phrase sur CPU : 400 phrases ≈ 10 min.
"""
from __future__ import annotations

import argparse
import csv
import json
import random
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from prononcia.assessor import PronunciationAssessor  # noqa: E402
from prononcia.languages import get_language  # noqa: E402

AUDIO_EXT = {".wav", ".mp3", ".flac", ".ogg", ".webm", ".m4a", ".opus"}


def from_common_voice(root: Path, n: int, seed: int) -> list[tuple[Path, str]]:
    tsv = root / "validated.tsv"
    rows = []
    with open(tsv, encoding="utf-8") as f:
        for r in csv.DictReader(f, delimiter="\t", quoting=csv.QUOTE_NONE):
            try:
                if int(r.get("up_votes", 0)) >= 2 and int(r.get("down_votes", 0)) == 0:
                    rows.append((root / "clips" / r["path"], r["sentence"]))
            except ValueError:
                continue
    random.Random(seed).shuffle(rows)
    # varie les locuteurs : Common Voice a des gros contributeurs
    return rows[:n]


def from_folder(root: Path, n: int, seed: int) -> list[tuple[Path, str]]:
    items = []
    for a in sorted(root.rglob("*")):
        if a.suffix.lower() in AUDIO_EXT and a.with_suffix(".txt").exists():
            items.append((a, a.with_suffix(".txt").read_text("utf-8").strip()))
    random.Random(seed).shuffle(items)
    return items[:n]


def robust(vals: list[float]) -> tuple[float, float]:
    v = np.asarray(vals)
    med = float(np.median(v))
    mad = float(np.median(np.abs(v - med))) * 1.4826
    return med, max(mad, 1.0)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--langue", required=True)
    ap.add_argument("--common-voice", type=Path)
    ap.add_argument("--dossier", type=Path)
    ap.add_argument("--n", type=int, default=400)
    ap.add_argument("--graine", type=int, default=0)
    ap.add_argument("--sortie", type=Path, default=None)
    a = ap.parse_args()

    prof = get_language(a.langue)
    if a.common_voice:
        items = from_common_voice(a.common_voice, a.n, a.graine)
    elif a.dossier:
        items = from_folder(a.dossier, a.n, a.graine)
    else:
        ap.error("indique --common-voice ou --dossier")
    if not items:
        print("Aucun enregistrement trouvé.")
        return 1

    assessor = PronunciationAssessor(use_asr=False)
    # on désactive l'étalonnage existant pendant la mesure
    from prononcia.calibration import Calibration
    assessor._calib[prof.code] = Calibration(prof.code)

    lpr = defaultdict(list)
    rates, npvis, pitch = [], [], []
    ok = 0
    for i, (path, text) in enumerate(items, 1):
        try:
            r = assessor.assess(str(path), prof.code, text, return_raw=True)["raw"]
        except Exception as e:
            print(f"[{i}/{len(items)}] ignoré ({e})")
            continue
        for ipa, v in r["lpr"]:
            lpr[ipa].append(v)
        if r["articulation_rate"]:
            rates.append(r["articulation_rate"])
        if r["npvi"]:
            npvis.append(r["npvi"])
        if r["pitch_sd"]:
            pitch.append(r["pitch_sd"])
        ok += 1
        if i % 20 == 0:
            print(f"[{i}/{len(items)}] …")

    all_vals = [v for vs in lpr.values() for v in vs]
    g_mu, g_sd = robust(all_vals)
    out = {
        "lang": prof.code, "n_clips": ok,
        "global": {"mu": g_mu, "sd": g_sd},
        "phones": {k: dict(zip(("mu", "sd"), robust(v)), n=len(v)) for k, v in sorted(lpr.items())},
        "articulation_rate": [float(np.percentile(rates, 10)), float(np.percentile(rates, 90))] if len(rates) > 20 else None,
        "npvi": float(np.median(npvis)) if len(npvis) > 20 else None,
        "pitch_sd": float(np.median(pitch)) if len(pitch) > 20 else None,
    }
    dest = a.sortie or (Path(__file__).resolve().parents[1] / "prononcia" / "data" / "calibration" / f"{prof.code}.json")
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(json.dumps(out, ensure_ascii=False, indent=1), "utf-8")
    print(f"\nÉtalonnage écrit : {dest}  ({ok} phrases, {len(lpr)} phonèmes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
